import assert from 'node:assert/strict'

// Keep failed lookups visible at the point where the fixture needs the result.
export function required<T>(value: T, message = 'Expected a fixture value'): NonNullable<T> {
  assert.ok(value != null, message)
  return value
}
