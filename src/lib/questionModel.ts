export const textFields = [
  'title', 'body', 'source', 'wrong_answer', 'mistake_reason', 'answer_text', 'explanation_text',
] as const
export const imageSlots = ['question', 'answer', 'explanation'] as const
export type ImageSlot = typeof imageSlots[number]
export type ImageColumn = `${ImageSlot}_image_path`
export type QuestionFields = Record<typeof textFields[number], string> & Record<ImageColumn, string | null> & { answer_ai: boolean; explanation_ai: boolean }
export type Question = QuestionFields & {
  id: string
  owner_id: string
  created_at: string
  updated_at: string
  revision: number
}
export type QuestionCard = {
  id: string
  title: string
  preview: string
  question_image_path: string | null
  has_answer: boolean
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
    textFields.every((field) => question[field] === fields[field]) &&
    imageSlots.every((slot) => question[imageColumn(slot)] === fields[imageColumn(slot)])
}

export function questionTitle(title: string, body: string) {
  return title.trim() || body.trim().split(/\r?\n/, 1)[0]?.slice(0, 64) || '图片错题'
}
