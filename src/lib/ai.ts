import { Capacitor } from '@capacitor/core'
import { session } from './auth.ts'
import type { AiDraft, AiProvider, AiProviderInput } from './aiTypes.ts'

const base = (import.meta.env.VITE_AI_API_URL as string | undefined)?.trim().replace(/\/+$/, '') ?? ''
const native = Capacitor.isNativePlatform()
export const aiReachable = !native || !!base

export class AiRequestError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

async function request<T>(body: object) {
  if (!aiReachable) throw new AiRequestError('disabled', '当前 Android 版本尚未配置 AI 接口。')
  const token = session.value?.access_token
  if (!token) throw new AiRequestError('session', '请登录后使用 AI 功能。')
  let response
  try {
    response = await fetch(`${native ? base : ''}/api/ai`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(65_000),
    })
  } catch {
    throw new AiRequestError('connection', '无法连接 AI 服务，请检查网络或稍后重试。')
  }
  const result = await response.json().catch(() => null)
  if (!result) throw new AiRequestError('disabled', 'AI 服务尚未启用，或当前部署未提供 AI 接口。')
  if (!response.ok) throw new AiRequestError(result.code || 'service', result.message || 'AI 请求失败，请重试。')
  return result as T
}

export const aiApi = {
  list: () => request<{ providers: AiProvider[] }>({ action: 'list' }),
  configure: (action: 'save' | 'test', values: AiProviderInput & { id?: string; apiKey: string }) =>
    request<{ provider?: AiProvider; ok?: boolean }>({ action, ...values }),
  setDefault: (id: string) => request<{ ok: true }>({ action: 'default', id }),
  remove: (id: string) => request<{ ok: true }>({ action: 'delete', id }),
  generate: (id: string, revision: number, textOnly: boolean) => request<{ draft: AiDraft }>({ action: 'generate', id, revision, textOnly }),
}
