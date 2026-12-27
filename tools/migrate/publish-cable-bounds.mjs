// Attach the measured cable envelopes to the exact geometry they were sampled on.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'

const { values } = parseArgs({ options: { survey: { type: 'string' }, write: { type: 'boolean' } } })
assert.ok(values.survey, 'Pass --survey path/to/gpu-hulls.json')
const hash = (x) => createHash('sha256').update(x).digest('hex')
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
const xyz = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const installations = [],
  db = new ModelStore()
try {
  for (const [id, b] of Object.entries(await json(values.survey))) {
    const m = db.files(id),
      e = m.entries,
      dir = db.location(m)
    assert.equal(m.category, 'gpu')
    const sha = hash(await readFile(join(dir, e.geometry)))
    assert.equal(sha, b.geometry, id + ': geometry changed')
    const assembly = await json(join(dir, e.assembly)),
      meta = await json(join(dir, e.sources))
    assert.equal(b.frame.base, 'edge.tip')
    assert.equal(b.frame.unit, 'mm')
    assert.deepEqual(b.frame.axes, ['tail', 'awayFromBoard', 'fanSide'])
    assert.ok(xyz(b.frame.tip))
    assert.deepEqual(b.frame.tip, assembly.info.edge.tip)
    assert.ok(b.boxes.length > 0 && b.boxes.length <= 128)
    for (const box of b.boxes) {
      assert.ok(
        box.owner && box.id && xyz(box.min) && xyz(box.max) && box.max.every((x, i) => x > box.min[i]),
      )
    }
    const data = { version: 1, geometry: sha, frame: b.frame, boxes: b.boxes }
    if (JSON.stringify(data) === JSON.stringify(assembly.info.cableBounds)) continue
    assembly.info.cableBounds = data
    ;(meta.inspections ??= []).push({
      base: m.version,
      from: sha,
      to: sha,
      cableBounds: hash(JSON.stringify(data)),
      zones: b.boxes.length,
      note: '显卡按本包几何相对金手指端面分区测量，随实际安装姿态变换，用于管线避让。分区为保守近似，不代替接头和端口实体验证。',
    })
    installations.push(async () => {
      if (values.write)
        await revise(
          db,
          id,
          async (draft) => {
            await draft.json(e.sources, meta)
            await draft.json(e.assembly, assembly)
          },
          m.version,
        )
      console.log(id, db.files(id).version, data.boxes.length, values.write ? 'installed' : 'dry run')
    })
  }
  for (const apply of installations) await apply()
} finally {
  db.close()
}
