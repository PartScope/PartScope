import assert from 'node:assert/strict'

// Missing rows, failed lookups and out-of-bounds samples are fixture errors.
// A measured zero (or a false flag) is a valid result.
export function required<T>(value: T, message = 'Expected a fixture value'): NonNullable<T> {
  assert.ok(value != null, message)
  return value
}
