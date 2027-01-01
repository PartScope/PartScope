import type {
  BuildConfig,
  AssemblyAssets,
  Bounds,
  HardwareProduct,
  Pair,
  Pose,
  Radiator,
  RadiatorFan,
  Triple,
} from '@partscope/fit/types'
import type { StationProduct, StationRig } from '../../workshop/tools/ps/station.ts'
import type { FixturePart as AssemblyPart } from '../../workshop/tools/ps/fixture.ts'
import { product as fixtureProduct, asset, row } from './fixtures/hardware.ts'
import { required } from './check.ts'

type MeshHits = ReturnType<typeof scanMeshes>
type BoxHits = ReturnType<typeof scanBoxes>
type Collision =
  | { name: string; length?: number; hits: MeshHits }
  | BoxHits[number]
  | { name: string; at: Triple; sheet: string[]; metal: string[] }
type FastenerCheck = { at: Triple; sheet: string[]; metal: string[]; film: string[] }
type Travel = { key: string; members: string[]; at: Triple; travel: Triple }
// Offline, model-specific QA. Use the assemblies that the builder actually
// generated, including case blanks, E1.S terminal datums and tray travel.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { Box3, DoubleSide, Matrix4, Ray, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { projectRoot, readInstalled } from '@partscope/store'
import { inventory } from '@partscope/fit/inventory'
import { evaluate } from '@partscope/fit/selection'
import { storageHidden } from '@partscope/fit/storage'
import { plan } from '@partscope/fit/placement'
import { inspectChassis } from '../../workshop/tools/ps/chassis.ts'
import { fixture, scanBoxes, scanMeshes, nearestSurface } from '../../workshop/tools/ps/fixture.ts'
import products from '../src/platform/data.ts'

const out = resolve(process.env.PS_BAY_QA || join(projectRoot, '../qa/bay-fit'))
const hashes: Record<string, string> = {}
const product = (folder: string, type: number) => {
  const dir = join(projectRoot, 'apps/workshop/products', folder)
  const json = <T>(file: string): T => JSON.parse(readFileSync(join(dir, file + '.json'), 'utf8'))
  const definition = json<StationProduct>('product')
  const p: HardwareProduct = {
    ...fixtureProduct(type, definition.id),
    brand: definition.brand,
    name: definition.name,
    sku: definition.sku,
  }
  if (type === 7) {
    const h = inspectChassis(json('chassis'), definition)
    assert.deepEqual(h.issues, [])
    p.chassis = required(h.body)
  } else p.rig = json<StationRig>('rig')
  p.modelUrl = join(dir, definition.model)
  return p
}
const host = product('38-silverstone-flp02', 7),
  rack = product('39-icydock-mb218e5p-b', 9)
const drive = required(products.find((p) => p.id === 'solidigm-d7-ps1010-e1s'))
const micron = required(products.find((p) => p.id === '9550-pro'))
const u2 = products.filter((p) => ['p5800x', 'optane-905p'].includes(p.id))
const index = inventory([host, rack, drive, micron, ...u2])
async function geometry(p: HardwareProduct): Promise<AssemblyPart[]> {
  assert.ok(p.modelUrl)
  const bytes = p === host || p === rack ? readFileSync(p.modelUrl) : readInstalled(p.modelUrl)
  assert.ok(p != null)
  hashes[p.id] = createHash('sha256').update(bytes).digest('hex')
  return fixture(bytes)
}
const [frame, housing, media] = await Promise.all([geometry(host), geometry(rack), geometry(drive)])
const delta = (v: Vector3) => new Matrix4().makeTranslation(v.x, v.y, v.z)
const install = (p: Pose) =>
  new Matrix4()
    .makeRotationFromQuaternion(required(p.rot))
    .setPosition(required(p.center))
    .multiply(delta((p.datum || new Vector3()).clone().negate()))
function transform(list: AssemblyPart[], matrix: Matrix4) {
  return list.map(({ id, meshes }) => {
    const bounds = new Box3()
    const items = meshes.map(({ g, m }) => {
      const world = matrix.clone().multiply(m)
      const box = required(g.boundingBox).clone().applyMatrix4(world)
      bounds.union(box)
      return { g, m: world, inv: world.clone().invert(), bounds: box }
    })
    return { id, meshes: items, bounds }
  })
}
function nearest(a: AssemblyPart[], b: AssemblyPart[], range = 1) {
  let result: ReturnType<typeof nearestSurface>
  for (const x of a)
    for (const y of b) {
      if (!x.bounds.clone().expandByScalar(range).intersectsBox(y.bounds)) continue
      const near = nearestSurface(x, y, range)
      if (!near) continue
      // Reject an invalid triangle witness outside its own closed envelope.
      if (
        x.bounds.distanceToPoint(new Vector3(...near.trayPoint)) > 0.001 ||
        y.bounds.distanceToPoint(new Vector3(...near.partPoint)) > 0.001
      )
        continue
      result = near
      range = near.gap
    }
  return result
}
function verticalGap(above: AssemblyPart[], below: AssemblyPart[]) {
  const high = Math.min(...above.map((y) => y.bounds.min.y))
  const low = Math.max(...below.map((y) => y.bounds.max.y))
  return +(high - low).toFixed(4)
}
const visible = (list: AssemblyPart[], hidden: Set<string>) => list.filter((p) => !hidden.has(p.id))
const collisions: Collision[] = []
const rows: {
  slot?: string
  at: Triple
  hidden: string[]
  frame: ReturnType<typeof nearest>
  verticalGap: number
  travel: Triple
  trays: Travel[]
}[] = []
function scan(name: string, against: AssemblyPart[], moving: AssemblyPart[]) {
  const hits = scanMeshes(against, moving)
  if (hits.length) collisions.push({ name, hits })
}
function assemble(levels: number[], disk = drive) {
  const adapters = levels.map((i) => ({ id: rack.id, key: 'a' + i, slot: 'case/odd' + i }))
  const disks = adapters.flatMap((a, n) =>
    Array.from({ length: 8 }, (_, i) => ({
      id: disk.id,
      key: 'd' + (n * 8 + i + 1),
      slot: 'rack/' + a.key + '/' + (i + 1),
    })),
  )
  const assets: AssemblyAssets = { chassis: asset() }
  for (const a of adapters) assets['bay@' + a.key] = asset()
  for (const d of disks) assets['disk@' + d.key] = asset()
  const config = { chassis: host.id, disks, adapters },
    r = evaluate(index, config)
  const layout = plan(r, assets, config).plan
  assert.deepEqual(
    r.issues.filter((q) => q.level === 'bad'),
    [],
  )
  assert.ok(layout.second != null)
  assert.equal(layout.second.length, disks.length)
  assert.ok(layout.bay != null)
  assert.equal(layout.bay.length, adapters.length)
  assert.equal(r.fit.storage.banks.length, adapters.length * 4)
  const hidden = storageHidden(r.fit)
  assert.equal(hidden.has('odd-clip'), !levels.includes(1))
  assert.equal(hidden.has('odd-clip-screws'), !levels.includes(1))
  for (const n of [1, 2, 3])
    for (const id of ['blank', 'cam', 'latch']) assert.equal(hidden.has(id + '-' + n), levels.includes(n))
  return { layout, walls: visible(frame, hidden), hidden: [...hidden] }
}
const stack = assemble([1, 2, 3])
assert.ok(stack.layout.bay != null)
const fixed = stack.layout.bay.map((p) => transform(visible(housing, new Set(p.hide)), install(p)))
// An instrumented bounding gauge, not a claim about a retail cooler.
// Use the real rail's longest allowed tank and the two 105 mm fan grids.
const fans = [-60, 60].map<RadiatorFan>((x, i) => ({
  center: [x, 0, 0],
  axis: [0, 0, 1],
  frame: 'gauge-frame-' + i,
  rotor: 'gauge-rotor-' + i,
}))
const holes = fans.flatMap((f) =>
  [-52.5, 52.5].flatMap((u) => [-52.5, 52.5].map((v): Pair => [f.center[0] + u, v])),
)
const mount = {
  version: 1,
  bore: 3.2,
  depth: 3.5,
  holes,
  fastener: { major: 3, shaft: 2.9, head: 6.8, height: 3, insert: 2.6 },
}
const radiator: Radiator = {
  span: 240,
  size: [281, 120, 27],
  center: [0, 0, 13.5],
  mount,
  at: [0, 0, 0],
  into: [0, 0, 1],
  along: [1, 0, 0],
  stackDepth: 52,
  fans,
  parts: ['tank'],
  hoses: [1, -1].map((s) => ({
    id: s > 0 ? 'in' : 'out',
    from: [s, 0, 0],
    to: [0, s, 0],
    fromAxis: [0, 1, 0],
    toAxis: [0, 0, 1],
    radius: 6,
    length: 300,
  })),
}
const gauge: HardwareProduct = {
  ...fixtureProduct(8, 'test-240'),
  brand: 'Fixture',
  name: '240 mm gauge',
  rig: { name: '240 mm gauge', info: { sockets: ['AM5'], size: [85, 85, 45], radiator } },
}
const bench = inventory([host, rack, gauge])
const gaugeChecks: {
  rail: string
  level: number
  offset?: number
  tank: Bounds
  blocked: boolean
  intersects: BoxHits
}[] = []
for (const railOffset of [undefined, 3.8, 3.81, 3.97])
  for (const level of [1, 2]) {
    const config = {
      chassis: host.id,
      cooler: gauge.id,
      rail: 'roof240',
      railOffset,
      adapters: [{ id: rack.id, key: 'a1', slot: 'case/odd' + level }],
    }
    const result = evaluate(bench, config)
    assert.ok(result.fit.case != null)
    const pose = result.fit.case.loop
    assert.equal(pose?.fixture?.screws?.length, 8)
    const blocked = result.unplaced.has('cooler')
    assert.equal(blocked, level === 1 && railOffset != null && railOffset > 3.8)
    assert.ok(result.fit.storage.adapters[0] != null)
    assert.ok(result.fit.storage.adapters[0].place)
    const tank = required(pose.solids?.[0])
    const intersects = scanBoxes(required(fixed[level - 1]), { tank }, 0.001)
    assert.equal(!!intersects.length, blocked)
    gaugeChecks.push({ rail: pose.id, level, offset: pose.fixture.slide, tank, blocked, intersects })
  }
// Each populated E1.S position has exactly one intended contact at rest.
// The complete drive and tray must separate from that socket together.
const terminals: { name: string; contacts: MeshHits; travel: number[] }[] = []
assert.ok(fixed[0])
for (const model of [drive, micron]) {
  const solids = model === drive ? media : await geometry(model)
  const { layout, walls } = assemble([1], model)
  assert.ok(layout.second != null)
  const disks = layout.second.map((p) => transform(solids, install(p)))
  for (const [i, p] of layout.second.entries()) {
    assert.ok(layout.bay != null)
    const t = required(layout.bay[0]?.trays?.find((q) => q.key === p.slot))
    const mounted = required(disks[i]),
      otherDisks = disks.filter((_, j) => i !== j).flat()
    assert.ok(model != null)
    const socket = 'socket-' + (i + 1),
      name = model.id + ' ' + socket
    const unit = [...mounted, ...fixed[0].filter((g) => t.members.includes(g.id))]
    const neighbors = [...otherDisks, ...walls, ...fixed[0].filter((g) => !t.members.includes(g.id))]
    const contacts = scanMeshes(fixed[0], mounted)
    assert.deepEqual(
      contacts.map((c) => [c.frame, c.part]),
      [[socket, 'edge-1c']],
    )
    const travel = [0, 1, 3, 5, 20, 70, 140]
    for (const length of travel) {
      const moved = transform(unit, delta(t.shift.clone().setLength(length)))
      const hits = scanMeshes(neighbors, moved).filter(
        (c) => c.frame !== socket || c.part !== 'edge-1c' || length > 3,
      )
      if (hits.length) collisions.push({ name, length, hits })
    }
    terminals.push({ name, contacts, travel })
  }
}
const envelopes: Record<string, Bounds> = {}
assert.ok(host.chassis?.storage && host.chassis.center)
for (const drive of ['sata-870-evo-1t', 'sata-st2000dm008']) {
  const format = required(row(index, 'drive', drive).info.bay)
  for (const b of host.chassis.storage.bays.filter((b) => b.formats.includes(format))) {
    const c: BuildConfig = { chassis: host.id, drive, driveSlot: 'case/' + b.id },
      r = evaluate(index, c)
    const p = required(plan(r, { chassis: asset() }, c).dims).find((g) => g.id === 'drive')
    assert.ok(p != null)
    const box = new Box3()
      .setFromCenterAndSize(new Vector3(), new Vector3(...required(p.size)))
      .applyMatrix4(install(p))
    envelopes[drive + '/' + b.id] = { min: box.min.toArray(), max: box.max.toArray() }
  }
}
assert.equal(Object.keys(envelopes).length, 8)
collisions.push(...scanBoxes(frame, envelopes, 0.001))
// Check the actual case-hole centres against each drive's own bottom screw
// pattern. A ray in the centre cannot detect an offset hole by itself.
function bore(
  groups: AssemblyPart[],
  origin: Vector3,
  n: Vector3,
  x: Vector3,
  y: Vector3,
  radius: number,
  start: number,
  end: number,
) {
  const blocked = new Set<string>()
  for (let i = -1; i < 16; i++) {
    const pt = origin.clone().addScaledVector(n, start)
    if (i >= 0)
      pt.addScaledVector(x, radius * Math.cos((i * Math.PI) / 8)).addScaledVector(
        y,
        radius * Math.sin((i * Math.PI) / 8),
      )
    const ray = new Ray(pt, n)
    for (const part of groups) {
      if (!ray.intersectsBox(part.bounds)) continue
      for (const { g, bounds, inv, m } of part.meshes) {
        if (!ray.intersectsBox(bounds)) continue
        const bvh =
          g.boundsTree instanceof MeshBVH
            ? g.boundsTree
            : (g.boundsTree = new MeshBVH(g, { targetLeafSize: 12 }))
        const hit = bvh.raycastFirst(ray.clone().applyMatrix4(inv), DoubleSide)
        if (hit && hit.point.applyMatrix4(m).distanceTo(pt) < end - start) blocked.add(part.id)
      }
    }
  }
  return [...blocked]
}
const internal: {
  slot: string
  id: string
  owner: string
  center: Triple
  normal: Triple
  baseGap: number
  contacts: string[]
  holes: FastenerCheck[]
}[] = []
assert.equal(u2.length, 2)
for (const d of u2) {
  const meshes = await geometry(d)
  const full = meshes.reduce((b, g) => b.union(g.bounds), new Box3())
  const size = full.getSize(new Vector3()),
    datum = full.getCenter(new Vector3())
  for (const id of ['combo1', 'combo2', 'ssd1', 'ssd2']) {
    const config = { chassis: host.id, drive: d.id, driveSlot: 'case/' + id }
    const result = evaluate(index, config)
    const p = plan(result, { chassis: asset(), drive: { ...asset(), size } }, config).plan.drive?.[0]
    assert.ok(p != null)
    assert.equal(p.location, config.driveSlot)
    assert.ok(result.fit.storage.units[0] != null)
    const { normal, at, along, owner } = required(result.fit.storage.units[0].place)
    assert.ok(normal && at && along && owner)
    const matrix = install({ ...p, datum })
    const installed = transform(meshes, matrix)
    const walls = visible(frame, storageHidden(result.fit))
    const support = walls.filter((x) => x.id === owner)
    const others = walls.filter((x) => x.id !== owner)
    const seated = scanMeshes(support, installed)
    const bounds = full.clone().applyMatrix4(matrix)
    const axis = normal.findIndex((v) => v !== 0)
    const sign = required(normal[axis])
    const height = (sign > 0 ? bounds.min : bounds.max).getComponent(axis) - required(at[axis])
    assert.ok(p.center != null)
    const holes: FastenerCheck[] = []
    const witness = {
      slot: p.location,
      id: d.id,
      owner,
      center: p.center.toArray(),
      normal,
      baseGap: +(sign * height).toFixed(6),
      contacts: seated.map((q) => q.part),
      holes,
    }
    assert.equal(support.length, 1)
    assert.ok(Math.abs(height) < 0.0001)
    scan(d.id + ' ' + id + ' neighbors', others, installed)
    // Exact bottom contact is intended. Also check against the same sheet
    // with a 1 micron outward shift to distinguish intrusions from support.
    scan(
      d.id + ' ' + id + ' support',
      support,
      transform(installed, delta(new Vector3(...normal).multiplyScalar(0.001))),
    )
    const n = new Vector3(...normal),
      x = new Vector3(...along),
      y = n.clone().cross(x)
    const center = new Vector3(...at)
    if (id.startsWith('combo')) center.z = host.chassis.center[2]
    else center.y = host.chassis.center[1] - 54.8
    for (const width of [-30.86, 30.86])
      for (const depth of [-38.3, 38.3]) {
        const pt = center.clone().addScaledVector(x, width).addScaledVector(y, depth)
        const sheet = bore(support, pt, n, x, y, 1.45, -3.5, 0.05)
        const body = bore(installed, pt, n, x, y, 0.95, -0.05, 2.4)
        const film =
          d.id === 'optane-905p' ? body.filter((key) => ['model-label', 'reg-label'].includes(key)) : []
        const metal = body.filter((key) => !film.includes(key))
        witness.holes.push({ at: pt.toArray(), sheet, metal, film })
        if (sheet.length || metal.length)
          collisions.push({ name: d.id + ' ' + id + ' bottom screws', at: pt.toArray(), sheet, metal })
      }
    internal.push(witness)
    console.log(
      id,
      d.id,
      witness.contacts,
      witness.holes.flatMap((q) => q.film),
      collisions.length,
    )
  }
}
const steps = Array.from({ length: 13 }, (_, i) => i / 12)
for (const [i, p] of stack.layout.bay.entries()) {
  const solo = assemble([i + 1])
  const adjacent = fixed.filter((_, j) => j !== i).flat()
  const doors = solo.walls.filter((y) => !stack.walls.includes(y))
  const against = [...stack.walls, ...doors, ...adjacent]
  const installed = required(fixed[i])
  const next =
    i === 2 ? verticalGap(required(fixed[i - 1]), installed) : verticalGap(installed, required(fixed[i + 1]))
  assert.equal(next, 0.1)
  assert.ok(p.shift != null)
  assert.ok(p.center != null)
  const travel: Travel[] = []
  const row = {
    slot: p.location,
    at: p.center.toArray(),
    hidden: solo.hidden,
    frame: nearest(solo.walls, installed),
    verticalGap: next,
    travel: p.shift.toArray(),
    trays: travel,
  }
  const drawers = required(p.trays)
  assert.equal(drawers.length, 8)
  const carrier = installed.filter((y) => !drawers.some((t) => t.members.includes(y.id)))
  const trays = drawers.map((t) => {
    assert.ok(stack.layout.second != null)
    const disk = stack.layout.second.find((d) => d.slot === t.key)
    const tray = installed.filter((y) => t.members.includes(y.id))
    assert.equal(tray.length, t.members.length)
    assert.ok(p.shift != null)
    assert.ok(disk?.shift != null)
    assert.ok(disk.shift.clone().sub(p.shift).distanceTo(t.shift) < 1e-6)
    assert.ok(Math.abs(t.shift.length() - 140) < 0.001)
    assert.ok(disk.center != null)
    row.trays.push({ key: t.key, members: t.members, at: disk.center.toArray(), travel: t.shift.toArray() })
    return { shift: t.shift, meshes: [...tray, ...transform(media, install(disk))] }
  })
  for (const fraction of steps) {
    assert.ok(p.shift != null)
    const lift = p.shift.clone().multiplyScalar(fraction)
    const label = p.location + ' ' + fraction.toFixed(4)
    scan(label + ' case', against, transform(carrier, delta(lift)))
    for (const [j, t] of trays.entries()) {
      const tray = t.shift.clone().multiplyScalar(fraction)
      scan(label + ' tray ' + j, against, transform(t.meshes, delta(tray)))
      scan(label + ' fixed tray ' + j, against, transform(t.meshes, delta(lift)))
      scan(label + ' combined ' + j, against, transform(t.meshes, delta(tray.add(lift))))
    }
  }
  rows.push(row)
  console.log(row.slot, row.frame, row.verticalGap, collisions.length)
}
mkdirSync(out, { recursive: true })
const warnings = internal.flatMap((d) =>
  d.holes
    .filter((h) => h.film.length)
    .map((h) => ({
      id: d.id,
      slot: d.slot,
      at: h.at,
      film: h.film,
      note: '原盘贴纸覆盖金属底孔，紧固前复核标签让位。',
    })),
)
writeFileSync(
  join(out, 'geometry.json'),
  JSON.stringify(
    {
      hashes,
      steps,
      internal,
      envelopes,
      terminals,
      rows,
      gauge: { type: 'sample', size: radiator.size, gaugeChecks },
      warnings,
      collisions,
    },
    null,
    2,
  ),
)
assert.equal(collisions.length, 0, JSON.stringify(collisions.slice(0, 2)))
