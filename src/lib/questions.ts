import { assertAccount } from './auth.ts'
import { client } from './supabase.ts'
import { imageColumn, imageSlots, matchesWrite } from './questionModel.ts'
import type { ImageSlot, Question, QuestionCard, QuestionFields } from './questionModel.ts'

export const pageSize = 30
export const imagesBucket = 'question-images'
export type NewImages = Partial<Record<ImageSlot, Blob>>

export class StaleQuestion extends Error {
  constructor() {
    super('这道题已在其他页面更新或删除。请打开最新版本对照后再编辑。')
  }
}

export class UnconfirmedSave extends Error {
  constructor() {
    super('保存结果待确认。网络恢复后请点「确认保存结果」，系统会先检查服务器上的记录。')
  }
}

export async function listQuestions(term: string, offset: number) {
  const { data, error } = await client().rpc('search_questions', { term, page_offset: offset })
  if (error) throw error
  const cards = (data ?? []) as QuestionCard[]
  return { cards: cards.slice(0, pageSize), more: cards.length > pageSize }
}

export async function getQuestion(id: string, owner?: string) {
  const query = client().from('questions').select('*').eq('id', id)
  if (owner) query.eq('owner_id', owner)
  const { data, error } = await query.maybeSingle()
  if (error) throw error
  return data as Question | null
}

export type QuestionWrite = {
  owner: string
  id: string
  base: Question | null
  fields: QuestionFields
  uploaded: string[]
  attempted: boolean
}

export async function prepareWrite(owner: string, id: string, base: Question | null, fields: QuestionFields, images: NewImages): Promise<QuestionWrite> {
  const write: QuestionWrite = { owner, id, base, fields: { ...fields }, uploaded: [], attempted: false }
  try {
    for (const slot of imageSlots) {
      const image = images[slot]
      if (!image) continue
      assertAccount(owner)
      const path = `${owner}/${id}/${slot}/${crypto.randomUUID()}.jpg`
      write.uploaded.push(path)
      const { error } = await client().storage.from(imagesBucket).upload(path, image)
      if (error) throw error
      write.fields[imageColumn(slot)] = path
    }
  } catch (error) {
    await removeFiles(owner, write.uploaded)
    throw error
  }
  return write
}

export async function saveQuestion(write: QuestionWrite) {
  const { owner, id, base, fields, uploaded } = write
  const revision = (base?.revision ?? 0) + 1
  const finish = async (saved: Question) => {
    const oldPaths = base ? attachmentPaths(base).filter((path) => !attachmentPaths(saved).includes(path)) : []
    await removeFiles(owner, oldPaths)
    return saved
  }
  assertAccount(owner)

  const wasAttempted = write.attempted
  if (wasAttempted) {
    const current = await readBack(id, owner)
    if (current && matchesWrite(current, fields, revision)) return finish(current)
    // A prior write may have succeeded and then been superseded. Keep its files for inspection.
    if (base ? current?.revision !== base.revision : current !== null) {
      rememberFiles(owner, uploaded)
      throw new StaleQuestion()
    }
  }

  write.attempted = true
  assertAccount(owner)
  const table = client().from('questions')
  const mutation = base
    ? table.update(fields).eq('id', id).eq('owner_id', owner).eq('revision', base.revision)
    : table.insert({ id, owner_id: owner, ...fields })
  let result
  try {
    result = await mutation.select('*').maybeSingle()
  } catch {
    // Check server state even when fetch rejects rather than returning an error response.
  }
  if (result?.data) return finish(result.data as Question)

  const current = await readBack(id, owner)
  if (current && matchesWrite(current, fields, revision)) return finish(current)
  const knownFailure = result && result.status >= 400 && result.status < 500 && result.status !== 408 && result.status !== 429
  if ((base && current?.revision !== base.revision) || (!base && current)) {
    if (!wasAttempted && result && (!result.error || knownFailure)) await removeFiles(owner, uploaded)
    else rememberFiles(owner, uploaded)
    throw new StaleQuestion()
  }
  if (knownFailure) {
    if (wasAttempted) rememberFiles(owner, uploaded)
    else await removeFiles(owner, uploaded)
    throw result?.error ?? new Error('服务器拒绝保存，请检查内容后重试。')
  }
  throw new UnconfirmedSave()
}

export async function deleteQuestion(question: Question) {
  assertAccount(question.owner_id)
  const { id, revision } = question
  const { data, error } = await client().from('questions').delete().eq('id', id).eq('owner_id', question.owner_id).eq('revision', revision).select('id').maybeSingle()
  if (!data) {
    const current = await getQuestion(id, question.owner_id)
    assertAccount(question.owner_id)
    if (current) {
      if (current.revision !== revision) throw new StaleQuestion()
      throw error ?? new Error('删除未完成，请重试。')
    }
  }
  await removeFiles(question.owner_id, attachmentPaths(question))
}

async function readBack(id: string, owner: string) {
  try {
    const current = await getQuestion(id, owner)
    assertAccount(owner)
    return current
  } catch {
    throw new UnconfirmedSave()
  }
}

function attachmentPaths(fields: QuestionFields) {
  return imageSlots.flatMap((slot) => {
    const path = fields[imageColumn(slot)]
    return path ? [path] : []
  })
}

// These paths may still be referenced. Maintenance must check the database before removing them.
function rememberFiles(owner: string, paths: string[]) {
  if (!paths.length) return
  try {
    const key = `mistake-collection:cleanup:${owner}`
    const previous = JSON.parse(localStorage.getItem(key) ?? '[]') as string[]
    localStorage.setItem(key, JSON.stringify([...new Set([...previous, ...paths])]))
  } catch {
    console.warn('Could not record pending question-image cleanup.')
  }
}

async function removeFiles(owner: string, paths: string[]) {
  if (!paths.length) return
  try {
    assertAccount(owner)
    const { error } = await client().storage.from(imagesBucket).remove(paths)
    if (error) throw error
  } catch {
    rememberFiles(owner, paths)
  }
}

export function errorText(error: unknown) {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
  if (/invalid login credentials/i.test(message)) return '邮箱或密码不正确。'
  if (/failed to fetch|load failed|networkerror|network request failed/i.test(message)) return '无法连接服务器，请检查网络后重试。'
  return message || '操作失败，请重试。'
}
