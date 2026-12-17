export type Category = { id: string; parent_id: string | null; name: string }

export function categoryTrail(categories: Category[], id: string | null) {
  const trail: Category[] = []
  while (id && trail.length < 4) {
    const item = categories.find((category) => category.id === id)
    if (!item) return []
    trail.unshift(item)
    id = item.parent_id
  }
  return trail
}
