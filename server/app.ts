import { readFile } from 'node:fs/promises'
import type { Pool } from 'mysql2/promise'
import { aiActions } from './ai.ts'
import { AiError } from './aiTransport.ts'
import { currentUser, loginHandler, passwordChangeHandler, requestToken } from './auth.ts'
import { changeCategory, listCategories } from './categories.ts'
import { ApiError, execute, mysqlCode } from './db.ts'
import { id, json, revision } from './input.ts'
import { deleteQuestion, getImage, getPrompt, getQuestion, listQuestions, listQuestionTags, rateQuestion, saveQuestion } from './questions.ts'

const types: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml' }
const csp = "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"

async function staticFile(path: string, method: string) {
  const entry = path === '/' || path === '/index.html'
  const asset = /^\/assets\/[\w.-]+\.(js|css|svg)$/.exec(path)
  if ((method !== 'GET' && method !== 'HEAD') || (!entry && !asset)) return new Response('Not found', { status: 404 })
  try {
    const bytes = await readFile(new URL(`../dist${entry ? '/index.html' : path}`, import.meta.url))
    return new Response(method === 'HEAD' ? null : new Uint8Array(bytes), { headers: {
      'Content-Type': types[entry ? 'html' : asset![1]], 'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff', 'Cache-Control': entry ? 'no-cache' : 'public, max-age=31536000, immutable',
    } })
  } catch (error) {
    if (mysqlCode(error) !== 'ENOENT') throw error
    return new Response(entry ? 'Web build not found. Run npm run build.' : 'Not found', { status: entry ? 503 : 404 })
  }
}

export function createApp(db: Pool, env: NodeJS.ProcessEnv, run?: Parameters<typeof aiActions>[2]) {
  const login = loginHandler(db)
  const changePassword = passwordChangeHandler(db)
  const ai = aiActions(db, env, run)
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    const path = url.pathname
    const method = request.method
    if (!path.startsWith('/api/')) return staticFile(path, method)
    const origin = request.headers.get('origin')
    const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' })
    const reply = (value: unknown, status = 200) => Response.json(value, { status, headers })
    if (origin) {
      if (origin !== url.origin && origin !== 'https://localhost') return reply({ code: 'origin', message: '该应用来源未获准访问。' }, 403)
      headers.set('Access-Control-Allow-Origin', origin)
    }
    headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'authorization, content-type')
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers })
    try {
      if (path === '/api/auth/login' && method === 'POST') {
        const { email, password } = await json(request)
        return reply(await login(email, password))
      }
      const token = requestToken(request)
      const user = await currentUser(db, token)
      if (path === '/api/auth/password' && method === 'POST') return reply(await changePassword(user, token, await json(request)))
      const owner = user.id
      if (path === '/api/auth/session' && method === 'GET') return reply(user)
      if (path === '/api/auth/session' && method === 'DELETE') {
        await execute(db, 'DELETE FROM sessions WHERE token_hash = ? AND owner_id = ?', token, owner)
        return reply({ ok: true })
      }
      if (path === '/api/categories' && method === 'GET') return reply(await listCategories(db, owner))
      if (path === '/api/categories' && method === 'POST') return reply(await changeCategory(db, owner, await json(request)))
      if (path === '/api/tags' && method === 'GET') return reply(await listQuestionTags(db, owner))
      if (path === '/api/questions' && method === 'GET') return reply(await listQuestions(db, owner, url.searchParams))
      const detail = /^\/api\/questions\/([^/]+)(?:\/(prompt|rate))?$/.exec(path)
      if (detail) {
        const key = id(detail[1])
        if (detail[2] === 'prompt' && method === 'GET') return reply(await getPrompt(db, owner, key))
        if (detail[2] === 'rate' && method === 'POST') return reply(await rateQuestion(db, owner, key, await json(request)))
        if (!detail[2]) {
          if (method === 'GET') return reply(await getQuestion(db, owner, key))
          if (method === 'POST') return reply(await saveQuestion(db, owner, key, request))
          if (method === 'DELETE') return reply(await deleteQuestion(db, owner, key, revision(Number(url.searchParams.get('revision')))))
        }
      }
      if (path.startsWith('/api/images/') && method === 'GET') {
        const bytes = await getImage(db, owner, path.slice('/api/images/'.length))
        if (!bytes) return reply({ code: 'missing', message: '图片不可查看或已删除。' }, 404)
        headers.set('Content-Type', 'image/jpeg')
        return new Response(new Uint8Array(bytes), { headers })
      }
      if (path === '/api/ai' && method === 'POST') return reply(await ai.act(owner, await json(request)))
      if (path === '/api/ai/solve-draft' && method === 'POST') return reply(await ai.generateUnsaved(owner, request))
      return reply({ code: 'missing', message: '接口不存在。' }, 404)
    } catch (error) {
      if (error instanceof ApiError || error instanceof AiError) return reply({ code: error.code, message: error.message }, error.status)
      // MySQL's error messages can contain SQL parameters. Log only the error code.
      console.error('API operation failed:', method, mysqlCode(error) ?? (error as Error)?.name ?? 'unknown')
      return reply({ code: 'server', message: '服务暂时无法处理请求，请稍后重试。' }, 503)
    }
  }
}
