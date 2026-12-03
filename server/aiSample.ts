import { readFileSync } from 'node:fs'

export const visionSample = {
  type: 'image',
  mimeType: 'image/jpeg',
  data: readFileSync(new URL('./fixtures/vision-sample.jpg', import.meta.url)).toString('base64'),
} as const
