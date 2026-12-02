import { postJson } from './api.ts'
import { authJson } from './auth.ts'

export type Category = { id: string; parent_id: string | null; name: string }

export const listCategories = () => authJson<Category[]>('/categories')

export async function changeCategory(target: string | null, parent: string | null, label: string, remove = false) {
  await authJson('/categories', postJson({ target, parent, label, remove }))
}

export function categoryTrail(categories: Category[], id: string | null) {
  const trail: Category[] = []
  while (id && trail.length < 3) {
    const item = categories.find((category) => category.id === id)
    if (!item) return []
    trail.unshift(item)
    id = item.parent_id
  }
  return trail
}
