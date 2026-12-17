import { postJson } from './api.ts'
import { categoryTrail } from './categoryModel.ts'
import type { Category } from './categoryModel.ts'
export { categoryTrail } from './categoryModel.ts'
export type { Category } from './categoryModel.ts'
import { authJson } from './auth.ts'


export const listCategories = () => authJson<Category[]>('/categories')

export async function changeCategory(target: string | null, parent: string | null, label: string, remove = false) {
  await authJson('/categories', postJson({ target, parent, label, remove }))
}
