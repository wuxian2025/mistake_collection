export const textFields = [
  'title', 'body', 'source', 'wrong_answer', 'mistake_reason', 'answer_text', 'explanation_text', 'note',
] as const
export const imageSlots = ['question', 'answer', 'explanation'] as const
export type ImageSlot = typeof imageSlots[number]
export type ImageColumn = `${ImageSlot}_image_path`
export type QuestionFields = Record<typeof textFields[number], string> & Record<ImageColumn, string | null> & {
  answer_ai: boolean
  explanation_ai: boolean
  category_id: string | null
  tags: string[]
}
export type ReviewProgress = { review_due_on: string | null; review_streak: number }
export type QuestionStatus = 'missing' | 'review' | 'mastered'
export type Question = QuestionFields & ReviewProgress & {
  id: string
  owner_id: string
  created_at: string
  updated_at: string
  revision: number
}
export type QuestionPrompt = Pick<Question, 'id' | 'owner_id' | 'body' | 'question_image_path' | 'revision'> & ReviewProgress
export type QuestionCard = ReviewProgress & {
  id: string
  title: string
  preview: string
  question_image_path: string | null
  category_path: string[]
  tags: string[]
  created_at: string
}

export function imageColumn(slot: ImageSlot): ImageColumn {
  return `${slot}_image_path`
}

export function questionFields(question?: Question): QuestionFields {
  return {
    title: question?.title ?? '',
    body: question?.body ?? '',
    source: question?.source ?? '',
    wrong_answer: question?.wrong_answer ?? '',
    mistake_reason: question?.mistake_reason ?? '',
    answer_text: question?.answer_text ?? '',
    explanation_text: question?.explanation_text ?? '',
    note: question?.note ?? '',
    category_id: question?.category_id ?? null,
    tags: [...(question?.tags ?? [])],
    answer_ai: question?.answer_ai ?? false,
    explanation_ai: question?.explanation_ai ?? false,
    question_image_path: question?.question_image_path ?? null,
    answer_image_path: question?.answer_image_path ?? null,
    explanation_image_path: question?.explanation_image_path ?? null,
  }
}

export function matchesWrite(question: Question | null, fields: QuestionFields, revision: number) {
  return question?.revision === revision &&
    question.answer_ai === fields.answer_ai && question.explanation_ai === fields.explanation_ai &&
    question.category_id === fields.category_id &&
    question.tags.length === fields.tags.length && question.tags.every((tag, index) => tag === fields.tags[index]) &&
    textFields.every((field) => question[field] === fields[field]) &&
    imageSlots.every((slot) => question[imageColumn(slot)] === fields[imageColumn(slot)])
}

export function questionTitle(title: string, body: string) {
  return title.trim() || body.trim().split(/\r?\n/, 1)[0]?.slice(0, 64) || '图片错题'
}

export const statusLabels = { missing: '待补答案', review: '待复习', mastered: '已掌握' } satisfies Record<QuestionStatus, string>

export function questionStatus(progress: ReviewProgress): QuestionStatus {
  return progress.review_streak === 4 ? 'mastered' : progress.review_due_on ? 'review' : 'missing'
}

export function parseTags(input: string) {
  return [...new Set(input.split(/[,，、]/).map((tag) => tag.trim()).filter(Boolean))]
}
