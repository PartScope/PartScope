// Refresh insertion evidence from immutable GLBs and the installed recipe
// renderer. Output is data only. Keep local-only card evidence off public
// boards, and attach it to the private card itself at publication time.
// node tools/migrate/resurvey-pcie.mjs --out <dir> [--boards <draft-root>]
//   [--aic <draft-root>] [--device <id>] [--board <id>]
import { ModelStore } from '@partscope/store'
import { nextPatch } from '@partscope/publisher'
import { createHash } from 'node:crypto'
import { componentIO } from '../../apps/workshop/tools/ps/precision.mjs'
import { parseArgs } from 'node:util'
import { join, resolve, dirname, relative, isAbsolute, sep } from 'node:path'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { geometry as build } from '../../packages/renderer/src/scene.js'
import * as recipes from '../../packages/renderer/src/recipes/index.js'
import { cardInterface } from '@partscope/fit/pcie'
import { boardFrame } from '../../packages/fit/src/placement.js'
import { mountExpansion } from '../../packages/fit/src/expansion-pose.js'
import { sockets, slotCovers } from '../../packages/fit/src/expansion.js'
import { travel, clearWindows } from './pcie-travel.mjs'

const read = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
const write = (f, p) => writeFileSync(f, JSON.stringify(p, null, 2) + '\n')
const { values } = parseArgs({
  options: {
    ...Object.fromEntries(['out', 'boards', 'aic', 'device', 'board'].map((k) => [k, { type: 'string' }])),
    attach: { type: 'boolean' },
  },
})
if (values.attach)
  assert.ok(
    values.boards && !values.device && !values.board,
    'attach requires a complete staged board matrix',
  )
assert.ok(values.out, 'choose a fresh survey output directory')
const out = resolve(values.out)
mkdirSync(out, { recursive: true })
const db = new ModelStore()
const mm = (x) => +x.toFixed(5)
function asset(root, key) {
  assert.ok(key?.startsWith('pkg:/'))
  const file = resolve(root, key.slice(5)),
    rel = relative(root, file)
  assert.ok(!isAbsolute(rel) && !rel.split(sep).includes('..'))
  return file
}
function entry(m, draft) {
  const root = db.location(m)
  const file = (k) => join(root, m.entries[k])
  const source = (key) => {
    const path = draft && join(draft, m.id, key === 'geometry' ? 'product.glb' : key + '.json')
    return path && existsSync(path) ? path : file(key)
  }
  const info = read(source('assembly')).info
  return { root, m, source, info, file }
}
function shape(geo) {
  geo.computeBoundingBox()
  return {
    geo,
    box: geo.boundingBox,
    get tree() {
      return geo.boundsTree ?? (geo.boundsTree = new MeshBVH(geo, { indirect: true }))
    },
  }
}
function merge(list) {
  return shape(list.length === 1 ? list[0] : mergeGeometries(list))
}
function components(parts) {
  const cache = new Map()
  function select(id, without = -1) {
    const name = id + '/' + without
    if (!cache.has(name)) {
      const list = parts.get(id)
      assert.ok(list && without < list.length, 'missing part or spring primitive of ' + id)
      cache.set(name, merge(list.filter((_, i) => i !== without)))
    }
    return cache.get(name)
  }
  return { parts, select }
}
async function geometry(path) {
  const doc = await componentIO().readBinary(readFileSync(path))
  const parts = new Map()
  for (const owner of doc.getRoot().listScenes()[0].listChildren()) {
    const list = []
    owner.traverse((q) => {
      if (!q.getMesh()) return
      const mm = new T.Matrix4()
        .fromArray(q.getWorldMatrix())
        .premultiply(new T.Matrix4().makeScale(1000, 1000, 1000))
      for (let pr of q.getMesh().listPrimitives()) {
        const g = new T.BufferGeometry(),
          a = pr.getAttribute('POSITION').getArray()
        g.setAttribute('position', new T.BufferAttribute(new Float32Array(a), 3))
        if (pr.getIndices()) g.setIndex(new T.BufferAttribute(new Uint32Array(pr.getIndices().getArray()), 1))
        else g.setIndex(Array.from({ length: a.length / 3 }, (_, i) => i))
        g.applyMatrix4(mm)
        list.push(g)
      }
    })
    if (list.length) parts.set(owner.getName(), list)
  }
  return components(parts)
}
async function procedural({ m, root, info, file }) {
  const id = m.id,
    recipe = read(file('geometry'))
  const p = { ...read(file('catalog')), ...recipe.inputs, recipe, id, type: 2 }
  cardInterface(p, info)
  const route = (url) => asset(root, url)
  const standard = Object.fromEntries(Object.entries(recipe.stock).map(([k, url]) => [k, read(route(url))]))
  const images = Object.fromEntries(
    await Promise.all(
      Object.entries(recipe.textures).map(async ([k, path]) => [
        k,
        await loadImage(readFileSync(route(path))),
      ]),
    ),
  )
  globalThis.document ??= {
    createElement: (tag) => {
      if (tag !== 'canvas') throw Error('unexpected ' + tag)
      return createCanvas(2, 2)
    },
  }
  const rendered = build(
    p,
    () => {},
    { workshop: true, images, standard, casting: { stock: standard } },
    recipes,
  )
  const parts = new Map()
  try {
    rendered.group.updateMatrixWorld(true)
    for (let original of rendered.parts) {
      const key = original.name,
        segments = []
      if (/^(radiator|hoses|fan-frames|impeller-)|(-guide|-focus|-selection)/.test(key)) continue
      original.traverse((o) => {
        if (!o.isMesh) return
        const instances = o.isInstancedMesh ? o.count : 1
        for (let i = 0; i < instances; i++) {
          const matrix = o.matrixWorld.clone()
          if (o.isInstancedMesh) {
            const extra = new T.Matrix4()
            o.getMatrixAt(i, extra)
            matrix.multiply(extra)
          }
          const g = new T.BufferGeometry(),
            a = o.geometry.attributes.position.clone()
          g.setAttribute('position', a)
          g.setIndex(o.geometry.index?.clone() || Array.from({ length: a.count }, (_, i) => i))
          segments.push(g.applyMatrix4(matrix))
        }
      })
      if (segments.length) parts.set(key, segments)
    }
  } finally {
    rendered.dispose()
  }
  return components(parts)
}
async function card(m) {
  const src = entry(m, values.aic)
  const data = m.adapter === 'recipe' ? await procedural(src) : await geometry(src.source('geometry'))
  const info = src.info
  info.edge.at ??= info.edge.tip
  for (const key of info.fitHidden || []) data.parts.delete(key)
  const plate = info.brackets?.full
  if (plate) {
    const variant = await geometry(asset(src.root, plate.url))
    for (const key of plate.hide) data.parts.delete(key)
    assert.ok(variant.parts.has(plate.id))
    data.parts.set(plate.id, variant.parts.get(plate.id))
  }
  return { ...src, ...data }
}
async function board(m) {
  const src = entry(m, values.boards)
  const model = read(src.source(m.entries.viewer ? 'viewer' : 'catalog'))
  const frame = boardFrame(model, src.info)
  const list = sockets(src.info).filter((s) => s.mechanical >= 4)
  const bm = new T.Matrix4().compose(frame.origin, frame.q, frame.s)
  assert.ok(frame.s.distanceTo(new T.Vector3(1, 1, 1)) < 1e-6)
  const detail = join(dirname(src.source('geometry')), 'report.json')
  if (values.boards && existsSync(detail)) {
    for (const slot of read(detail).contacts.slots)
      src.info.rules.frame.seats[slot.id].engagement.springPrimitive = slot.springPrimitive
  }
  return { ...src, ...(await geometry(src.source('geometry'))), frame, list, inv: bm.invert() }
}
function measure(b, s, c) {
  const plan = {},
    standby = [],
    pos = (p) => p.clone()
  mountExpansion({
    plan,
    fit: {
      expansion: {
        cards: [{ key: 's', place: true, socket: s, row: { info: c.info }, first: s.position - 1, span: 1 }],
      },
    },
    assets: {},
    b: b.frame,
    pos,
    standby,
    unplaced: new Set(),
  })
  assert.equal(plan.aic?.length, 1, JSON.stringify(standby))
  const v = plan.aic[0],
    nominal = s.seat.at[2],
    { range, springPrimitive, count } = s.seat.engagement
  const rel = b.inv
    .clone()
    .multiply(new T.Matrix4().makeRotationFromQuaternion(v.rot).setPosition(v.center))
    .multiply(new T.Matrix4().makeTranslation(...v.datum.toArray().map((x) => -x)))
  const mask = slotCovers(b.list, { aic: [{ location: s.id }] })
  const pin = b.parts.get(s.id)[springPrimitive]
  assert.ok(pin && pin.index.count > count * 6 && pin.index.count % count === 0, s.id + ' contact comb')
  const parts = [...b.parts.keys()]
    .filter((k) => !mask.includes(k))
    .map((k) => [k, b.select(k, k === s.id ? springPrimitive : -1)])
  const interference = []
  const min = range[0] - nominal,
    max = range[1] - nominal
  const box = new T.Box3()
  for (const key of c.parts.keys()) {
    const moving = c.select(key)
    box.copy(moving.box).applyMatrix4(rel)
    box.min.z += min
    box.max.z += max
    for (const [id, fixed] of parts) {
      if (!box.intersectsBox(fixed.box)) continue
      const events = travel(moving, fixed, rel, min, max)
      const ranges = events.filter(([a, b]) => b - a > 0.0001).map((r) => r.map((z) => mm(z + nominal)))
      if (ranges.length) interference.push({ key, id, ranges })
    }
  }
  const windows = clearWindows(range, interference)
  const obstacles = [
    ...new Set(
      interference
        .filter((h) => h.ranges.some(([a, b]) => a < nominal - 0.0001 && b > nominal + 0.0001))
        .map((h) => h.id),
    ),
  ]
  return { nominal, range, windows, obstacles, interference }
}
function staged(device, location) {
  const dir = join(location, device.m.id),
    audit = read(join(dir, 'checks.json'))
  const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
  assert.ok(device.m.version === audit.version && audit.updates.includes('assembly'))
  assert.equal(hash(readFileSync(join(dir, 'product.glb'))), audit.sha256)
  assert.equal(audit.inputSha, hash(readFileSync(device.file('geometry'))))
  assert.equal(audit.baseSha.assembly, hash(readFileSync(device.file('assembly'))))
  const path = join(dir, 'assembly.json')
  assert.equal(path, device.source('assembly'))
  const data = read(path)
  return { info: data.info, finish: () => write(path, data) }
}
const compact = (p) => ({ windows: p.windows, obstacles: p.obstacles, interference: p.interference })
try {
  const ms = db.inventory().items.map((r) => db.files(r.id))
  const cs = ms.filter(
    (m) => ['aic', 'gpu'].includes(m.category) && (!values.device || values.device === m.id),
  )
  const bs = ms.filter((m) => m.category === 'board' && (!values.board || values.board === m.id))
  assert.ok(bs.length && cs.length)
  const cards = []
  for (const m of cs) cards.push(await card(m))
  const local = new Map()
  if (values.attach && values.aic)
    for (const c of cards)
      if (c.m.category === 'aic') {
        const draft = staged(c, values.aic)
        draft.info.boardChecks = {}
        local.set(c, draft)
      }
  for (const m of bs) {
    const b = await board(m),
      results = {}
    const path = join(out, m.id + '.json')
    for (const s of b.list) {
      const byCard = (results[s.id] = {})
      for (const c of cards) {
        if ((c.info.mechanical || 16) > s.mechanical) continue
        const profile = measure(b, s, c)
        byCard[c.m.id + '@' + c.m.version] = profile
        console.log(m.id, s.id, c.m.id, profile.windows, profile.obstacles)
      }
    }
    write(path, results)
    if (values.attach) {
      const draft = staged(b, values.boards),
        key = m.id + '@' + nextPatch(db, m.id)
      for (const s of b.list) {
        const base = draft.info.rules.frame.seats[s.id].engagement
        const profiles = {}
        for (const c of cards) {
          const id = c.m.id + '@' + c.m.version,
            profile = results[s.id][id]
          if (!profile) continue
          if (c.m.category === 'gpu' && c.m.scope === 'public') {
            profiles[id] = compact(profile)
          } else if (local.has(c)) {
            const checks = local.get(c).info.boardChecks
            ;(checks[key] ??= {})[s.id] = compact(profile)
          }
        }
        if (Object.keys(profiles).length) base.profiles = profiles
      }
      draft.finish()
    }
  }
  for (const draft of local.values()) draft.finish()
} finally {
  db.close()
}
