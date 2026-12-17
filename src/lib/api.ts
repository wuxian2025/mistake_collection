import { Capacitor } from '@capacitor/core'

const native = Capacitor.isNativePlatform()
const configured = (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '') ?? ''
const validOrigin = (value: string) => {
  try {
    const url = new URL(value)
    // Android limits cleartext to the debug build's network security allowlist.
    return url.origin === value && (url.protocol === 'https:' || value === 'http://39.106.28.18'
      || (url.protocol === 'http:' && url.hostname === '127.0.0.1'))
  } catch { return false }
}
export const apiReady = !native || validOrigin(configured)
export const apiOrigin = native ? configured : ''

export class ApiRequestError extends Error {
  readonly code: string
  readonly status: number
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function apiRequest(path: string, init: RequestInit = {}, token?: string) {
  if (!apiReady) throw new ApiRequestError(0, 'disabled', '当前 Android 版本尚未配置服务地址。')
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  let response: Response
  try {
    response = await fetch(`${apiOrigin}/api${path}`, {
      ...init, headers, credentials: 'omit', signal: init.signal ?? AbortSignal.timeout(65_000),
    })
  } catch {
    throw new ApiRequestError(0, 'connection', '无法连接服务器，请检查网络后重试。')
  }
  if (!response.ok) {
    const value = await response.json().catch(() => null)
    throw new ApiRequestError(response.status, value?.code ?? 'server', value?.message ?? '服务暂时无法处理请求，请稍后重试。')
  }
  return response
}

export function postJson(body: object): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}

export async function readJson<T>(response: Response): Promise<T> {
  return await response.json().catch(() => { throw new ApiRequestError(0, 'response', '服务响应无法读取，请稍后重试。') }) as T
}
