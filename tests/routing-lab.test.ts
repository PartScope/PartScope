// SPDX-License-Identifier: AGPL-3.0-only
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
const load = (name: string) => import(name)
const { audit } = await load('../packages/fit/src/loom/relax.js')

const root = new URL('../apps/web/src/features/cable-lab/', import.meta.url)
const frames = JSON.parse(readFileSync(new URL('frames.json', root), 'utf8'))
test('Cable lab publishes only the five checked, data-only scenes with their depth images', () => {
  assert.deepEqual(frames.map((f: { id: string }) => f.id).sort(), ['a6', 'mf', 'mx', 'nx', 'u36'])
  for (const frame of frames) {
    const name = frame.id
    const bytes = readFileSync(new URL('media/' + name + '.gz', root))
    assert.equal(bytes.length, frame.bytes)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), frame.hash)
    const text = gunzipSync(bytes, { maxOutputLength: 16 * 1024 * 1024 }).toString('utf8')
    assert.equal(text.length, frame.length)
    assert.equal(/(?:file:\/\/|\b[a-z]:[\\/]|localhost|127\.0\.0\.1|password|privateKey)/i.test(text), false)
    const { base } = JSON.parse(text)
    assert.equal(base.name, name)
    assert.equal(base.sol.length, frame.links)
    for (const row of base.sol) {
      assert.ok(row.report.ok && row.tracks.length)
      for (const track of row.tracks) assert.ok(track.p.length >= 2)
    }
    for (const side of ['f', 'r'])
      for (const suffix of ['.webp', '-z.png', ...(frame.compare ? ['-old.webp'] : [])]) {
        assert.ok(readFileSync(new URL('media/' + name + '-' + side + suffix, root)).length > 0)
      }
    const check = audit(base, undefined)
    assert.equal(check.intr + check.inter + check.hard, 0, name)
    assert.ok(check.bends && check.safe, name)
  }
})
