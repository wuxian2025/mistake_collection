import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { createAiHandler } from '../server/ai.ts'
import { generateDraft } from '../server/aiAgent.ts'
import { visionSample } from '../server/aiSample.ts'
import { mockSse, mockTransport } from './helpers/aiMock.ts'

const url = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
const origin = 'http://127.0.0.1:5174'
const native = 'https://localhost'

test('AI settings and generation enforce auth and ownership with local Supabase', async () => {
  assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/)
  const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY
  const secret = process.env.SUPABASE_SECRET_KEY
  assert.ok(publicKey && secret, 'Read local credentials from `npx supabase status`.')
  const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  const admin = createClient(url, secret, { auth })
  const env = { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: publicKey, SUPABASE_SECRET_KEY: secret,
    AI_KEY_ENCRYPTION_KEY: randomBytes(32).toString('base64'), AI_ALLOWED_HOSTS: 'fixture.example.com,alternate.example.com' }
  const name = 'AI integration'
  const providerKey = 'local-provider-test-key'
  const owners: string[] = []
  const id = crypto.randomUUID()
  let picture = ''
  const seen: Array<{ payload: string; key: string }> = []
  let block: Promise<void> | undefined
  let entered: (() => void) | undefined
  const handle = createAiHandler(env, (provider, key, text, image) => generateDraft(provider, key, text, image, mockTransport(async (request) => {
    seen.push({ payload: await request.text(), key: request.headers.get('authorization')! })
    entered?.()
    await block
    const testing = /内置|计算 2 \+ 3|两位数字/.test(text)
    return mockSse(provider.protocol, { status: 'ok', answer: testing ? image ? '37' : '5' : '4', explanation: '解题步骤', pitfalls: '' })
  })))

  async function makeAccount(prefix: string) {
    const email = `${prefix}-${id}@example.com`
    const password = crypto.randomUUID()
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    assert.ifError(error)
    owners.push(data.user!.id)
    const account = createClient(url, publicKey!, { auth })
    const login = await account.auth.signInWithPassword({ email, password })
    assert.ifError(login.error)
    return { account, token: login.data.session!.access_token, owner: data.user!.id }
  }

  async function call(token: string, body: object, status = 200, from = origin) {
    const response = await handle(new Request(`${origin}/api/ai`, { method: 'POST',
      headers: { origin: from, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }))
    const text = await response.text()
    assert.equal(response.status, status, text)
    assert.equal(text.includes(providerKey), false)
    assert.equal(text.includes('encrypted_key'), false)
    if (status !== 403) assert.equal(response.headers.get('Access-Control-Allow-Origin'), from)
    return JSON.parse(text)
  }

  try {
    const a = await makeAccount('ai-a')
    const b = await makeAccount('ai-b')
    const option = { name, baseUrl: 'https://fixture.example.com/v1', model: 'mock-model', protocol: 'responses', vision: true }
    const forBrowser = await handle(new Request(`${origin}/api/ai`, { method: 'OPTIONS', headers: { origin: native } }))
    assert.equal(forBrowser.status, 204)
    assert.equal(forBrowser.headers.get('Access-Control-Allow-Origin'), native)
    await call('', { action: 'list' }, 401)
    await call(a.token, { action: 'list' }, 403, 'https://untrusted.example.com')
    await call(a.token, { action: 'test', ...option, apiKey: providerKey })
    assert.ok(seen[0]!.payload.includes('data:image/png;base64,'))
    assert.deepEqual((await call(a.token, { action: 'list' })).providers, [])
    const { provider } = await call(a.token, { action: 'save', ...option, apiKey: providerKey })
    assert.equal(provider.hasKey, true)
    assert.deepEqual((await call(b.token, { action: 'list' })).providers, [])
    await call(b.token, { action: 'default', id: provider.id }, 404)
    await call(b.token, { action: 'save', id: provider.id, ...option, apiKey: providerKey }, 404)
    await call(b.token, { action: 'delete', id: provider.id })
    assert.ok((await a.account.from('ai_providers').select('encrypted_key')).error)
    const { data: stored, error: readError } = await admin.from('ai_providers').select('encrypted_key').eq('id', provider.id).single()
    assert.ifError(readError)
    assert.ok(stored.encrypted_key && stored.encrypted_key !== providerKey)
    await call(a.token, { action: 'default', id: provider.id })
    await call(a.token, { action: 'test', ...option, id: provider.id, baseUrl: 'https://alternate.example.com/v1' }, 400)
    await call(a.token, { action: 'save', ...option, id: provider.id, baseUrl: 'https://other.example.com/v1', apiKey: providerKey }, 400)
    const second = (await call(a.token, { action: 'save', ...option, name: 'Other', vision: false, apiKey: providerKey })).provider
    await Promise.all([call(a.token, { action: 'default', id: provider.id }), call(a.token, { action: 'default', id: second.id })])
    assert.equal((await call(a.token, { action: 'list' }, 200, native)).providers.filter((p: { isDefault: boolean }) => p.isDefault).length, 1)

    picture = `${a.owner}/${id}/question/${crypto.randomUUID()}.jpg`
    const blob = new Blob([Buffer.from(visionSample.data, 'base64')], { type: 'image/png' })
    assert.ifError((await a.account.storage.from('question-images').upload(picture, blob)).error)
    assert.ifError((await a.account.from('questions').insert({ id, body: '解 2x + 3 = 11', question_image_path: picture,
      title: 'NOT_SENT_TITLE', answer_text: 'NOT_SENT_ANSWER', mistake_reason: 'NOT_SENT_MISTAKE', explanation_text: 'NOT_SENT_EXPLANATION', note: 'NOT_SENT_NOTE',
    })).error)
    const request = { action: 'generate', id, revision: 1, textOnly: false }
    await call(b.token, request, 404)
    await call(a.token, { ...request, revision: 9 }, 409)
    await call(a.token, { action: 'default', id: second.id })
    assert.equal((await call(a.token, request, 409)).code, 'image_unsupported')
    assert.equal((await call(a.token, { ...request, textOnly: true })).draft.answer, '4')
    assert.ok(!seen.at(-1)!.payload.includes('data:image/'))
    await call(a.token, { action: 'default', id: provider.id })
    let release!: () => void
    block = new Promise<void>((resolve) => { release = resolve })
    const started = new Promise<void>((resolve) => { entered = resolve })
    const generating = call(a.token, request, 200, native)
    try {
      await Promise.race([started, generating])
      assert.equal((await call(a.token, request, 429)).code, 'busy')
    } finally { release() }
    assert.equal((await generating).draft.answer, '4')
    assert.equal(seen.at(-1)!.key, `Bearer ${providerKey}`)
    const body = seen.at(-1)!.payload
    assert.ok(body.includes('解 2x + 3 = 11') && body.includes('data:image/png;base64,'))
    assert.ok(!body.includes('NOT_SENT_'))
    assert.deepEqual((await a.account.from('questions').select('answer_text,note,revision').eq('id', id).single()).data,
      { answer_text: 'NOT_SENT_ANSWER', note: 'NOT_SENT_NOTE', revision: 1 })
    await call(a.token, { action: 'delete', id: provider.id })
    assert.equal((await call(a.token, request, 409)).code, 'unconfigured')
  } finally {
    if (picture) await admin.storage.from('question-images').remove([picture])
    for (const owner of owners) await admin.auth.admin.deleteUser(owner)
  }
})
