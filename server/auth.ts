import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { Pool } from 'mysql2/promise'
import { ApiError, execute, first, withOwner } from './db.ts'
import type { Db } from './db.ts'
import { invalid } from './input.ts'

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

function checkedPassword(value: unknown) {
  if (typeof value !== 'string' || value.length < 7 || value.length > 256) invalid('密码长度须为 7 到 256 个字符。')
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) invalid('密码须至少包含一个英文字母和一个数字。')
  return value
}

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${(await derive(password, salt)).toString('hex')}`
}

async function verifyPassword(password: string, hash: string) {
  const [salt, stored] = hash.split(':')
  return timingSafeEqual(await derive(password, salt), Buffer.from(stored, 'hex'))
}

async function storedHash(db: Db, owner: string) {
  return (await first<{ password_hash: string }>(db, 'SELECT password_hash FROM users WHERE id = ?', owner))?.password_hash
}

async function startSession(db: Db, { id, email }: User) {
  const token = randomBytes(32).toString('base64url')
  await execute(db, 'INSERT INTO sessions (token_hash, owner_id, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 30 DAY)', hashToken(token), id)
  return { user: { id, email }, access_token: token }
}

export async function createUser(db: Pool, email: string, password: string) {
  email = normalizedEmail(email)
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('请输入有效邮箱。')
  const hash = await hashPassword(checkedPassword(password))
  const id = randomUUID()
  await execute(db, 'INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', id, email, hash)
  return { id, email }
}

function passwordAttempts(code: string, message: string) {
  // ponytail: single process throttle; use a shared rate limiter if the app grows to multiple replicas.
  const attempts = new Map<string, number>()
  let resetAt = 0
  let total = 0
  return (key: string) => {
    if (Date.now() >= resetAt) {
      attempts.clear()
      total = 0
      resetAt = Date.now() + 60_000
    }
    const count = attempts.get(key) ?? 0
    if (++total > 60 || count >= 10) throw new ApiError(429, code, message)
    attempts.set(key, count + 1)
    return () => attempts.delete(key)
  }
}

export function loginHandler(db: Pool) {
  const checkAttempt = passwordAttempts('login_limit', '登录尝试过多，请稍后重试。')
  return async (email: unknown, password: unknown) => {
    const wrong = new ApiError(401, 'credentials', '邮箱或密码不正确。')
    if (typeof email !== 'string' || email.length > 254 || typeof password !== 'string' || password.length > 256) throw wrong
    const address = normalizedEmail(email)
    const clearAttempt = checkAttempt(address)
    const user = await first<User & { password_hash: string }>(db, 'SELECT id, email, password_hash FROM users WHERE email = ?', address)
    if (!await verifyPassword(password, user?.password_hash ?? dummyHash) || !user) throw wrong
    await execute(db, 'DELETE FROM sessions WHERE expires_at <= UTC_TIMESTAMP()')
    const session = await withOwner(db, user.id, async (conn) => {
      // A login using the old password must not issue a session after a password change.
      if (await storedHash(conn, user.id) !== user.password_hash) throw wrong
      return startSession(conn, user)
    })
    clearAttempt()
    return session
  }
}

export function passwordChangeHandler(db: Pool) {
  const checkAttempt = passwordAttempts('password_limit', '修改密码尝试过多，请稍后重试。')
  return async (user: User, token: Buffer, input: Record<string, unknown>) => {
    const { currentPassword } = input
    if (typeof currentPassword !== 'string' || !currentPassword.length || currentPassword.length > 256) invalid('请输入当前密码。')
    const password = checkedPassword(input.newPassword)
    if (password === currentPassword) invalid('新密码不能与当前密码相同。')
    const clearAttempt = checkAttempt(user.id)
    const previous = await storedHash(db, user.id)
    if (!previous || !await verifyPassword(currentPassword, previous)) throw new ApiError(403, 'current_password', '当前密码不正确。')
    const next = await hashPassword(password)
    const session = await withOwner(db, user.id, async (conn) => {
      await currentUser(conn, token)
      if (!await execute(conn, 'UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?', next, user.id, previous)) {
        throw new ApiError(409, 'password_changed', '密码已变更，请重试。')
      }
      await execute(conn, 'DELETE FROM sessions WHERE owner_id = ?', user.id)
      return startSession(conn, user)
    })
    clearAttempt()
    return session
  }
}

export function requestToken(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]
  if (!token) throw new ApiError(401, 'session', '请先登录。')
  return hashToken(token)
}

export async function currentUser(db: Db, token: Buffer) {
  const user = await first<User>(db, `SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.owner_id
    WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP()`, token)
  if (!user) throw new ApiError(401, 'session', '登录已失效，请重新登录。')
  return user
}
