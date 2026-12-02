import type { AiDraft } from '../../src/lib/aiTypes.ts'

export function mockSse(protocol: 'chat' | 'responses', draft: AiDraft | string) {
  const text = typeof draft === 'string' ? draft : JSON.stringify(draft)
  const output = { type: 'output_text', text, annotations: [] }
  const message = { type: 'message', role: 'assistant', id: 'msg_local', status: 'completed', content: [output] }
  const events = protocol === 'chat' ? [
    { id: 'chat_local', object: 'chat.completion.chunk', model: 'mock-model', choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] },
    { id: 'chat_local', object: 'chat.completion.chunk', model: 'mock-model', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
    '[DONE]',
  ] : [
    { type: 'response.output_item.added', output_index: 0, item: { ...message, content: [] } },
    { type: 'response.output_text.delta', output_index: 0, content_index: 0, item_id: message.id, delta: text },
    { type: 'response.output_item.done', output_index: 0, item: message },
    { type: 'response.completed', response: { id: 'resp_local', status: 'completed', output: [message] } },
  ]
  return new Response(events.map((event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

export function mockTransport(responder: (request: Request, signal: AbortSignal) => Response | Promise<Response>) {
  return async (endpoint: string, signal: AbortSignal) => ({
    fetcher: async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      if (request.url !== endpoint) throw new Error('Unexpected mock endpoint')
      return responder(request, signal)
    },
    dispose: async () => {},
  })
}
