import type { Pool } from 'mysql2/promise'
import { imageColumn, imageSlots, questionFields, textFields } from '../src/lib/questionModel.ts'
import type { ImageSlot, Question, QuestionFields, QuestionPrompt, ReviewProgress } from '../src/lib/questionModel.ts'
import { ApiError, execute, first, rows, withOwner } from './db.ts'
import type { Db } from './db.ts'
import { invalid, object, optionalId, readBody, revision, uuidPattern } from './input.ts'

const editable = Object.keys(questionFields()) as (keyof QuestionFields)[]
const maxImageBytes = 5 * 1024 * 1024
const stale = () => new ApiError(409, 'stale', '这道题已在其他页面更新或删除。请先查看最新版本。')
const missing = () => new ApiError(409, 'missing_category', '所选分类已删除。草稿已保留，请重新选择分类或改为「未分类」。')
const answer = (q: QuestionFields | null) => !!q && (!!q.answer_text.trim() || !!q.answer_image_path)
export const beijingDaySql = (utc = 'UTC_TIMESTAMP()') => `DATE(${utc} + INTERVAL 8 HOUR)`
const daySql = beijingDaySql()

async function today(db: Db) {
  return (await first<{ day: string }>(db, `SELECT ${daySql} AS day`))!.day
}

export async function getQuestion(db: Db, owner: string, id: string) {
  const row = await first<Question>(db, 'SELECT * FROM questions WHERE owner_id = ? AND id = ?', owner, id)
  if (!row) return null
  return { ...row, answer_ai: !!row.answer_ai, explanation_ai: !!row.explanation_ai }
}

export function getPrompt(db: Db, owner: string, id: string) {
  return first<QuestionPrompt>(db, `SELECT id, owner_id, body, question_image_path, revision, review_due_on, review_streak
    FROM questions WHERE owner_id = ? AND id = ?`, owner, id)
}

export async function listQuestions(db: Db, owner: string, params: URLSearchParams) {
  const term = params.get('term') ?? ''
  const category = params.get('category')
  const tag = params.get('tag')
  const state = params.get('state')
  const due = params.get('today') === '1'
  const loose = params.get('uncategorized') === '1'
  const offset = Number(params.get('offset') ?? 0)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10_000_000 || term.length > 500 || (tag?.length ?? 0) > 160) invalid('筛选条件无效。')
  optionalId(category)
  return rows(db, `WITH RECURSIVE tree AS (
    SELECT id, JSON_ARRAY(id) AS ids, JSON_ARRAY(name) AS names FROM categories WHERE owner_id = ? AND parent_id IS NULL
    UNION ALL
    SELECT c.id, JSON_ARRAY_APPEND(t.ids, '$', c.id), JSON_ARRAY_APPEND(t.names, '$', c.name)
    FROM tree t JOIN categories c ON c.owner_id = ? AND c.parent_id = t.id
  )
  SELECT q.id, q.title, LEFT(q.body, 180) AS preview, q.question_image_path, q.created_at,
    COALESCE(t.names, JSON_ARRAY()) AS category_path, q.tags, q.review_due_on, q.review_streak
  FROM questions q LEFT JOIN tree t ON t.id = q.category_id
  WHERE q.owner_id = ? AND (LOCATE(LOWER(?), LOWER(q.title)) > 0 OR LOCATE(LOWER(?), LOWER(q.body)) > 0)
    AND (? IS NULL OR JSON_CONTAINS(t.ids, JSON_QUOTE(?))) AND (NOT ? OR q.category_id IS NULL)
    AND (? IS NULL OR JSON_CONTAINS(q.tags, JSON_QUOTE(?))) AND (? IS NULL OR ? = CASE
      WHEN q.review_streak = 4 THEN 'mastered' WHEN q.review_due_on IS NOT NULL THEN 'review' ELSE 'missing' END)
    AND (NOT ? OR q.review_due_on <= ${daySql})
  ORDER BY IF(?, q.review_due_on, NULL), q.created_at DESC, q.id DESC LIMIT 31 OFFSET ${offset}`,
  owner, owner, owner, term, term, category, category, loose, tag, tag, state, state, due, due)
}

export async function listQuestionTags(db: Db, owner: string) {
  const tags = await rows<{ tag: string }>(db, `SELECT DISTINCT CONVERT(t.tag USING utf8mb4) COLLATE utf8mb4_bin AS tag FROM questions q
    CROSS JOIN JSON_TABLE(q.tags, '$[*]' COLUMNS (tag VARCHAR(160) PATH '$')) t WHERE q.owner_id = ? ORDER BY tag`, owner)
  return tags.map((row) => row.tag)
}

export function parseImagePath(path: string, owner: string) {
  const [account, question, slot, file, extra] = path.split('/')
  if (extra !== undefined || account !== owner || !uuidPattern.test(question ?? '') || !imageSlots.includes(slot as ImageSlot) ||
      !file?.endsWith('.jpg') || !uuidPattern.test(file.slice(0, -4))) return null
  return { question, slot }
}

export async function getImage(db: Db, owner: string, path: string) {
  if (!parseImagePath(path, owner)) return null
  return (await first<{ bytes: Buffer }>(db, 'SELECT bytes FROM question_images WHERE owner_id = ? AND path = ?', owner, path))?.bytes ?? null
}

async function readSave(request: Request, owner: string, id: string) {
  if (!/^multipart\/form-data;/i.test(request.headers.get('content-type') ?? '')) invalid('请提交错题表单。')
  const bytes = await readBody(request, 17 * 1024 * 1024)
  const form = await new Response(new Uint8Array(bytes), { headers: request.headers }).formData().catch(() => invalid('错题表单格式有误。'))
  const metadata = form.get('metadata')
  if (typeof metadata !== 'string') invalid()
  let saved
  try { saved = JSON.parse(metadata) } catch { invalid() }
  const input = object(saved)
  const expected = input.revision === null ? null : revision(input.revision)
  const values = object(input.fields)
  const fields = questionFields()
  for (const field of textFields) {
    const value = values[field]
    if (typeof value !== 'string' || Buffer.byteLength(value) > 60_000) invalid('有一处文字内容太长或格式不正确。')
    fields[field] = value
  }
  for (const key of ['answer_ai', 'explanation_ai'] as const) {
    const value = values[key]
    if (typeof value !== 'boolean') invalid()
    fields[key] = value
  }
  const tags: unknown = values.tags
  if (!Array.isArray(tags) || tags.length > 20 || !tags.every((tag) => typeof tag === 'string' && tag.trim() && tag.length <= 160)) invalid('最多可添加 20 个标签，每个标签不得超过 160 个字符。')
  fields.tags = [...new Set<string>(tags.map((tag: string) => tag.trim()))]
  fields.category_id = optionalId(values.category_id)
  const images = new Map<ImageSlot, Buffer>()
  for (const slot of imageSlots) {
    const image = form.get(slot)
    if (image !== null) {
      if (typeof image === 'string' || image.size > maxImageBytes || image.size < 4 || image.type !== 'image/jpeg') invalid('图片必须是 5 MB 以内的 JPEG。')
      const bytes = Buffer.from(await image.arrayBuffer())
      if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) invalid('无法读取 JPEG 图片。')
      images.set(slot, bytes)
    }
    const key = imageColumn(slot)
    const path = values[key]
    if (path !== null) {
      const parts = typeof path === 'string' ? parseImagePath(path, owner) : null
      if (!parts || parts.question !== id || parts.slot !== slot) invalid('图片与当前错题不匹配。')
    } else if (images.has(slot)) invalid('图片缺少对应位置。')
    fields[key] = path as string | null
  }
  if (!fields.body.trim() && !fields.question_image_path) invalid('请填写文字题干，或添加一张题图。')
  return { fields, expected, images }
}

export async function saveQuestion(db: Pool, owner: string, id: string, request: Request) {
  const { fields, expected, images } = await readSave(request, owner, id)
  return withOwner(db, owner, async (conn) => {
    const previous = await getQuestion(conn, owner, id)
    if ((previous?.revision ?? null) !== expected) throw stale()
    if (fields.category_id && !await first(conn, 'SELECT id FROM categories WHERE owner_id = ? AND id = ?', owner, fields.category_id)) throw missing()
    for (const slot of imageSlots) {
      const path = fields[imageColumn(slot)]
      const prior = previous?.[imageColumn(slot)] ?? null
      if (path && ((path !== prior) !== images.has(slot))) invalid('图片缺失或已使用，请重新添加。')
    }
    const due = !answer(fields) ? null : answer(previous) ? previous?.review_due_on ?? null : await today(conn)
    const streak = answer(fields) && answer(previous) ? previous!.review_streak : 0
    const params = editable.map((key) => key === 'tags' ? JSON.stringify(fields.tags) : fields[key] as string | boolean | null)
    if (previous) {
      await execute(conn, `UPDATE questions SET ${editable.map((key) => `${key} = ?`).join(', ')}, review_due_on = ?, review_streak = ?,
        revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE owner_id = ? AND id = ?`, ...params, due, streak, owner, id)
    } else {
      await execute(conn, `INSERT INTO questions (owner_id, id, ${editable.join(', ')}, review_due_on, review_streak)
        VALUES (${Array(editable.length + 4).fill('?').join(', ')})`, owner, id, ...params, due, streak)
    }
    for (const slot of imageSlots) {
      const bytes = images.get(slot)
      const path = fields[imageColumn(slot)]
      if (bytes) await execute(conn, 'INSERT INTO question_images (owner_id, question_id, path, bytes) VALUES (?, ?, ?, ?)', owner, id, path, bytes)
      const oldPath = previous?.[imageColumn(slot)]
      if (oldPath && oldPath !== path) await execute(conn, 'DELETE FROM question_images WHERE owner_id = ? AND path = ?', owner, oldPath)
    }
    return (await getQuestion(conn, owner, id))!
  })
}

export async function deleteQuestion(db: Pool, owner: string, id: string, expected: number) {
  return withOwner(db, owner, async (conn) => {
    const get = await first<{ revision: number }>(conn, 'SELECT revision FROM questions WHERE owner_id = ? AND id = ?', owner, id)
    if (get && get.revision !== expected) throw stale()
    if (get) await execute(conn, 'DELETE FROM questions WHERE owner_id = ? AND id = ?', owner, id)
    return { ok: true }
  })
}

export async function rateQuestion(db: Pool, owner: string, id: string, input: Record<string, unknown>) {
  const expected = revision(input.revision)
  if (typeof input.correct !== 'boolean') invalid()
  return withOwner(db, owner, async (conn) => {
    const current = await first<ReviewProgress & { revision: number }>(conn,
      'SELECT review_due_on, review_streak, revision FROM questions WHERE owner_id = ? AND id = ?', owner, id)
    if (!current || current.revision !== expected || (current.review_due_on === null && current.review_streak !== 4)) throw stale()
    let { review_due_on: due, review_streak: streak } = current
    const date = await today(conn)
    if (!due || due <= date) {
      if (!input.correct) streak = 0
      else if (due) streak++
      const gap = input.correct ? [0, 1, 3, 7][streak] : 1
      if (streak === 4) due = null
      else {
        const next = new Date(`${date}T00:00:00Z`)
        next.setUTCDate(next.getUTCDate() + gap)
        due = next.toISOString().slice(0, 10)
      }
    }
    await execute(conn, `UPDATE questions SET review_due_on = ?, review_streak = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(3)
      WHERE owner_id = ? AND id = ?`, due, streak, owner, id)
    return { review_due_on: due, review_streak: streak, revision: expected + 1 }
  })
}
