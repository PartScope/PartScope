import assert from 'node:assert/strict'

// A missing fixture or result should fail at the lookup, before dependent assertions run.
export function required<T>(value: T | null | undefined, message?: string): T {
  assert.ok(value != null, message)
  return value
}

// Only for rejection tests. Insert malformed fields after constructing the valid
// input so production types continue to describe the supported data contract.
export function corruptFixture<T extends object>(valid: T, invalid: { [K in keyof T]?: unknown }): T {
  const copy = { ...valid }
  const fields = Object.entries(invalid)
  assert.ok(fields.length, 'Expected at least one malformed field')
  for (const [key, value] of fields) {
    Object.defineProperty(copy, key, { value, enumerable: true, writable: true, configurable: true })
    assert.equal(Reflect.get(copy, key), value)
  }
  return copy
}
