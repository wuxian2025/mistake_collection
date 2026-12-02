import { createApp } from './app.ts'
import { first, loadLocalEnv, openDb } from './db.ts'
import { serve } from './http.ts'

loadLocalEnv()
const db = openDb()
try {
  await first(db, 'SELECT id FROM users LIMIT 1')
} catch (error) {
  console.error('MySQL 未就绪，请检查连接并先执行 npm run db:init。', (error as { code?: string }).code ?? '')
  await db.end()
  process.exit(1)
}
const port = Number(process.env.PORT ?? '5175')
const host = process.env.HOST ?? '127.0.0.1'
serve(createApp(db, process.env), process.env.PUBLIC_ORIGIN).listen(port, host, () => console.log(`错题本服务监听 ${host}:${port}`))
