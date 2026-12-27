// Archive migration only. Live assembly consumes each board's own package.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import assert from 'node:assert/strict'
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
const surveys = JSON.parse(await readFile(new URL('./slot-surveys.json', import.meta.url), 'utf8'))
const list = process.argv.slice(2).filter((k) => !k.startsWith('--'))
const db = new ModelStore()
try {
  for (const id of list.length ? list : Object.keys(surveys)) {
    const m = db.files(id),
      spec = surveys[id]
    assert(spec && m.category === 'board')
    const path = (key) => join(db.location(m), m.entries[key])
    const hash = createHash('sha256')
      .update(await readFile(path('geometry')))
      .digest('hex')
    assert.equal(hash, spec.geometry, id + ' 需要重测插槽')
    const read = async (key) => JSON.parse(await readFile(path(key), 'utf8'))
    const rig = await read('assembly'),
      { data, profile } = await read(m.entries.viewer ? 'viewer' : 'catalog')
    const info = structuredClone(rig.info)
    const frame = ((info.rules ??= {}).frame ??= {})
    const seats = (frame.seats ??= {})
    const rows = spec.slots
    assert.equal(rows.filter((r) => r.primary).length, 1)
    assert.equal(rows.find((r) => r.primary).id, profile.targets.peg)
    assert.equal(new Set(rows.map((r) => r.position)).size, rows.length)
    info.expansionSlots = rows.map(({ seat, detail, ...slot }) => {
      const { at, axis } = seat
      assert(
        data.components.some((p) => p.id === slot.id),
        slot.id,
      )
      assert.equal(at.length, 3)
      assert(at.every(Number.isFinite) && at[2] > 0 && at[2] < 12)
      assert.deepEqual(axis, [1, 0, 0])
      assert(Math.abs(at[1] - 162.26 - (slot.position - 1) * 20.32) < 3, id + ' / ' + slot.id)
      assert(slot.lanes <= slot.mechanical && slot.lanes >= 1)
      seats[slot.id] = { at, axis }
      return { ...slot, url: spec.url, detail }
    })
    // PCI slots only. Socket, DIMM and other fixtures keep their native coordinates.
    if (frame.turns) frame.pciSpace = 'installed'
    if (isDeepStrictEqual(info, rig.info)) {
      console.log(id, '已登记')
      continue
    }
    if (process.argv.includes('--apply')) {
      await revise(
        db,
        id,
        async (draft) => {
          await draft.json(m.entries.assembly, { ...rig, info })
        },
        m.version,
      )
    }
    console.log(id, db.files(id).version, info.expansionSlots.map((s) => s.id + '@' + s.position).join(' '))
  }
} finally {
  db.close()
}
