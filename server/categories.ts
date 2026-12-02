import { randomUUID } from 'node:crypto'
import type { Pool } from 'mysql2/promise'
import { ApiError, execute, mysqlCode, rows, withOwner } from './db.ts'
import type { Db } from './db.ts'
import { invalid, optionalId } from './input.ts'

type Category = { id: string; parent_id: string | null; name: string }

export function listCategories(db: Db, owner: string) {
  return rows<Category>(db, 'SELECT id, parent_id, name FROM categories WHERE owner_id = ? ORDER BY name, id', owner)
}

export async function changeCategory(db: Pool, owner: string, input: Record<string, unknown>) {
  const target = optionalId(input.target)
  const parent = optionalId(input.parent)
  if (typeof input.remove !== 'boolean') invalid()
  const label = typeof input.label === 'string' ? input.label.trim() : ''
  if (!input.remove && (!label || [...label].length > 60)) invalid('分类名称须为 1 到 60 个字符。')
  if (input.remove && !target) invalid()
  try {
    await withOwner(db, owner, async (conn) => {
      const categories = new Map((await listCategories(conn, owner)).map((item) => [item.id, item.parent_id]))
      if (target && !categories.has(target)) throw new ApiError(404, 'missing', '分类已删除或不存在，请刷新后重试。')
      if (input.remove) {
        await execute(conn, 'DELETE FROM categories WHERE owner_id = ? AND id = ?', owner, target)
        return
      }
      if (parent && !categories.has(parent)) throw new ApiError(409, 'category', '上级分类不存在，请重新选择。')
      const key = target ?? randomUUID()
      categories.set(key, parent)
      for (const start of categories.keys()) {
        const trail = new Set<string>()
        let current: string | null = start
        while (current) {
          if (trail.has(current)) invalid('不能移动到自身或子分类下。')
          trail.add(current)
          current = categories.get(current) ?? null
        }
        if (trail.size > 3) invalid('移动或新增后最多只能有三级分类。')
      }
      if (target) await execute(conn, 'UPDATE categories SET parent_id = ?, name = ? WHERE owner_id = ? AND id = ?', parent, label, owner, target)
      else await execute(conn, 'INSERT INTO categories (owner_id, id, parent_id, name) VALUES (?, ?, ?, ?)', owner, key, parent, label)
    })
  } catch (error) {
    if (mysqlCode(error) === 'ER_DUP_ENTRY') throw new ApiError(409, 'category', '同级分类中已有这个名称。')
    if (mysqlCode(error) === 'ER_ROW_IS_REFERENCED_2') throw new ApiError(409, 'category', '请先移走分类里的题目和子分类，再删除。')
    throw error
  }
  return { ok: true }
}
