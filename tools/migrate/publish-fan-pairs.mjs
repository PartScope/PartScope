// Stage or install the subset of a verified table belonging to each fan.
// node tools/migrate/publish-fan-pairs.mjs --root path/to/survey [--local] [--write] [fan ids...]
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { inspect, ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { fanPairPose } from '../../packages/fit/src/fan-neighbors.js'

const { values, positionals } = parseArgs({
  options: { root: { type: 'string' }, write: { type: 'boolean' }, local: { type: 'boolean' } },
  allowPositionals: true,
})
assert.ok(values.root, 'Pass --root with the checked survey')
const hash = (x) => createHash('sha256').update(x).digest('hex')
const json = async (file) => JSON.parse(await readFile(file, 'utf8'))
const summary = await json(join(values.root, 'compiled.json')),
  validated = await json(join(values.root, 'validated.json'))
const db = new ModelStore()
const verified = new Map()
async function installation(id) {
  if (!verified.has(id)) {
    const m = db.files(id)
    assert.equal(m.category, 'fan')
    const dir = db.location(m),
      e = m.entries
    const [{ product }, rig] = await Promise.all([inspect(dir), json(join(dir, e.assembly))])
    verified.set(id, { m, e, dir, rig, geometrySha256: product._bundle.geometrySha256 })
  }
  return verified.get(id)
}
function compact(t, id) {
  const data = { version: 1, unit: 'mm', models: {}, pairs: {}, evidence: [null] }
  const pointers = new Map([[0, 0]])
  const ref = (i) => {
    assert.ok(Number.isInteger(i) && i >= 0 && i < t.evidence.length)
    if (!pointers.has(i)) {
      const sample = t.evidence[i]
      assert.ok(Array.isArray(sample) && sample.length)
      for (const [a, b, kind, d] of sample) {
        assert.ok(typeof a === 'string' && a && typeof b === 'string' && b)
        assert.ok(['rigid', 'key', 'wire', 'pad'].includes(kind) && Number.isFinite(d) && d > 0)
      }
      pointers.set(i, data.evidence.push(sample) - 1)
    }
    return pointers.get(i)
  }
  for (const [key, entries] of Object.entries(t.pairs)) {
    const peers = key.split('|')
    if (!peers.includes(id)) continue
    assert.ok(Array.isArray(entries) && entries.length <= 4 && entries[0] !== null)
    for (const peer of peers) data.models[peer] = t.models[peer]
    data.pairs[key] = entries.map((q) => {
      if (q === 0 || q === null) return q
      let bits = 0n
      const out = q.map(([mask, n]) => {
        assert.match(mask, /^[0-9a-f]{16}$/)
        const val = BigInt('0x' + mask)
        assert.ok(val && !(bits & val))
        bits |= val
        return [mask, ref(n)]
      })
      assert.equal(bits, (1n << 64n) - 1n)
      return out
    })
  }
  assert.ok(Object.hasOwn(data.pairs, id + '|' + id))
  return data
}
const actions = new Map()
async function prepare(scope) {
  const file = await readFile(join(values.root, scope + '.json'), 'utf8')
  const t = JSON.parse(file)
  assert.equal(t.version, 1)
  assert.equal(t.unit, 'mm')
  assert.equal(summary[scope].sha256, hash(file))
  assert.equal(summary[scope].pairs, Object.keys(t.pairs).length)
  const ids = Object.keys(t.models)
  const source = JSON.stringify(t)
  for (const id of ids) {
    const { m, rig, geometrySha256 } = await installation(id)
    if (scope === 'public') assert.equal(m.scope, 'public')
    assert.deepEqual(
      t.models[id],
      { geometrySha256, pose: fanPairPose(rig.info) },
      id + ' needs remeasurement',
    )
  }
  for (const [key] of Object.entries(t.pairs)) {
    const [a, b, ...rest] = key.split('|')
    assert.ok(!rest.length && a <= b && ids.includes(a) && ids.includes(b))
    const privatePair = [a, b].some((k) => verified.get(k).m.scope === 'local')
    assert.equal(privatePair, scope === 'local')
  }
  if (scope === 'public')
    for (const record of db.inventory().items.filter((v) => v.scope === 'local'))
      assert.ok(!source.includes('"' + record.id + '"'))
  for (const id of ids) {
    const { m, e, dir, rig, geometrySha256 } = verified.get(id)
    if (scope !== m.scope || (positionals.length && !positionals.includes(id))) continue
    const data = compact(t, id)
    if (JSON.stringify(rig.info.fanPairs) === JSON.stringify(data)) {
      actions.set(id, null)
      continue
    }
    rig.info.fanPairs = data
    const meta = await json(join(dir, e.sources))
    ;(meta.inspections ??= []).push({
      base: m.version,
      from: geometrySha256,
      to: geometrySha256,
      fanPairs: hash(JSON.stringify(data)),
      pairs: Object.keys(data.pairs).length,
      note: '安装面同侧、孔组中心相距一个标称直径时，按双方真实网格和四档转角复核风框、可拆锁键、软垫及出线。仅代表静态几何。',
    })
    actions.set(id, async () => {
      if (values.write)
        await revise(
          db,
          id,
          async (draft) => {
            await draft.json(e.sources, meta)
            await draft.json(e.assembly, rig)
          },
          m.version,
        )
      console.log(
        id,
        db.files(id).version,
        scope,
        Object.keys(data.pairs).length,
        values.write ? 'installed' : 'dry run',
      )
    })
  }
}
try {
  assert.equal(validated.report.failed, 0)
  assert.deepEqual(validated.fail, [])
  assert.equal(validated.report.world, validated.report.states)
  assert.equal(validated.report.states, summary.public.states + summary.local.states)
  await prepare('public')
  if (values.local) await prepare('local')
  for (const id of positionals) assert.ok(actions.has(id), 'missing ID or --local: ' + id)
  for (const action of actions.values()) await action?.()
} finally {
  db.close()
}
