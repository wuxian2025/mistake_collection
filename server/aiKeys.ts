import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export function keyContext(owner: string, id: string, baseUrl: string) {
  return Buffer.from(JSON.stringify([owner, id, baseUrl]))
}

export function encryptKey(key: string, secret: Buffer, context: Buffer) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secret, nonce).setAAD(context)
  const encrypted = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url')
}

export function decryptKey(envelope: string, secret: Buffer, context: Buffer) {
  const bytes = Buffer.from(envelope, 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12))
    .setAAD(context).setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
}
