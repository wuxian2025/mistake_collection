import { createServer } from 'node:http'
import { Readable } from 'node:stream'

export function serve(handle: (request: Request) => Promise<Response>, publicOrigin?: string) {
  const fixedOrigin = publicOrigin ? new URL(publicOrigin).origin : undefined
  return createServer({ requestTimeout: 60_000, headersTimeout: 15_000 }, async (input, output) => {
    try {
      const method = input.method ?? 'GET'
      const target = input.url?.startsWith('/') ? input.url : '/'
      const request = new Request(`${fixedOrigin ?? `http://${input.headers.host ?? 'localhost'}`}${target}`, {
        method, headers: input.headers as Record<string, string>,
        ...(method === 'POST' ? { body: Readable.toWeb(input) as unknown as ReadableStream<Uint8Array>, duplex: 'half' as const } : {}),
      })
      const response = await handle(request)
      if (input.aborted || output.destroyed) return
      output.writeHead(response.status, Object.fromEntries(response.headers))
      output.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined)
    } catch {
      if (!output.headersSent && !output.destroyed) output.writeHead(500).end()
      else output.destroy()
    } finally {
      input.resume()
    }
  })
}
