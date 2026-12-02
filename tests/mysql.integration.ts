import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { createApp } from '../server/app.ts'
import { createUser } from '../server/auth.ts'
import { execute, first, initDb, openDb, rows } from '../server/db.ts'
import { serve } from '../server/http.ts'
import { beijingDaySql } from '../server/questions.ts'
import { generateDraft } from '../server/aiAgent.ts'
import { mockSse, mockTransport } from './helpers/aiMock.ts'
import { questionFields } from '../src/lib/questionModel.ts'
import type { ImageSlot, Question, QuestionFields } from '../src/lib/questionModel.ts'

const jpeg = new Uint8Array([255, 216, 255, 217])
const providerKey = 'local-provider-fixture-key'

test('MySQL API: account isolation, category tree, atomic images, review, and Pi Agent', async () => {
  const url = process.env.MYSQL_TEST_URL
  assert.ok(url, 'Set MYSQL_TEST_URL to an isolated local database ending in _test.')
  const target = new URL(url)
  assert.equal(target.hostname, '127.0.0.1')
  assert.ok(target.pathname.endsWith('_test') && !target.searchParams.has('socketPath'))
  const db = openDb(url)
  await initDb(db)
  const seen: string[] = []
  const env = { AI_KEY_ENCRYPTION_KEY: randomBytes(32).toString('base64'), AI_ALLOWED_HOSTS: 'fixture.example.com,other.example.com' }
  let providerWait: Promise<void> | undefined
  let providerStarted: (() => void) | undefined
  const app = createApp(db, env, (provider, key, body, image) => generateDraft(provider, key, body, image, mockTransport(async (request) => {
    assert.equal(request.headers.get('authorization'), `Bearer ${providerKey}`)
    seen.push(await request.text())
    providerStarted?.()
    await providerWait
    const answer = /两位数字/.test(body) ? '37' : /计算 2 \+ 3/.test(body) ? '5' : '4'
    return mockSse(provider.protocol, { status: 'ok', answer, explanation: '移项解题', pitfalls: '' })
  })))
  const server = serve(app).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = `http://127.0.0.1:${address.port}`
  const owners: string[] = []
  async function call<T = any>(path: string, token = '', body?: object | FormData, expected = 200, method = body ? 'POST' : 'GET', from = origin): Promise<T> {
    const headers = new Headers({ Origin: from, ...(token ? { Authorization: `Bearer ${token}` } : {}) })
    if (body && !(body instanceof FormData)) headers.set('Content-Type', 'application/json')
    const response = await fetch(`${origin}/api${path}`, { method, headers, body: !body || body instanceof FormData ? body : JSON.stringify(body) })
    if (expected !== 403) assert.equal(response.headers.get('Access-Control-Allow-Origin'), from)
    const data = expected === 204 ? undefined : response.headers.get('Content-Type') === 'image/jpeg'
      ? new Uint8Array(await response.arrayBuffer()) : await response.json()
    assert.equal(response.status, expected, JSON.stringify(data))
    return data as T
  }
  try {
    const password = randomUUID()
    const account = await createUser(db, `a-${randomUUID()}@example.com`, password)
    owners.push(account.id)
    const other = await createUser(db, `b-${randomUUID()}@example.com`, password)
    owners.push(other.id)
    async function login(email: string, from = origin) {
      const data = await call<{ access_token: string }>('/auth/login', '', { email, password }, 200, 'POST', from)
      return data.access_token
    }
    await call('/auth/login', '', { email: account.email, password: 'wrong' }, 401)
    const web = await login(account.email.toUpperCase())
    const phone = await login(account.email, 'https://localhost')
    const alien = await login(other.email)
    assert.notEqual(web, phone)
    assert.equal(await call('/auth/session', phone).then(data => data.id), account.id)
    assert.equal((await first<{ bytes: number }>(db, 'SELECT OCTET_LENGTH(token_hash) AS bytes FROM sessions WHERE owner_id=?', account.id))?.bytes, 32)
    await call('/questions', '', undefined, 401)
    await call('/questions', web, undefined, 403, 'GET', 'https://untrusted.example.com')
    await call('/questions', '', undefined, 204, 'OPTIONS', 'https://localhost')
    async function classify(label: string, parent: string | null = null, target: string | null = null, { token = web, remove = false, expected = 200 } = {}) {
      await call('/categories', token, { label, target, parent, remove }, expected)
      if (expected === 200 && !remove) {
        const result = (await call<{ id: string; parent_id: string | null; name: string }[]>('/categories', token))
          .find(item => item.name === label && item.parent_id === parent)
        assert.ok(result)
        return result.id
      }
      return ''
    }
    const math = await classify('数学')
    const funcs = await classify('函数', math)
    const curve = await classify('二次函数', funcs)
    const exam = await classify('期末')
    const alienCategory = await classify('数学', null, null, { token: alien })
    await classify(' 数学 ', null, null, { expected: 409 })
    await classify('第四级', curve, null, { expected: 400 })
    await classify('数学', curve, math, { expected: 400 })
    await classify('数学', exam, math, { expected: 400 })
    await classify('函数', alienCategory, funcs, { expected: 409 })
    await classify('函数', null, funcs, { token: alien, expected: 404 })
    const question = randomUUID()
    const questionPath = `${account.id}/${question}/question/${randomUUID()}.jpg`
    const answerPath = `${account.id}/${question}/answer/${randomUUID()}.jpg`
    let fields = { ...questionFields(), title: '复习%_', body: '中文题干 2x + 3 = 11', category_id: curve, tags: ['易错', '复习', 'quiz', 'Quiz'], note: 'NOT_SENT_NOTE\n第二行',
      wrong_answer: 'NOT_SENT_WRONG', explanation_text: 'NOT_SENT_EXPLANATION' }
    const q = `/questions/${question}`
    function save(values: QuestionFields, rev: number | null, images: ImageSlot[] = [], expected = 200, key = q) {
      const form = new FormData()
      form.set('metadata', JSON.stringify({ fields: values, revision: rev }))
      for (const slot of images) form.set(slot, new Blob([jpeg], { type: 'image/jpeg' }), `${slot}.jpg`)
      return call<Question>(key, web, form, expected)
    }
    await save({ ...fields, question_image_path: questionPath }, null, [], 400)
    await save({ ...fields, category_id: alienCategory }, null, [], 409)
    assert.equal(await call(q, web), null)
    let row = await save({ ...fields, question_image_path: questionPath }, null, ['question'])
    assert.equal(row.revision, 1)
    assert.equal(row.review_due_on, null)
    fields = { ...fields, question_image_path: questionPath }
    assert.equal((await call(q, phone)).note, fields.note)
    assert.equal(await call(q, alien), null)
    assert.equal(await call(`${q}/prompt`, alien), null)
    const prompt = await call(`${q}/prompt`, phone)
    assert.equal(prompt.body, fields.body)
    for (const hidden of ['note', 'answer_text', 'answer_image_path', 'explanation_text', 'wrong_answer', 'mistake_reason']) assert.ok(!(hidden in prompt))
    assert.deepEqual(await call(`/images/${questionPath}`, phone), jpeg)
    await call(`/images/${questionPath}`, alien, undefined, 404)
    await classify('', null, curve, { remove: true, expected: 409 })
    await classify('', null, funcs, { remove: true, expected: 409 })
    const filters = `term=${encodeURIComponent('%_')}&tag=${encodeURIComponent('易错')}&state=missing`
    const filtered = await call(`/questions?category=${math}&${filters}`, phone)
    assert.equal(filtered[0].id, question)
    assert.deepEqual(filtered[0].category_path, ['数学', '函数', '二次函数'])
    assert.deepEqual(filtered[0].tags, fields.tags)
    assert.deepEqual(await call('/questions', alien), [])
    assert.deepEqual(await call('/tags', alien), [])
    assert.deepEqual(await call('/tags', phone).then(data => new Set(data)), new Set(fields.tags))
    await classify('函数', exam, funcs)
    assert.deepEqual(await call(`/questions?category=${math}`, web), [])
    const moved = await call(`/questions?category=${exam}&${filters}`, phone)
    assert.deepEqual(moved[0].category_path, ['期末', '函数', '二次函数'])

    for (const [utc, date] of [['2026-12-02 15:59:59', '2026-12-02'], ['2026-12-02 16:00:00', '2026-12-03']]) {
      assert.equal((await first<{ day: string }>(db, `SELECT ${beijingDaySql('CAST(? AS DATETIME)')} AS day`, utc))?.day, date)
    }
    const today = (await first<{ day: string }>(db, `SELECT ${beijingDaySql()} AS day`))!.day
    const offset = (n: number) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10)
    fields = { ...fields, answer_image_path: answerPath }
    row = await save(fields, 1, ['answer'])
    assert.equal(row.review_due_on, today)
    await save({ ...fields, note: '旧版覆盖' }, 1, [], 409)
    assert.equal((await call(`${q}`, phone)).note, fields.note)
    assert.deepEqual((await call('/questions?today=1', phone)).map((item: Question) => item.id), [question])
    const rate = (rev: number, correct: boolean, token = phone, expected = 200) => call(`${q}/rate`, token, { revision: rev, correct }, expected)
    await rate(row.revision, true, alien, 409)
    let r = await rate(row.revision, false)
    assert.deepEqual([r.review_due_on, r.review_streak], [offset(1), 0])
    r = await rate(r.revision, true)
    assert.deepEqual([r.review_due_on, r.review_streak], [offset(1), 0])
    assert.deepEqual(await call('/questions?today=1', web), [])
    for (const gap of [1, 3, 7, null]) {
      await execute(db, 'UPDATE questions SET review_due_on=? WHERE owner_id=? AND id=?', offset(-1), account.id, question)
      const old = r.revision
      r = await rate(old, true)
      assert.equal(r.review_due_on, gap === null ? null : offset(gap))
      await rate(old, false, web, 409)
    }
    assert.equal(r.review_streak, 4)
    r = await rate(r.revision, false)
    assert.deepEqual([r.review_due_on, r.review_streak], [offset(1), 0])
    fields = { ...fields, answer_image_path: null, note: '' }
    row = await save(fields, r.revision)
    assert.equal(row.review_due_on, null)
    assert.equal((await call(q, phone)).note, '')
    await call(`/images/${answerPath}`, phone, undefined, 404)
    fields = { ...fields, answer_text: 'NOT_SENT_ANSWER', note: 'NOT_SENT_NOTE' }
    row = await save(fields, row.revision)
    assert.equal(row.review_due_on, today)

    const config = { name: 'AI local', protocol: 'responses', baseUrl: 'https://fixture.example.com/v1', model: 'mock-model', vision: true }
    const ai = (input: object, token = web, expected = 200) => call('/ai', token, input, expected)
    await ai({ action: 'test', ...config, apiKey: providerKey })
    const { provider } = await ai({ action: 'save', ...config, apiKey: providerKey })
    const stored = await first<{ encrypted_key: string }>(db, 'SELECT encrypted_key FROM ai_providers WHERE owner_id=? AND id=?', account.id, provider.id)
    assert.ok(stored?.encrypted_key && !stored.encrypted_key.includes(providerKey))
    await ai({ action: 'test', ...config, id: provider.id, baseUrl: 'https://other.example.com/v1' }, web, 400)
    await ai({ action: 'default', id: provider.id }, alien, 404)
    const second = (await ai({ action: 'save', ...config, name: 'Second', apiKey: providerKey })).provider
    await Promise.all([ai({ action: 'default', id: provider.id }), ai({ action: 'default', id: second.id }, phone)])
    const providers = (await ai({ action: 'list' }, phone)).providers
    assert.equal(providers.filter((item: { isDefault: boolean }) => item.isDefault).length, 1)
    assert.ok(!JSON.stringify(providers).includes(providerKey) && !JSON.stringify(providers).includes('encrypted_key'))
    assert.deepEqual((await ai({ action: 'list' }, alien)).providers, [])
    const generate = { action: 'generate', id: question, revision: row.revision, textOnly: false }
    await ai(generate, alien, 404)
    await ai({ ...generate, revision: 1 }, web, 409)
    let release!: () => void
    providerWait = new Promise<void>((resolve) => { release = resolve })
    const entered = new Promise<void>((resolve) => { providerStarted = resolve })
    const generating = ai(generate)
    try {
      await Promise.race([entered, generating])
      await ai(generate, phone, 429)
    } finally { release() }
    assert.equal((await generating).draft.answer, '4')
    assert.match(seen.at(-1)!, /中文题干.*data:image\/jpeg;base64,/)
    assert.doesNotMatch(seen.at(-1)!, /NOT_SENT_|复习%_/)
    assert.equal((await call(q, phone)).revision, row.revision)
    await call(`${q}?revision=1`, web, undefined, 409, 'DELETE')
    await call(`${q}?revision=${row.revision}`, web, undefined, 200, 'DELETE')
    await call(`/images/${questionPath}`, phone, undefined, 404)
    await call('/auth/session', web, undefined, 200, 'DELETE')
    await call('/auth/session', web, undefined, 401)
    await call('/auth/session', phone)
    await execute(db, 'UPDATE sessions SET expires_at=UTC_TIMESTAMP()-INTERVAL 1 SECOND WHERE owner_id=?', account.id)
    await call('/auth/session', phone, undefined, 401)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    for (const owner of owners) {
      await execute(db, 'DELETE FROM questions WHERE owner_id=?', owner)
      for (let i = 0; i < 3; i++) {
        const leaves = await rows<{ id: string }>(db, 'SELECT id FROM categories c WHERE owner_id=? AND NOT EXISTS (SELECT 1 FROM categories k WHERE k.owner_id=c.owner_id AND k.parent_id=c.id)', owner)
        for (const leaf of leaves) await execute(db, 'DELETE FROM categories WHERE owner_id=? AND id=?', owner, leaf.id)
      }
      await execute(db, 'DELETE FROM users WHERE id=?', owner)
    }
    await db.end()
  }
})
