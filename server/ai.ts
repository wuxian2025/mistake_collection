import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ImageContent } from '@earendil-works/pi-ai'
import type { AiProvider, AiProviderInput } from '../src/lib/aiTypes.ts'
import { generateDraft } from './aiAgent.ts'
import { decryptKey, encryptKey, keyContext } from './aiKeys.ts'
import { visionSample } from './aiSample.ts'
import { AiError, providerUrl } from './aiTransport.ts'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const metadata = 'id,name,base_url,protocol,model,vision,is_default'
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
type Input = Record<string, unknown>
type ProviderRow = { id: string; name: string; base_url: string; protocol: AiProviderInput['protocol']; model: string; vision: boolean; is_default: boolean }
type Context = { account: SupabaseClient; admin: SupabaseClient; owner: string; secret: Buffer; allowedHosts: string; run: typeof generateDraft }

function exposed(row: ProviderRow): AiProvider {
  return { id: row.id, name: row.name, baseUrl: row.base_url, protocol: row.protocol, model: row.model,
    vision: row.vision, isDefault: row.is_default, hasKey: true }
}

function field(value: unknown, max: number, label: string) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new AiError(400, 'input', `请检查${label}，长度须在 1 到 ${max} 字符之间。`)
  }
  return value.trim()
}

function configs(data: Input, allowedHosts: string): AiProviderInput {
  const { protocol, vision } = data
  if ((protocol !== 'chat' && protocol !== 'responses') || typeof vision !== 'boolean') {
    throw new AiError(400, 'input', '请选择 API 协议并设置模型是否支持读图。')
  }
  return {
    name: field(data.name, 80, '显示名称'), baseUrl: providerUrl(field(data.baseUrl, 500, 'API Base URL'), allowedHosts),
    protocol, model: field(data.model, 200, '模型 ID'), vision,
  }
}

function requireUuid(value: unknown) {
  if (typeof value !== 'string' || !uuid.test(value)) throw new AiError(400, 'input', '记录编号无效。')
  return value
}

async function readJson(request: Request): Promise<Input> {
  if (!request.body || !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    throw new AiError(400, 'input', '请提交 JSON 请求。')
  }
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 16_384) throw new AiError(413, 'input', '请求内容过长。')
      chunks.push(value)
    }
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Input
  } catch (error) {
    if (error instanceof AiError) throw error
  } finally {
    void reader.cancel().catch(() => undefined)
  }
  throw new AiError(400, 'input', '请求格式有误。')
}

async function providerWithKey(context: Context, id?: string) {
  const table = context.admin.from('ai_providers')
  const query = table.select(`${metadata},encrypted_key,revision`).eq('owner_id', context.owner)
  if (id) query.eq('id', id)
  else query.eq('is_default', true)
  const { data, error } = await query.maybeSingle()
  if (error) throw error
  if (!data && id) throw new AiError(404, 'provider_missing', '该提供商已删除或不可查看。')
  return data
}

function savedKey(context: Context, provider: { id: string; base_url: string; encrypted_key: string }) {
  try {
    return decryptKey(provider.encrypted_key, context.secret, keyContext(context.owner, provider.id, provider.base_url))
  } catch {
    throw new AiError(409, 'key', '原 API Key 无法解密，请在设置中重新填写 API Key。')
  }
}

async function withLease<T>(context: Context, run: () => Promise<T>) {
  const lease = crypto.randomUUID()
  const { data: reserved, error } = await context.admin.rpc('reserve_ai_request', { account: context.owner, lease })
  if (error) throw error
  if (!reserved) throw new AiError(429, 'busy', '已有 AI 请求正在运行，请稍后重试。')
  try { return await run() } finally {
    await context.admin.from('ai_request_leases').delete().eq('owner_id', context.owner).eq('lease_id', lease)
  }
}

function keyFromInput(input: Input) {
  if (input.apiKey === undefined || input.apiKey === '') return ''
  const key = field(input.apiKey, 4000, 'API Key')
  if (!/^[\x21-\x7e]+$/.test(key)) throw new AiError(400, 'key', 'API Key 含有无效字符。')
  return key
}

async function generate(context: Context, input: Input) {
  const id = requireUuid(input.id)
  if (!Number.isSafeInteger(input.revision) || Number(input.revision) < 1 || typeof input.textOnly !== 'boolean') {
    throw new AiError(400, 'input', '错题版本或生成方式有误。')
  }
  const { data: question, error } = await context.account.from('questions')
    .select('body,question_image_path,revision').eq('id', id).eq('owner_id', context.owner).maybeSingle()
  if (error) throw error
  if (!question) throw new AiError(404, 'question_missing', '该错题已删除或不可查看。')
  if (question.revision !== input.revision) throw new AiError(409, 'stale', '错题已被更新。请重新打开最新版本后再生成。')
  const row = await providerWithKey(context)
  if (!row) throw new AiError(409, 'unconfigured', '请在 AI 设置中选择默认提供商。')
  const provider = exposed(row)
  provider.baseUrl = providerUrl(provider.baseUrl, context.allowedHosts)
  if (question.question_image_path && !provider.vision && !input.textOnly) {
    throw new AiError(409, 'image_unsupported', '默认模型未启用读图。请换用读图模型，或在确认文字题干完整后仅用文字生成。')
  }
  const body = question.body.trim()
  if (!body && input.textOnly) throw new AiError(400, 'input', '请先补全并保存文字题干。')
  if (body.length > 12_000) throw new AiError(400, 'input', '文字题干过长，请精简后重新保存。')
  const key = savedKey(context, row)
  return withLease(context, async () => {
    let image: ImageContent | undefined
    if (question.question_image_path && !input.textOnly) {
      const { data, error: downloadError } = await context.account.storage.from('question-images').download(question.question_image_path)
      if (downloadError || !data || data.size > 5 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(data.type)) {
        throw new AiError(422, 'image', '题图无法读取。请重新上传并保存题图。')
      }
      image = { type: 'image', mimeType: data.type, data: Buffer.from(await data.arrayBuffer()).toString('base64') }
    }
    return { draft: await context.run(provider, key, body || '请根据题图解题。', image) }
  })
}

async function act(context: Context, input: Input) {
  const table = context.admin.from('ai_providers')
  const { owner } = context
  switch (input.action) {
    case 'list': {
      const { data, error } = await table.select(metadata).eq('owner_id', owner).order('created_at')
      if (error) throw error
      return { providers: data.map(exposed) }
    }
    case 'default': {
      const { data, error } = await context.admin.rpc('set_default_ai_provider', { account: owner, provider: requireUuid(input.id) })
      if (error) throw error
      if (!data) throw new AiError(404, 'provider_missing', '该提供商已删除或不可查看。')
      return { ok: true }
    }
    case 'delete': {
      const { error } = await table.delete().eq('owner_id', owner).eq('id', requireUuid(input.id))
      if (error) throw error
      return { ok: true }
    }
    case 'save':
    case 'test': {
      const config = configs(input, context.allowedHosts)
      const previous = input.id === undefined ? null : await providerWithKey(context, requireUuid(input.id))
      const newKey = keyFromInput(input)
      if (!newKey && (!previous || previous.base_url !== config.baseUrl)) {
        throw new AiError(400, 'key', '新增或更换 API Base URL 时，请填写对应的 API Key。')
      }
      if (input.action === 'test') {
        const key = newKey || savedKey(context, previous!)
        return withLease(context, async () => {
          const sample = config.vision ? '读取图片中的两位数字，参考答案只写这两位数字。' : '计算 2 + 3，参考答案只写结果数字。'
          const draft = await context.run(config, key, sample, config.vision ? visionSample : undefined)
          if (draft.status !== 'ok' || draft.answer !== (config.vision ? '37' : '5')) {
            throw new AiError(502, 'sample', config.vision ? '模型未正确读取示例图，请检查读图能力。' : '模型未正确回答内置样例，请检查模型设置。')
          }
          return { ok: true }
        })
      }
      const id = previous?.id ?? crypto.randomUUID()
      const values = { name: config.name, base_url: config.baseUrl, model: config.model, protocol: config.protocol, vision: config.vision,
        encrypted_key: newKey ? encryptKey(newKey, context.secret, keyContext(owner, id, config.baseUrl)) : previous!.encrypted_key }
      const result = previous
        ? await table.update({ ...values, revision: crypto.randomUUID() }).eq('owner_id', owner).eq('id', id).eq('revision', previous.revision).select(metadata).maybeSingle()
        : await table.insert({ ...values, owner_id: owner, id }).select(metadata).single()
      if (result.error) throw result.error
      if (!result.data) throw new AiError(409, 'stale', '提供商已更新。请刷新设置后重试。')
      return { provider: exposed(result.data) }
    }
    case 'generate': return generate(context, input)
    default: throw new AiError(400, 'input', 'AI 请求操作无效。')
  }
}

export function createAiHandler(env: NodeJS.ProcessEnv, run = generateDraft) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('origin')
    const allowed = [new URL(request.url).origin, 'https://localhost', ...(env.AI_ALLOWED_ORIGINS ?? '').split(',').map((value) => value.trim())]
    const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' })
    const json = (value: unknown, status = 200) => Response.json(value, { status, headers })
    if (origin) {
      if (!allowed.includes(origin)) return json({ code: 'origin', message: '该应用来源未获准访问 AI 接口。' }, 403)
      headers.set('Access-Control-Allow-Origin', origin)
    }
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'authorization, content-type')
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return json({ code: 'method', message: '请使用 POST 请求。' }, 405)

    try {
      const url = env.VITE_SUPABASE_URL
      const publicKey = env.VITE_SUPABASE_PUBLISHABLE_KEY
      const adminKey = env.SUPABASE_SECRET_KEY
      const secret = Buffer.from(env.AI_KEY_ENCRYPTION_KEY ?? '', 'base64')
      const allowedHosts = env.AI_ALLOWED_HOSTS ?? ''
      if (!url || !publicKey || !adminKey || secret.length !== 32 || !allowedHosts.trim()) {
        throw new AiError(503, 'disabled', 'AI 服务尚未启用。')
      }
      const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
      if (!token) throw new AiError(401, 'session', '请登录后使用 AI 功能。')
      const shortFetch: typeof fetch = (input, init) => fetch(input, { ...init, signal: AbortSignal.any([AbortSignal.timeout(5000), ...(init?.signal ? [init.signal] : [])]) })
      const account = createClient(url, publicKey, { auth, global: { headers: { Authorization: `Bearer ${token}` }, fetch: shortFetch } })
      const { data, error } = await account.auth.getUser(token)
      if (error || !data.user) throw new AiError(401, 'session', '登录已失效，请重新登录。')
      const input = await readJson(request)
      const admin = createClient(url, adminKey, { auth, global: { fetch: shortFetch } })
      return json(await act({ account, admin, owner: data.user.id, secret, allowedHosts, run }, input))
    } catch (error) {
      if (error instanceof AiError) return json({ code: error.code, message: error.message }, error.status)
      return json({ code: 'service', message: 'AI 服务暂时无法处理请求，请稍后重试。' }, 503)
    }
  }
}
