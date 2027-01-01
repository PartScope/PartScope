import test from 'node:test'
import assert from 'node:assert/strict'
import { watchDeskVersion } from '../engine/skill-slots.ts'
test('Live polling keeps the last good desk during an interrupted save and resumes after the next read', () => {
  let source = '["first"]'
  const log: unknown[][] = []
  const current = watchDeskVersion(
    () => JSON.parse(source)[0],
    (...entry) => log.push(entry),
  )
  assert.equal(current(), 'first')
  source = '["mid'
  assert.equal(current(), 'first')
  assert.equal(current(), 'first')
  assert.equal(log.length, 1)
  source = '["second"]'
  assert.equal(current(), 'second')
  source = '['
  assert.equal(current(), 'second')
  assert.equal(log.length, 2)
})
