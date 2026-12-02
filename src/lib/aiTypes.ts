export type AiProviderInput = {
  name: string
  baseUrl: string
  protocol: 'chat' | 'responses'
  model: string
  vision: boolean
}

export type AiProvider = AiProviderInput & { id: string; isDefault: boolean; hasKey: boolean }

export type AiDraft =
  | { status: 'ok'; answer: string; explanation: string; pitfalls: string }
  | { status: 'insufficient'; message: string }
