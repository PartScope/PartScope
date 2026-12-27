// Migrate the released drawing only. Coordinates in product.json originate at
// the presentation centre, while the lead uses the CPU contact surface.
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { parseArgs, isDeepStrictEqual } from 'node:util'

const id = 'nh-c14s',
  db = new ModelStore()
const { values } = parseArgs({ options: { write: { type: 'boolean' } } })
const load = async (path) => JSON.parse(await readFile(path, 'utf8'))
try {
  const m = db.files(id),
    e = m.entries,
    folder = db.location(m)
  const read = (key) => load(join(folder, e[key]))
  const [v, a, meta, source] = await Promise.all([
    read('viewer'),
    read('assembly'),
    read('sources'),
    load(new URL('../../apps/workshop/products/23-noctua-nh-c14s/rig.json', import.meta.url)),
  ])
  const hash = createHash('sha256')
    .update(await readFile(join(folder, e.geometry)))
    .digest('hex')
  assert.equal(hash, 'dc6e2b4d40113c1fffb47f9a7de5c4217bf0149d987c4cab73b4b0b20f186d90')
  const { fanLeads, stockFan, rotors } = source.info
  assert.equal(rotors.length, 1)
  assert.deepEqual(rotors[0].ids, v.data.spin)
  assert.deepEqual(
    rotors[0].center,
    a.info.contact.map((n, i) => +(n + a.info.fanCenter[i]).toFixed(5)),
  )
  assert.ok(v.data.spin.every((id) => a.info.fanParts.includes(id) && v.data.shafts[id]))
  assert.ok(a.info.fitHidden.includes('fan-braid') && a.info.fitHidden.includes('fan-plug'))
  assert.equal(fanLeads[0].registeredFanSite, 'lower')
  const edit = { fanLeads, stockFan, rotors }
  const same =
    Object.entries(edit).every(([k, data]) => isDeepStrictEqual(a.info[k], data)) &&
    isDeepStrictEqual(v.data.rotors, rotors)
  if (!same) {
    assert.equal(m.version, '1.0.3')
    const note =
      'NF-A14 PWM 四个运动件归为一个转子，登记下置扇 124.5 mm 孔距和原装 200 mm PWM 线。拆换风扇同时切换引线。'
    const links = [source.info.spec, fanLeads[0].source]
    meta.links = [...new Set([...(meta.links || []), ...links])]
    ;(meta.inspections ??= []).push({ base: m.version, from: hash, to: hash, links, note })
    Object.assign(a.info, edit)
    v.data.rotors = rotors
    if (values.write)
      await revise(
        db,
        id,
        async (draft) => {
          await draft.json(e.assembly, a)
          await draft.json(e.viewer, v)
          await draft.json(e.sources, meta)
        },
        m.version,
      )
  }
  console.log(id, db.files(id).version, same ? 'registered' : values.write ? 'updated' : 'dry run')
} finally {
  db.close()
}
