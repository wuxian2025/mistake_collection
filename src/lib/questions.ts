import { ApiRequestError, postJson } from './api.ts'
import { assertAccount, authed, authJson } from './auth.ts'
import { imageColumn, imageSlots, matchesWrite } from './questionModel.ts'
import { uuid } from './uuid.ts'
import type { ImageSlot, Question, QuestionCard, QuestionFields, QuestionPrompt, QuestionStatus, ReviewProgress } from './questionModel.ts'

export const pageSize = 30
export type NewImages = Partial<Record<ImageSlot, Blob>>

export class StaleQuestion extends Error {
  constructor() {
    super('这道题已在其他页面更新或删除。请打开最新版本对照后再编辑。')
  }
}
export class MissingCategory extends Error {
  constructor() {
    super('所选分类已删除。草稿已保留，请重新选择分类或改为「未分类」。')
  }
}
export class UnconfirmedSave extends Error {
  constructor() {
    super('保存结果待确认。网络恢复后请点「确认保存结果」，系统会先检查服务器上的记录。')
  }
}

export async function listQuestions(filters: {
  term: string; category: string | null; tag: string; state: QuestionStatus | ''; today: boolean
}, offset: number) {
  const query = new URLSearchParams({ term: filters.term, offset: String(offset) })
  if (filters.category === null) query.set('uncategorized', '1')
  else if (filters.category !== 'all') query.set('category', filters.category)
  if (filters.tag) query.set('tag', filters.tag)
  if (filters.state) query.set('state', filters.state)
  if (filters.today) query.set('today', '1')
  const cards = await authJson<QuestionCard[]>(`/questions?${query}`)
  return { cards: cards.slice(0, pageSize), more: cards.length > pageSize }
}

export async function getQuestion(id: string, owner?: string) {
  if (owner) assertAccount(owner)
  const row = await authJson<Question | null>(`/questions/${id}`)
  if (owner) assertAccount(owner)
  return row
}

export const listQuestionTags = () => authJson<string[]>('/tags')
export const getQuestionPrompt = (id: string) => authJson<QuestionPrompt | null>(`/questions/${id}/prompt`)

export async function downloadImage(path: string, signal: AbortSignal) {
  const response = await authed(`/images/${path}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) })
  return response.blob()
}

export async function rateQuestion(question: QuestionPrompt, correct: boolean) {
  assertAccount(question.owner_id)
  try {
    return await authJson<ReviewProgress>(`/questions/${question.id}/rate`, postJson({ revision: question.revision, correct }))
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'stale') throw new StaleQuestion()
    throw error
  }
}

export type QuestionWrite = {
  owner: string
  id: string
  base: Question | null
  fields: QuestionFields
  images: NewImages
  attempted: boolean
}

export function prepareWrite(owner: string, id: string, base: Question | null, fields: QuestionFields, images: NewImages): QuestionWrite {
  assertAccount(owner)
  const copy = { ...fields, tags: [...fields.tags] }
  for (const slot of imageSlots) {
    if (images[slot]) copy[imageColumn(slot)] = `${owner}/${id}/${slot}/${uuid()}.jpg`
  }
  return { owner, id, base, fields: copy, images: { ...images }, attempted: false }
}

export async function saveQuestion(write: QuestionWrite) {
  const { owner, id, base, fields, images } = write
  const expected = base?.revision ?? null
  const intendedRevision = (expected ?? 0) + 1
  async function confirm() {
    let current: Question | null
    try { current = await getQuestion(id, owner) } catch { throw new UnconfirmedSave() }
    if (current && matchesWrite(current, fields, intendedRevision)) return current
    if ((current?.revision ?? null) !== expected) throw new StaleQuestion()
    return null
  }
  assertAccount(owner)
  if (write.attempted) {
    const confirmed = await confirm()
    if (confirmed) return confirmed
  }
  const form = new FormData()
  form.set('metadata', JSON.stringify({ revision: expected, fields }))
  for (const slot of imageSlots) if (images[slot]) form.set(slot, images[slot], `${slot}.jpg`)
  write.attempted = true
  try {
    return await authJson<Question>(`/questions/${id}`, { method: 'POST', body: form })
  } catch (error) {
    if (error instanceof ApiRequestError) {
      if (error.code === 'stale') {
        const confirmed = await confirm()
        if (confirmed) return confirmed
        throw new StaleQuestion()
      }
      if (error.code === 'missing_category') throw new MissingCategory()
      if (error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429) throw error
    }
    const confirmed = await confirm()
    if (confirmed) return confirmed
    throw new UnconfirmedSave()
  }
}

export async function deleteQuestion(question: Question) {
  assertAccount(question.owner_id)
  try {
    await authJson(`/questions/${question.id}?revision=${question.revision}`, { method: 'DELETE' })
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'stale') throw new StaleQuestion()
    const current = await getQuestion(question.id, question.owner_id)
    if (current) {
      if (current.revision !== question.revision) throw new StaleQuestion()
      throw error
    }
  }
}

export function errorText(error: unknown) {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
  return message || '操作失败，请重试。'
}
