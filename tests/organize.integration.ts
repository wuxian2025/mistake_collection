import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'

test('categories, private notes, and review scheduling use the same account and revision rules', async () => {
  const url = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
  assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/)
  const key = process.env.SUPABASE_PUBLISHABLE_KEY
  const secret = process.env.SUPABASE_SECRET_KEY
  assert.ok(key && secret, 'Read local credentials from `npx supabase status`.')
  const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  const admin = createClient(url, secret, { auth })
  const users: string[] = []
  async function signIn(email: string, password: string) {
    const api = createClient(url, key!, { auth })
    assert.ifError((await api.auth.signInWithPassword({ email, password })).error)
    return api
  }
  async function createAccount() {
    const email = `${crypto.randomUUID()}@example.com`
    const password = crypto.randomUUID()
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    assert.ifError(error)
    users.push(data.user!.id)
    return { api: await signIn(email, password), owner: data.user!.id, email, password }
  }

  try {
    const { api, owner, email, password } = await createAccount()
    const secondDevice = await signIn(email, password)
    const { api: other } = await createAccount()
    function mutate(target: string | null, parent: string | null, label: string, remove = false, client = api) {
      return client.rpc('change_category', { target, parent, label, remove })
    }
    async function add(label: string, parent: string | null = null, client = api) {
      const { data, error } = await mutate(null, parent, label, false, client)
      assert.ifError(error)
      return data as string
    }
    const math = await add('数学')
    const functions = await add('函数', math)
    const quadratic = await add('二次函数', functions)
    const exam = await add('期末')
    const spare = await add('备用')
    const alien = await add('数学', null, other)
    assert.match((await mutate(null, math, '函数')).error?.message ?? '', /同级/)
    assert.match((await mutate(null, null, ' 数学 ')).error?.message ?? '', /同级/)
    assert.match((await mutate(null, quadratic, '第四级')).error?.message ?? '', /三级/)
    assert.match((await mutate(math, quadratic, '数学')).error?.message ?? '', /自身或子分类/)
    assert.match((await mutate(functions, functions, '函数')).error?.message ?? '', /自身或子分类/)
    assert.match((await mutate(math, exam, '数学')).error?.message ?? '', /三级/)
    assert.match((await mutate(functions, alien, '函数')).error?.message ?? '', /上级分类不存在/)
    assert.match((await mutate(math, null, '', true, other)).error?.message ?? '', /不存在/)
    assert.deepEqual((await other.from('categories').select('id')).data, [{ id: alien }])
    assert.ok((await api.from('categories').update({ parent_id: quadratic }).eq('id', math)).error)
    const concurrent = await Promise.all([mutate(exam, spare, '期末'), mutate(spare, exam, '备用')])
    assert.equal(concurrent.filter((request) => !request.error).length, 1)
    assert.ifError((await mutate(exam, null, '期末')).error)
    assert.ifError((await mutate(spare, null, '备用')).error)

    const id = crypto.randomUUID()
    const direct = crypto.randomUUID()
    const loose = crypto.randomUUID()
    const multiLine = '先看开口方向\n再检查对称轴'
    assert.equal((await api.from('questions').insert({ id, body: '二次函数', category_id: alien })).error?.code, '23503')
    assert.ifError((await api.from('questions').insert([
      { id, body: '二次函数图像', category_id: quadratic, tags: ['易错', '期末'], note: multiLine },
      { id: direct, body: '二次函数预习', category_id: math, tags: ['预习'] },
      { id: loose, body: '二次函数速记' },
    ], { defaultToNull: false })).error)
    assert.deepEqual((await secondDevice.from('questions').select('note, review_due_on').eq('id', id).single()).data,
      { note: multiLine, review_due_on: null })
    assert.deepEqual((await other.from('questions').select('note').eq('id', id)).data, [])
    assert.deepEqual((await other.rpc('list_question_tags')).data, [])
    assert.deepEqual(new Set((await api.rpc('list_question_tags')).data), new Set(['易错', '期末', '预习']))
    assert.match((await mutate(quadratic, null, '', true)).error?.message ?? '', /先移走/)
    assert.match((await mutate(functions, null, '', true)).error?.message ?? '', /先移走/)
    assert.ifError((await mutate(spare, null, '', true)).error)
    assert.equal((await api.from('questions').update({ category_id: spare }).eq('id', id)).error?.code, '23503')

    async function search(filters: Record<string, unknown> = {}, client = api) {
      const { data, error } = await client.rpc('search_questions', { term: '', page_offset: 0, ...filters })
      assert.ifError(error)
      return data as { id: string; category_path: string[]; tags: string[] }[]
    }
    assert.deepEqual(new Set((await search({ category: math })).map(q => q.id)), new Set([id, direct]))
    assert.deepEqual(await search({ category: math, term: '图像', tag: '易错', state: 'missing' }), [
      { ...(await search({ category: quadratic }))[0], category_path: ['数学', '函数', '二次函数'], tags: ['易错', '期末'] },
    ])
    assert.deepEqual(await search({ category: math, tag: '易错', state: 'review' }), [])
    assert.deepEqual((await search({ uncategorized: true })).map(q => q.id), [loose])
    assert.deepEqual(await search({ category: math }, other), [])
    assert.ifError((await mutate(functions, exam, '函数')).error)
    assert.deepEqual((await search({ category: math })).map(q => q.id), [direct])
    assert.deepEqual((await search({ category: exam }, secondDevice))[0].category_path, ['期末', '函数', '二次函数'])

    async function day(instant: string) {
      const { data, error } = await api.rpc('beijing_review_day', { instant })
      assert.ifError(error)
      return data as string
    }
    assert.equal(await day('2026-12-02T15:59:59Z'), '2026-12-02')
    assert.equal(await day('2026-12-02T16:00:00Z'), '2026-12-03')
    const today = await day(new Date().toISOString())
    const offset = (days: number) => new Date(Date.parse(today) + days * 86400_000).toISOString().slice(0, 10)
    async function update(fields: Record<string, unknown>, client = api) {
      const { data, error } = await client.from('questions').update(fields).eq('id', id).select().single()
      assert.ifError(error)
      return data
    }
    async function rate(revision: number, correct: boolean, client = api) {
      const { data, error } = await client.rpc('rate_question', { target: id, expected_revision: revision, correct }).maybeSingle()
      assert.ifError(error)
      return data
    }
    async function grade(revision: number, correct: boolean, next: string | null, streak: number) {
      const scored = await rate(revision, correct)
      assert.deepEqual(scored, { revision: revision + 1, review_due_on: next, review_streak: streak })
      return revision + 1
    }
    assert.ok((await api.from('questions').update({ review_streak: 4 }).eq('id', id)).error)
    const cleared = await update({ note: '' }, secondDevice)
    assert.equal(cleared.note, '')
    assert.equal(await rate(cleared.revision, true), null)
    assert.deepEqual(await search({ today_only: true }), [])
    const imagePath = `${owner}/${id}/answer/${crypto.randomUUID()}.jpg`
    const answered = await update({ answer_image_path: imagePath, note: multiLine })
    assert.equal(answered.review_due_on, today)
    assert.deepEqual((await search({ today_only: true }, secondDevice)).map(q => q.id), [id])
    assert.equal(await rate(answered.revision, true, other), null)
    let revision = await grade(answered.revision, false, offset(1), 0)
    revision = await grade(revision, true, offset(1), 0) // early practice
    await grade(revision, false, offset(1), 0)
    assert.deepEqual(await search({ today_only: true }), [])
    assert.equal((await update({ note: '只改笔记' }, secondDevice)).review_due_on, offset(1))
    for (const [i, gap] of [1, 3, 7, null].entries()) {
      const due = await update({ review_due_on: offset(-1) }, admin)
      if (i === 0) {
        const scored = await Promise.all([rate(due.revision, true), rate(due.revision, true, secondDevice)])
        const settlements = scored.filter(Boolean)
        assert.deepEqual(settlements, [{ revision: due.revision + 1, review_due_on: offset(1), review_streak: 1 }])
        assert.equal(await rate(due.revision, false, secondDevice), null)
      } else {
        revision = await grade(due.revision, true, gap === null ? null : offset(gap), i + 1)
      }
    }
    assert.deepEqual((await search({ state: 'mastered' }, secondDevice)).map(q => q.id), [id])
    assert.deepEqual(await search({ today_only: true }), [])
    revision = await grade(revision, true, null, 4)
    await grade(revision, false, offset(1), 0)
    const paused = await update({ answer_image_path: null })
    assert.equal(paused.review_due_on, null)
    assert.equal(paused.review_streak, 0)
    assert.equal(await rate(paused.revision, true), null)
    assert.equal((await update({ answer_text: '重新补录' }, secondDevice)).review_due_on, today)
    assert.deepEqual((await search({ today_only: true })).map(q => q.id), [id])
  } finally {
    for (const owner of users) assert.ifError((await admin.auth.admin.deleteUser(owner)).error)
  }
})
