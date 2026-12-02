import { text } from 'node:stream/consumers'
import { createUser } from './auth.ts'
import { initDb, loadLocalEnv, mysqlCode, openDb } from './db.ts'

loadLocalEnv()
const db = openDb()
try {
  const [action, email] = process.argv.slice(2)
  if (action === 'init') {
    await initDb(db)
    console.log('MySQL 表已就绪。')
  } else if (action === 'user' && email && !process.stdin.isTTY) {
    const password = (await text(process.stdin)).replace(/\r?\n$/, '')
    await createUser(db, email, password)
    console.log('账号已创建。')
  } else throw new Error('用法：npm run db:init 或从标准输入提供密码后执行 npm run user:add -- 邮箱。')
} catch (error) {
  console.error(mysqlCode(error) === 'ER_DUP_ENTRY' ? '邮箱已存在。' : (error as Error).message)
  process.exitCode = 1
} finally {
  await db.end()
}
