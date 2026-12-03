import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomBytes } from 'node:crypto'
import { generateDraft, parseDraft } from '../server/aiAgent.ts'
import { decryptKey, encryptKey, keyContext } from '../server/aiKeys.ts'
import { AiError, isPublicAddress, providerUrl } from '../server/aiTransport.ts'
import { visionSample } from '../server/aiSample.ts'
import { mockSse, mockTransport } from './helpers/aiMock.ts'

const draft = { status: 'ok', answer: '4', explanation: '先移项，再两边除以 2。', pitfalls: '注意变号。' } as const
const provider = { name: 'Local mock', baseUrl: 'https://provider.example.com/v1', model: 'mock-model', vision: true, protocol: 'chat' } as const
const key = 'mock-provider-key'

for (const protocol of ['chat', 'responses'] as const) {
  for (const image of [undefined, visionSample]) {
    test(`Pi ${protocol} sends the configured model and ${image ? 'image and text' : 'text'}`, async () => {
      let requests = 0
      let payload: Record<string, unknown> = {}
      const transport = mockTransport(async (request) => {
        requests++
        assert.equal(request.headers.get('authorization'), `Bearer ${key}`)
        assert.equal(request.method, 'POST')
        payload = await request.json() as Record<string, unknown>
        return mockSse(protocol, draft)
      })
      assert.deepEqual(await generateDraft({ ...provider, protocol }, key, '2x + 3 = 11', image, transport), draft)
      assert.equal(requests, 1)
      assert.equal(payload.model, provider.model)
      assert.equal(payload.stream, true)
      assert.equal(payload.tools, undefined)
      const serialized = JSON.stringify(payload)
      assert.ok(serialized.includes('2x + 3 = 11'))
      assert.equal(serialized.includes('data:image/jpeg;base64,'), !!image)
    })
  }
}

test('first-party Chat Completions keeps the adapter’s modern token limit', async () => {
  const transport = mockTransport(async (request) => {
    const payload = await request.json() as Record<string, unknown>
    assert.equal(payload.max_completion_tokens, 2400)
    assert.equal(payload.max_tokens, undefined)
    assert.equal(payload.store, false)
    return mockSse('chat', draft)
  })
  assert.deepEqual(await generateDraft({ ...provider, baseUrl: 'https://api.openai.com/v1' }, key, 'test', undefined, transport), draft)
})

test('provider errors are bounded, do not expose upstream content, and do not retry', async () => {
  for (const [status, code] of [[302, 'redirect'], [401, 'provider_auth'], [429, 'provider_limit'], [404, 'provider_model'], [200, 'stream_required']] as const) {
    let requests = 0
    const transport = mockTransport(() => { requests++; return new Response(key, { status }) })
    await assert.rejects(generateDraft(provider, key, '题干', undefined, transport), (error) => {
      return error instanceof AiError && error.code === code && !error.message.includes(key)
    })
    assert.equal(requests, 1)
  }
  let networkAttempts = 0
  const disconnected = mockTransport(async () => {
    networkAttempts++
    throw new TypeError('fetch failed', { cause: Object.assign(new Error(key), { code: 'ECONNRESET' }) })
  })
  await assert.rejects(generateDraft(provider, key, '题干', undefined, disconnected), (error) => {
    return error instanceof AiError && error.code === 'provider_connection' && !error.message.includes(key)
  })
  assert.equal(networkAttempts, 1)
  const interrupted = mockTransport(() => new Response(new ReadableStream({
    start(controller) { controller.error(new Error(key)) },
  }), { headers: { 'Content-Type': 'text/event-stream' } }))
  await assert.rejects(generateDraft(provider, key, '题干', undefined, interrupted), (error) => {
    return error instanceof AiError && error.code === 'provider_connection' && !error.message.includes(key)
  })
  const oversized = mockTransport(() => new Response('x'.repeat(1_048_577), { headers: { 'Content-Type': 'text/event-stream' } }))
  await assert.rejects(generateDraft(provider, key, '题干', undefined, oversized), { code: 'invalid_output' })
  const timeout = mockTransport(async (_, signal) => {
    await new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('uncanceled')), 500)
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
    })
    return new Response('')
  })
  await assert.rejects(generateDraft(provider, key, '题干', undefined, timeout, 20), { code: 'provider_timeout' })
})

test('draft validation rejects missing content and echoed keys and supports incomplete questions', () => {
  assert.deepEqual(parseDraft('```json\n' + JSON.stringify(draft) + '\n```', key), draft)
  assert.deepEqual(parseDraft('{"status":"insufficient","message":"缺少底边长度"}', key), { status: 'insufficient', message: '缺少底边长度' })
  assert.throws(() => parseDraft('{"status":"ok","answer":"4"}', key), { code: 'invalid_output' })
  assert.throws(() => parseDraft('{"status":"insufficient","message":"mock\\u002dprovider-key"}', key), { code: 'invalid_output' })
  assert.throws(() => parseDraft('no JSON', key), { code: 'invalid_output' })
})

test('provider policy requires public HTTPS and only restricts domains when the allowlist is set', () => {
  assert.equal(providerUrl('https://custom.example.net/v1/', ''), 'https://custom.example.net/v1')
  assert.equal(providerUrl('https://other.example.com/v1', '  '), 'https://other.example.com/v1')
  assert.equal(providerUrl('https://API.Example.com/v1/', 'api.example.com'), 'https://api.example.com/v1')
  assert.throws(() => providerUrl('https://other.example.com/v1', 'api.example.com'), { code: 'host' })
  for (const url of ['http://api.example.com/v1', 'https://api.example.com:9000/v1', 'https://127.0.0.1/v1', 'https://localhost/v1']) {
    assert.throws(() => providerUrl(url, ''), { code: 'host' })
  }
  for (const address of ['127.0.0.1', '10.0.0.9', '192.168.1.1', '169.254.1.2', '100.64.0.1', '0.0.0.0', '::1', 'fd25::1', 'fe80::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicAddress(address), false, address)
  }
  assert.equal(isPublicAddress('8.8.8.8'), true)
  assert.equal(isPublicAddress('2606:4700::1111'), true)
})

test('stored keys use unique nonces and are bound to account, provider and endpoint', () => {
  const secret = randomBytes(32)
  const context = keyContext('account', 'provider', provider.baseUrl)
  const envelope = encryptKey(key, secret, context)
  assert.notEqual(encryptKey(key, secret, context), envelope)
  assert.equal(decryptKey(envelope, secret, context), key)
  assert.throws(() => decryptKey(envelope, secret, keyContext('account', 'provider', provider.baseUrl + '/other')))
  assert.throws(() => decryptKey(envelope, randomBytes(32), context))
})
