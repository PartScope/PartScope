import test from 'node:test'
import assert from 'node:assert/strict'

const { subpixelSamples } = await import('../packages/renderer/src/studio/' + 'antialias.js')

test('still samples span both pixel axes and every resolved pair stays centered', () => {
  for (const count of [4, 8, 10, 12, 16]) {
    const points: number[][] = subpixelSamples(count)
    assert.equal(points.length, count)
    for (const axis of [0, 1]) {
      const coords = points.map((p) => p[axis]!)
      assert.equal(new Set(coords).size, count)
      assert.ok(coords.every((t) => Math.abs(t) < 1))
      for (let i = 0; i < count; i += 2) assert.equal(coords[i]! + coords[i + 1]!, 0)
    }
    assert.ok(new Set(points.map(([x, y]) => x! - y!)).size >= count / 2)
  }
  assert.deepEqual(subpixelSamples(1), [[0, 0]])
})
