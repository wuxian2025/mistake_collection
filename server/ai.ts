import type { Pool } from 'mysql2/promise'
import type { ImageContent } from '@earendil-works/pi-ai'
import type { AiProvider, AiProviderInput } from '../src/lib/aiTypes.ts'
import { generateDraft } from './aiAgent.ts'
import { decryptKey, encryptKey, keyContext } from './aiKeys.ts'
import { visionSample } from './aiSample.ts'
import { AiError, providerUrl } from './aiTransport.ts'
import { execute, first, rows, withOwner } from './db.ts'
import type { Db } from './db.ts'
import { id, invalid, jpegBytes, maxJpegBytes, multipart } from './input.ts'
import { getPrompt, getImage } from './questions.ts'

const metadata = 'id, name, base_url, protocol, model, vision, is_default'
type Input = Record<string, unknown>
type ProviderRow = { id: string; name: string; base_url: string; protocol: AiProviderInput['protocol']; model: string; vision: number; is_default: number }
type SecretRow = ProviderRow & { encrypted_key: string }
type Context = { db: Pool; owner: string; secret: Buffer; allowedHosts: string; run: typeof generateDraft }

function exposed(row: ProviderRow): AiProvider {
  return { id: row.id, name: row.name, baseUrl: row.base_url, protocol: row.protocol, model: row.model,
    vision: !!row.vision, isDefault: !!row.is_default, hasKey: true }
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

async function providerWithKey(context: Context, provider?: string, db: Db = context.db) {
  const row = provider
    ? await first<SecretRow>(db, `SELECT ${metadata}, encrypted_key FROM ai_providers WHERE owner_id = ? AND id = ?`, context.owner, provider)
    : await first<SecretRow>(db, `SELECT ${metadata}, encrypted_key FROM ai_providers WHERE owner_id = ? AND is_default = 1`, context.owner)
  if (!row && provider) throw new AiError(404, 'provider_missing', '该提供商已删除或不可查看。')
  return row
}

function savedKey(context: Context, provider: SecretRow) {
  try {
    return decryptKey(provider.encrypted_key, context.secret, keyContext(context.owner, provider.id, provider.base_url))
  } catch {
    throw new AiError(409, 'key', '原 API Key 无法解密，请在设置中重新填写 API Key。')
  }
}

function keyFromInput(input: Input) {
  if (input.apiKey === undefined || input.apiKey === '') return ''
  const key = field(input.apiKey, 4000, 'API Key')
  if (!/^[\x21-\x7e]+$/.test(key)) throw new AiError(400, 'key', 'API Key 含有无效字符。')
  return key
}

async function solve(context: Context, body: string, readImage?: () => Promise<Buffer | null>, providerId?: string) {
  body = body.trim()
  if (!body && !readImage) invalid('请填写文字题干，或添加一张题图。')
  if (body.length > 12_000) invalid('文字题干过长，请精简后再生成。')
  const row = await providerWithKey(context, providerId)
  if (!row) throw new AiError(409, 'unconfigured', '请在 AI 设置中选择默认提供商。')
  const provider = exposed(row)
  provider.baseUrl = providerUrl(provider.baseUrl, context.allowedHosts)
  if (readImage && !provider.vision) {
    throw new AiError(409, 'image_unsupported', '所选模型未启用读图。请选择已通过读图测试的提供商，或使用完整的文字题干。')
  }
  const key = savedKey(context, row)
  let image: ImageContent | undefined
  if (readImage) {
    const bytes = await readImage()
    if (!bytes) throw new AiError(422, 'image', '题图无法读取。请重新上传并保存题图。')
    image = { type: 'image', mimeType: 'image/jpeg', data: bytes.toString('base64') }
  }
  const prompt = body || '请先读取随消息附上的题图，从图中提取题干、公式和选项，再解题。题目条件以题图为准。'
  return { draft: await context.run(provider, key, prompt, image), imageAttached: !!image }
}

async function generate(context: Context, input: Input) {
  const questionId = id(input.id)
  if (!Number.isSafeInteger(input.revision) || Number(input.revision) < 1 || typeof input.textOnly !== 'boolean') {
    throw new AiError(400, 'input', '错题版本或生成方式有误。')
  }
  const question = await getPrompt(context.db, context.owner, questionId)
  if (!question) throw new AiError(404, 'question_missing', '该错题已删除或不可查看。')
  if (question.revision !== input.revision) throw new AiError(409, 'stale', '错题已被更新。请重新打开最新版本后再生成。')
  const path = question.question_image_path
  const providerId = input.providerId === undefined ? undefined : id(input.providerId)
  return solve(context, question.body, path && !input.textOnly ? () => getImage(context.db, context.owner, path) : undefined, providerId)
}

async function generateUnsaved(context: Context, request: Request) {
  const form = await multipart(request, maxJpegBytes + 64 * 1024)
  const body = form.get('body')
  if (typeof body !== 'string') invalid('文字题干格式有误。')
  const image = form.get('image')
  const selection = form.get('providerId')
  const providerId = selection === null ? undefined : id(selection)
  return solve(context, body, image === null ? undefined : () => jpegBytes(image), providerId)
}

async function act(context: Context, input: Input) {
  const { db, owner } = context
  switch (input.action) {
    case 'list': {
      const providers = await rows<ProviderRow>(db, `SELECT ${metadata} FROM ai_providers WHERE owner_id = ? ORDER BY created_at`, owner)
      return { providers: providers.map(exposed) }
    }
    case 'default': {
      const provider = id(input.id)
      return withOwner(db, owner, async (conn) => {
        await providerWithKey(context, provider, conn)
        await execute(conn, 'UPDATE ai_providers SET is_default = 0 WHERE owner_id = ? AND is_default = 1', owner)
        await execute(conn, 'UPDATE ai_providers SET is_default = 1 WHERE owner_id = ? AND id = ?', owner, provider)
        return { ok: true }
      })
    }
    case 'delete': {
      const provider = id(input.id)
      await withOwner(db, owner, (conn) => execute(conn, 'DELETE FROM ai_providers WHERE owner_id = ? AND id = ?', owner, provider))
      return { ok: true }
    }
    case 'test':
    case 'save': {
      const config = configs(input, context.allowedHosts)
      const provider = input.id === undefined ? undefined : id(input.id)
      const newKey = keyFromInput(input)
      const checkKey = (previous: SecretRow | null) => {
        if (!newKey && (!previous || previous.base_url !== config.baseUrl)) {
          throw new AiError(400, 'key', '新增或更换 API Base URL 时，请填写对应的 API Key。')
        }
      }
      if (input.action === 'test') {
        const sampleType = input.sample ?? (config.vision ? 'image' : 'text')
        if (sampleType !== 'text' && sampleType !== 'image') invalid('请选择文字或读图样例。')
        const readImage = sampleType === 'image'
        if (readImage && !config.vision) invalid('请先启用模型读图。')
        const previous = provider ? await providerWithKey(context, provider) : null
        checkKey(previous)
        const key = newKey || savedKey(context, previous!)
        const sample = readImage ? '读取图片中的两位数字，参考答案只写这两位数字。' : '计算 2 + 3，参考答案只写结果数字。'
        const draft = await context.run(config, key, sample, readImage ? visionSample : undefined)
        if (draft.status !== 'ok' || draft.answer !== (readImage ? '37' : '5')) {
          throw new AiError(502, 'sample', readImage ? '模型未正确读取示例图，请检查读图能力。' : '模型未正确回答内置样例，请检查模型设置。')
        }
        return { ok: true }
      }
      return withOwner(db, owner, async (conn) => {
        const previous = provider ? await providerWithKey(context, provider, conn) : null
        checkKey(previous)
        const key = provider ?? crypto.randomUUID()
        const encrypted = newKey ? encryptKey(newKey, context.secret, keyContext(owner, key, config.baseUrl)) : previous!.encrypted_key
        const values = [config.name, config.baseUrl, config.model, config.protocol, config.vision, encrypted]
        if (previous) await execute(conn, `UPDATE ai_providers SET name = ?, base_url = ?, model = ?, protocol = ?, vision = ?, encrypted_key = ?
          WHERE owner_id = ? AND id = ?`, ...values, owner, key)
        else await execute(conn, 'INSERT INTO ai_providers (name, base_url, model, protocol, vision, encrypted_key, owner_id, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', ...values, owner, key)
        const row = await first<ProviderRow>(conn, `SELECT ${metadata} FROM ai_providers WHERE owner_id = ? AND id = ?`, owner, key)
        return { provider: exposed(row!) }
      })
    }
    case 'generate': return generate(context, input)
    default: throw new AiError(400, 'input', 'AI 请求操作无效。')
  }
}

export function aiActions(db: Pool, env: NodeJS.ProcessEnv, run = generateDraft) {
  const secret = Buffer.from(env.AI_KEY_ENCRYPTION_KEY ?? '', 'base64')
  const allowedHosts = env.AI_ALLOWED_HOSTS ?? ''
  const context = (owner: string): Context => {
    if (secret.length !== 32) throw new AiError(503, 'disabled', 'AI 服务尚未启用。')
    return { db, owner, secret, allowedHosts, run }
  }
  return {
    act: (owner: string, input: Input) => act(context(owner), input),
    generateUnsaved: (owner: string, request: Request) => generateUnsaved(context(owner), request),
  }
}
