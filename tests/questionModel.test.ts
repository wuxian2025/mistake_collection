import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchesWrite, parseTags, questionFields, questionTitle } from '../src/lib/questionModel.ts'

const fields = { ...questionFields(), body: '含图题干', question_image_path: 'owner/id/question/image.jpg' }
const row = { ...fields, id: 'id', owner_id: 'owner', revision: 2, created_at: '', updated_at: '', review_due_on: null, review_streak: 0 }

test('write confirmation checks revision, text, and attachment paths', () => {
  assert.equal(matchesWrite(row, fields, 2), true)
  assert.equal(matchesWrite(row, fields, 3), false)
  assert.equal(matchesWrite(row, { ...fields, explanation_text: '后来补录了答案' }, 2), false)
  assert.equal(matchesWrite(row, { ...fields, question_image_path: null }, 2), false)
  assert.equal(matchesWrite(row, { ...fields, explanation_ai: true }, 2), false)
  assert.equal(matchesWrite(row, { ...fields, note: '草稿笔记' }, 2), false)
  assert.equal(matchesWrite(row, { ...fields, category_id: 'old-category' }, 2), false)
  assert.equal(matchesWrite(row, { ...fields, tags: ['后来添加'] }, 2), false)
  assert.equal(matchesWrite({ ...row, tags: ['复习'] }, { ...fields, tags: ['复习'] }, 2), true)
  assert.equal(matchesWrite(null, fields, 2), false)
})

test('untitled questions show the first line or the image fallback', () => {
  assert.equal(questionTitle(' 代数 ', '题干'), '代数')
  assert.equal(questionTitle('', ' 第一行\n第二行 '), '第一行')
  assert.equal(questionTitle('', ''), '图片错题')
})

test('tag input trims labels and deduplicates across Chinese and ASCII separators', () => {
  assert.deepEqual(parseTags(' 易错，期末,易错、二次 函数，，'), ['易错', '期末', '二次 函数'])
})
