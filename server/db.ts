import { readFile } from 'node:fs/promises'
import { loadEnvFile } from 'node:process'
import { createPool } from 'mysql2/promise'
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise'

export function loadLocalEnv() {
  for (const file of ['.env.local', '.env']) {
    try { loadEnvFile(file) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}

export function openDb(url = process.env.DATABASE_URL) {
  if (!url?.startsWith('mysql://')) throw new Error('请配置 DATABASE_URL（mysql://…）。')
  return createPool({ uri: url, connectionLimit: 10, queueLimit: 50, timezone: 'Z', dateStrings: ['DATE'] })
}

export type Db = Pool | PoolConnection
export type Value = string | number | boolean | Buffer | null

export async function rows<T>(db: Db, sql: string, ...params: Value[]) {
  const [result] = await db.execute<RowDataPacket[]>(sql, params)
  return result as T[]
}

export async function first<T>(db: Db, sql: string, ...params: Value[]) {
  return (await rows<T>(db, sql, ...params))[0] ?? null
}

export async function execute(db: Db, sql: string, ...params: Value[]) {
  const [result] = await db.execute<ResultSetHeader>(sql, params)
  return result.affectedRows
}

export class ApiError extends Error {
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
  readonly status: number
  readonly code: string
}

export function mysqlCode(error: unknown) {
  return (error as { code?: string } | null)?.code
}

// Serialize short mutations per account; the lock is also shared across server processes.
export async function withOwner<T>(db: Pool, owner: string, run: (conn: PoolConnection) => Promise<T>) {
  const conn = await db.getConnection()
  try {
    await conn.beginTransaction()
    const exists = await first(conn, 'SELECT id FROM users WHERE id = ? FOR UPDATE', owner)
    if (!exists) throw new ApiError(401, 'session', '登录已失效，请重新登录。')
    const result = await run(conn)
    await conn.commit()
    return result
  } catch (error) {
    await conn.rollback()
    throw error
  } finally {
    conn.release()
  }
}

export async function initDb(db: Pool) {
  const sql = await readFile(new URL('../mysql/001_initial.sql', import.meta.url), 'utf8')
  for (const stmt of sql.split(';').map((part) => part.trim()).filter(Boolean)) await db.query(stmt)
}
