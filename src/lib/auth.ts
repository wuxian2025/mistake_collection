import { shallowRef } from 'vue'
import { ApiRequestError, apiOrigin, apiRequest, postJson, readJson } from './api.ts'

type User = { id: string; email: string }
type Session = { user: User; access_token: string }
const storageKey = `mistake-collection:session:${apiOrigin}`

function stored() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Session | null
    return typeof value?.user?.id === 'string' && typeof value.user.email === 'string' && typeof value.access_token === 'string' ? value : null
  } catch { return null }
}

export const session = shallowRef<Session | null>(stored())
window.addEventListener('storage', (event) => {
  if (event.key === storageKey || event.key === null) session.value = stored()
})

function update(next: Session | null) {
  session.value = next
  try {
    if (next) localStorage.setItem(storageKey, JSON.stringify(next))
    else localStorage.removeItem(storageKey)
  } catch { /* Keep the in-memory session if storage is unavailable. */ }
}

export async function authed(path: string, init?: RequestInit) {
  const token = session.value?.access_token
  if (!token) throw new ApiRequestError(401, 'session', '请先登录。')
  try { return await apiRequest(path, init, token) } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401 && session.value?.access_token === token) update(null)
    throw error
  }
}

export async function authJson<T>(path: string, init?: RequestInit) {
  return readJson<T>(await authed(path, init))
}

export const authReady = session.value
  ? authed('/auth/session', { signal: AbortSignal.timeout(5000) }).then(() => undefined).catch(() => undefined)
  : Promise.resolve()

export async function signIn(email: string, password: string) {
  update(await readJson<Session>(await apiRequest('/auth/login', postJson({ email, password }))))
}

export async function changePassword(currentPassword: string, newPassword: string) {
  const token = session.value?.access_token
  const next = await authJson<Session>('/auth/password', postJson({ currentPassword, newPassword }))
  if (session.value?.access_token === token) update(next)
}

export async function signOut() {
  const token = session.value?.access_token
  if (!token) return
  await authed('/auth/session', { method: 'DELETE' })
  if (session.value?.access_token === token) update(null)
}

export function assertAccount(owner: string) {
  if (session.value?.user.id !== owner) throw new Error('登录账号已变更，请重新打开错题。')
}
