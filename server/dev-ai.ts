import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { loadEnvFile } from 'node:process'
import { createAiHandler } from './ai.ts'

for (const file of ['.env.local', '.env']) {
  try { loadEnvFile(file) } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}
process.env.AI_ALLOWED_ORIGINS ??= 'http://127.0.0.1:5173,http://localhost:5173'
const handle = createAiHandler(process.env)
createServer(async (request, response) => {
  if (request.url !== '/api/ai') { response.writeHead(404).end(); return }
  try {
    const result = await handle(new Request('http://127.0.0.1:5174/api/ai', {
      method: request.method, headers: request.headers as Record<string, string>,
      ...(request.method === 'POST' ? { body: Readable.toWeb(request) as unknown as ReadableStream<Uint8Array>, duplex: 'half' as const } : {}),
    }))
    response.writeHead(result.status, Object.fromEntries(result.headers)).end(await result.text())
  } catch {
    response.writeHead(500).end()
  }
}).listen(5174, '127.0.0.1', () => console.log('AI API listening at http://127.0.0.1:5174'))
