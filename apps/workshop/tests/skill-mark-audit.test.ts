import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { auditMarks, contourStats } from '../tools/ps/mark-audit.ts'

function packageGlb(image: Buffer) {
  const data = Buffer.from(
    JSON.stringify({
      asset: { version: '2.0' },
      buffers: [{ byteLength: image.length }],
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, extras: { partscopeId: 'A' } }],
      meshes: [{ primitives: [{ material: 0 }] }],
      materials: [{ alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
      textures: [{ source: 0 }],
      images: [{ bufferView: 0, mimeType: 'image/png' }],
      bufferViews: [{ buffer: 0, byteLength: image.length }],
    }),
  )
  const len = Math.ceil(data.length / 4) * 4,
    bin = Math.ceil(image.length / 4) * 4
  const out = Buffer.alloc(len + 28 + bin, 32)
  ;[0x46546c67, 2, out.length, len, 0x4e4f534a].forEach((n, i) => out.writeUInt32LE(n, i * 4))
  data.copy(out, 20)
  out.writeUInt32LE(bin, 20 + len)
  out.writeUInt32LE(0x004e4942, 24 + len)
  image.copy(out, 28 + len)
  return out
}

test('observed contour counters and installed ink are checked for each owner', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'marks-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const mask = Buffer.alloc(16 * 16)
  for (let i = 0; i < 256; i++) {
    const x = i % 16,
      y = i >> 4
    if (x > 1 && x < 14 && y > 1 && y < 14 && (x === 2 || x === 13 || y === 2 || y === 13 || x === 8))
      mask[i] = 88
  }
  assert.equal(contourStats(mask, 16, 16).holes, 2)
  const art = () =>
    sharp({ create: { width: 16, height: 16, channels: 3, background: '#fff' } })
      .joinChannel(mask, { raw: { width: 16, height: 16, channels: 1 } })
      .png()
      .toBuffer()
  const ink = await art(),
    bytes = packageGlb(ink)
  writeFileSync(join(dir, 'test.png'), ink)
  const row = {
    id: 'sample',
    ink: 'test.png',
    raw: 'raw.png',
    proof: 'front.png',
    side: 'side.png',
    parts: ['A'],
    marks: [{ label: 'sample', method: 'vector', rect: [0, 0, 16, 16], minHoles: 2 }],
  }
  const run = async (q: typeof row | { id: string; note: string }) => {
    const errors: string[] = []
    writeFileSync(join(dir, 'packages.json'), JSON.stringify({ packages: [q] }))
    await auditMarks(dir, bytes, errors)
    return errors
  }
  assert.deepEqual(await run(row), [])
  assert.match((await run({ ...row, parts: ['A', 'B'] })).join(), /B 未绑定/)
  assert.match((await run({ id: 'plate', note: '厂标简写为 M。' })).join(), /简写/)
  mask[2 * 16 + 4] = 0
  writeFileSync(join(dir, 'test.png'), await art())
  const errors = (await run(row)).join()
  assert.match(errors, /1 个内孔/)
  assert.match(errors, /A 未绑定/)
})
