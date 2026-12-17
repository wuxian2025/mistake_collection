import assert from 'node:assert/strict'
import { test } from 'node:test'
import { uuid } from '../src/lib/uuid.ts'

test('uuid creates RFC 4122 version 4 identifiers', () => {
  const value = uuid()
  assert.match(value, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})
