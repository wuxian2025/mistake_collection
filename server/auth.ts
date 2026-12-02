import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { Pool } from 'mysql2/promise'
import { ApiError, execute, first } from './db.ts'

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32_768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}
const hashToken = (token: string) => createHash('sha256').update(token).digest()
const dummyHash = '0'.repeat(32) + ':' + '0'.repeat(128)
export type User = { id: string; email: string }

function normalizedEmail(input: string) {
  return input.trim().toLowerCase()
}

export async function createUser(db: Pool, email: string, password: string) {
  email = normalizedEmail(email)
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('请输入有效邮箱。')
  if (password.length < 12 || password.length > 256) throw new Error('密码长度须为 12 到 256 个字符。')
  const salt = randomBytes(16).toString('hex')
  const key = await derive(password, salt)
  const id = randomUUID()
  await execute(db, 'INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', id, email, `${salt}:${key.toString('hex')}`)
  return { id, email }
}

export function loginHandler(db: Pool) {
  // ponytail: single process throttle; use a shared rate limiter if the app grows to multiple replicas.
  const attempts = new Map<string, number>()
  let resetAt = 0
  let total = 0
  return async (email: unknown, password: unknown) => {
    const invalid = new ApiError(401, 'credentials', '邮箱或密码不正确。')
    if (typeof email !== 'string' || email.length > 254 || typeof password !== 'string' || password.length > 256) throw invalid
    const address = normalizedEmail(email)
    if (Date.now() >= resetAt) {
      attempts.clear()
      total = 0
      resetAt = Date.now() + 60_000
    }
    const count = attempts.get(address) ?? 0
    if (++total > 60 || count >= 10) throw new ApiError(429, 'login_limit', '登录尝试过多，请稍后重试。')
    attempts.set(address, count + 1)
    const user = await first<User & { password_hash: string }>(db, 'SELECT id, email, password_hash FROM users WHERE email = ?', address)
    const [salt, stored] = (user?.password_hash ?? dummyHash).split(':')
    const candidate = await derive(password, salt)
    if (!timingSafeEqual(candidate, Buffer.from(stored, 'hex')) || !user) throw invalid
    attempts.delete(address)
    const token = randomBytes(32).toString('base64url')
    await execute(db, 'DELETE FROM sessions WHERE expires_at <= UTC_TIMESTAMP()')
    await execute(db, 'INSERT INTO sessions (token_hash, owner_id, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 30 DAY)', hashToken(token), user.id)
    return { user: { id: user.id, email: user.email }, access_token: token }
  }
}

export function requestToken(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]
  if (!token) throw new ApiError(401, 'session', '请先登录。')
  return hashToken(token)
}

export async function currentUser(db: Pool, token: Buffer) {
  const user = await first<User>(db, `SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.owner_id
    WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP()`, token)
  if (!user) throw new ApiError(401, 'session', '登录已失效，请重新登录。')
  return user
}
