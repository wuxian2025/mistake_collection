import { ApiRequestError, apiReady, postJson } from './api.ts'
import { authJson } from './auth.ts'
import { aiGenerationTimeoutMs } from './aiTypes.ts'
import type { AiDraft, AiProvider, AiProviderInput, AiSample } from './aiTypes.ts'

export const aiReachable = apiReady
export { ApiRequestError as AiRequestError }

const generationSignal = () => AbortSignal.timeout(aiGenerationTimeoutMs + 15_000)
const request = <T>(body: object, signal?: AbortSignal) => authJson<T>('/ai', { ...postJson(body), signal })
type DraftResponse = { draft: AiDraft; imageAttached?: boolean }

export const aiApi = {
  list: () => request<{ providers: AiProvider[] }>({ action: 'list' }),
  configure: (action: 'save' | 'test', values: AiProviderInput & { id?: string; apiKey: string }, sample?: AiSample) =>
    request<{ provider?: AiProvider; ok?: boolean }>({ action, ...values, sample }, action === 'test' ? generationSignal() : undefined),
  setDefault: (id: string) => request<{ ok: true }>({ action: 'default', id }),
  remove: (id: string) => request<{ ok: true }>({ action: 'delete', id }),
  generate: (id: string, revision: number, textOnly: boolean, providerId?: string) =>
    request<DraftResponse>({ action: 'generate', id, revision, textOnly, providerId }, generationSignal()),
  generateUnsaved: (body: string, image?: Blob, providerId?: string) => {
    const form = new FormData()
    form.set('body', body)
    if (image) form.set('image', image, 'question.jpg')
    if (providerId) form.set('providerId', providerId)
    return authJson<DraftResponse>('/ai/solve-draft', { method: 'POST', body: form, signal: generationSignal() })
  },
}
