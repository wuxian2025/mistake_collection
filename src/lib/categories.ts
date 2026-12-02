import { client } from './supabase.ts'

export type Category = { id: string; parent_id: string | null; name: string }

export async function listCategories() {
  const categories: Category[] = []
  const batch = 500
  for (let offset = 0; ; offset += batch) {
    const { data, error } = await client().from('categories').select('id, parent_id, name')
      .order('name').order('id').range(offset, offset + batch - 1)
    if (error) throw error
    categories.push(...data)
    if (data.length < batch) return categories
  }
}

export async function changeCategory(target: string | null, parent: string | null, label: string, remove = false) {
  const { error } = await client().rpc('change_category', { target, parent, label, remove })
  if (error) throw error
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
