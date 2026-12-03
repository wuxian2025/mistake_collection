import { ApiError } from './db.ts'

export const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
export const maxJpegBytes = 5 * 1024 * 1024

export function invalid(message = '请求格式有误。'): never {
  throw new ApiError(400, 'input', message)
}

export function id(value: unknown) {
  if (typeof value !== 'string' || !uuidPattern.test(value)) invalid('记录编号无效。')
  return value
}

export function optionalId(value: unknown) {
  return value === null ? null : id(value)
}

export function revision(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 4_294_967_295) invalid('错题版本无效。')
  return value
}

export function object(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value as Record<string, unknown>
}

export async function readBody(request: Request, limit: number) {
  const tooLarge = new ApiError(413, 'size', '请求内容过长。')
  if (Number(request.headers.get('content-length')) > limit) throw tooLarge
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = request.body?.getReader()
  if (!reader) return Buffer.alloc(0)
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return Buffer.concat(chunks)
      total += value.byteLength
      if (total > limit) throw tooLarge
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
}

export async function json(request: Request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) invalid('请提交 JSON 请求。')
  const bytes = await readBody(request, 16_384)
  try { return object(JSON.parse(bytes.toString('utf8'))) } catch { invalid() }
}

export async function multipart(request: Request, limit: number) {
  if (!/^multipart\/form-data;/i.test(request.headers.get('content-type') ?? '')) invalid('请提交表单。')
  const bytes = await readBody(request, limit)
  return new Response(new Uint8Array(bytes), { headers: request.headers }).formData().catch(() => invalid('表单格式有误。'))
}

export async function jpegBytes(image: FormDataEntryValue) {
  if (typeof image === 'string' || image.size > maxJpegBytes || image.size < 4 || image.type !== 'image/jpeg') invalid('图片必须是 5 MB 以内的 JPEG。')
  const bytes = Buffer.from(await image.arrayBuffer())
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) invalid('无法读取 JPEG 图片。')
  return bytes
}
