import assert from 'node:assert/strict'
import { test } from 'node:test'
import { categoryTrail } from '../src/lib/categoryModel.ts'

const categories = [
  { id: '1', parent_id: null, name: '数学' },
  { id: '2', parent_id: '1', name: '代数' },
  { id: '3', parent_id: '2', name: '方程' },
  { id: '4', parent_id: '3', name: '一元一次方程' },
]

test('category trail preserves all four category levels', () => {
  assert.deepEqual(categoryTrail(categories, '4').map((item) => item.name), ['数学', '代数', '方程', '一元一次方程'])
})
