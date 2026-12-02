import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { questionFields } from '../src/lib/questionModel.ts'

const bucket = 'question-images'

test('local Supabase applies account isolation, revisions and attachment constraints', async () => {
  const url = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
  assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/)
  const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY
  const secret = process.env.SUPABASE_SECRET_KEY
  assert.ok(publicKey && secret, 'Read local credentials from `npx supabase status`.')
  const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  const admin = createClient(url, secret, { auth })
  const anonymous = createClient(url, publicKey, { auth })
  const users: string[] = []
  const files: string[] = []
  const id = crypto.randomUUID()

  async function makeAccount(prefix: string) {
    const email = `${prefix}-${id}@example.com`
    const password = crypto.randomUUID()
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    assert.ifError(created.error)
    const owner = created.data.user!.id
    users.push(owner)
    const account = createClient(url, publicKey!, { auth })
    assert.ifError((await account.auth.signInWithPassword({ email, password })).error)
    return { owner, account }
  }

  try {
    const a = await makeAccount('a')
    const b = await makeAccount('b')
    const imagePath = `${a.owner}/${id}/question/${crypto.randomUUID()}.jpg`
    const solutionPath = `${a.owner}/${id}/explanation/${crypto.randomUUID()}.jpg`
    const blockedPath = `${a.owner}/${id}/answer/${crypto.randomUUID()}.jpg`
    const image = new Blob([Uint8Array.from([255, 216, 255, 217])], { type: 'image/jpeg' })
    files.push(imagePath, solutionPath, blockedPath)

    for (const subject of [b.account, anonymous]) {
      assert.ok((await subject.storage.from(bucket).upload(blockedPath, image)).error)
    }
    assert.ifError((await a.account.storage.from(bucket).upload(imagePath, image)).error)
    assert.ifError((await a.account.storage.from(bucket).upload(solutionPath, image)).error)
    assert.ok((await a.account.storage.from(bucket).upload(`${a.owner}/${id}/answer/plain.jpg`, new Blob(['x'], { type: 'text/plain' }))).error)
    assert.ok((await a.account.from('questions').insert({ id, body: '  ' })).error)
    assert.ok((await a.account.from('questions').insert({ id, owner_id: b.owner, body: '题干' })).error)
    assert.ok((await a.account.from('questions').insert({ id, question_image_path: solutionPath })).error)

    const fields = { ...questionFields(), title: '一元方程%_', question_image_path: imagePath }
    const created = await a.account.from('questions').insert({ id, owner_id: a.owner, ...fields }).select().single()
    assert.ifError(created.error)
    assert.equal(created.data.revision, 1)

    for (const subject of [b.account, anonymous]) {
      assert.ok((await subject.from('questions').select().eq('id', id)).data?.length !== 1)
      assert.ok((await subject.from('questions').update({ body: '其他账号' }).eq('id', id).select()).data?.length !== 1)
      assert.ok((await subject.from('questions').delete().eq('id', id).select()).data?.length !== 1)
      assert.ok((await subject.storage.from(bucket).download(imagePath)).error)
      await subject.storage.from(bucket).remove([imagePath])
      assert.ifError((await a.account.storage.from(bucket).download(imagePath)).error)
    }
    assert.deepEqual((await b.account.rpc('search_questions', { term: '方程', page_offset: 0 })).data, [])
    for (const term of ['方程', '%_', '']) {
      const listed = await a.account.rpc('search_questions', { term, page_offset: 0 })
      assert.ifError(listed.error)
      assert.deepEqual(listed.data.map((q: { id: string }) => q.id), [id])
      assert.equal(listed.data[0].has_answer, false)
    }
    assert.deepEqual((await a.account.rpc('search_questions', { term: '缺失%', page_offset: 0 })).data, [])

    const saved = await a.account.from('questions').update({ answer_text: 'x＝4', explanation_image_path: solutionPath })
      .eq('id', id).eq('revision', 1).select().single()
    assert.ifError(saved.error)
    assert.equal(saved.data.revision, 2)
    assert.equal(saved.data.answer_text, 'x＝4')
    assert.deepEqual((await a.account.from('questions').update({ answer_text: '过期编辑' }).eq('id', id).eq('revision', 1).select()).data, [])
    assert.deepEqual((await a.account.from('questions').delete().eq('id', id).eq('revision', 1).select()).data, [])
    assert.equal((await a.account.rpc('search_questions', { term: '', page_offset: 0 })).data[0].has_answer, true)
    const removed = await a.account.from('questions').delete().eq('id', id).eq('revision', 2).select('id').single()
    assert.ifError(removed.error)
    assert.equal(removed.data.id, id)
  } finally {
    if (files.length) await admin.storage.from(bucket).remove(files)
    for (const owner of users) await admin.auth.admin.deleteUser(owner)
  }
})
