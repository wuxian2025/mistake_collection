import { ApiRequestError, apiReady, postJson } from './api.ts'
import { authJson } from './auth.ts'
import type { AiDraft, AiProvider, AiProviderInput } from './aiTypes.ts'

export const aiReachable = apiReady
export { ApiRequestError as AiRequestError }

const request = <T>(body: object) => authJson<T>('/ai', postJson(body))

export const aiApi = {
  list: () => request<{ providers: AiProvider[] }>({ action: 'list' }),
  configure: (action: 'save' | 'test', values: AiProviderInput & { id?: string; apiKey: string }) =>
    request<{ provider?: AiProvider; ok?: boolean }>({ action, ...values }),
  setDefault: (id: string) => request<{ ok: true }>({ action: 'default', id }),
  remove: (id: string) => request<{ ok: true }>({ action: 'delete', id }),
  generate: (id: string, revision: number, textOnly: boolean) => request<{ draft: AiDraft }>({ action: 'generate', id, revision, textOnly }),
}
