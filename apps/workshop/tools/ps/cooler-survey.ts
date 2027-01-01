import type {
  CoolerInfo,
  Triple,
  AssemblyAssets,
  Inventory,
  CoolingRun,
  ContactSample,
  ClearanceSample,
  HardwareProduct,
  ModelData,
  MemorySurvey,
  BuildConfig,
  ChassisInfo,
  Pose,
  RearOption,
  CoolerSurvey,
  RadiatorSample,
  RigFields,
} from '@partscope/fit/types'
// Authoring-time clearance checks. Keep the browser free of BVH construction.
// Measurements belong to a particular pair of package versions, not to a
// chipset, case family or user-facing product name.
import { readInstalled } from '@partscope/store'
import { inventory } from '@partscope/fit/inventory'
import { profileBasis, profileHidden, selectCaseProfile } from '@partscope/fit/case-profiles'
import { insertAt, moduleOptions, radiatorChoices, selectMountKit, validLoop } from '@partscope/fit/cooling'
import { evaluate } from '@partscope/fit/selection'
import { radiatorPose } from '@partscope/fit/liquid'
import { rearOptions, powerPositions, parkedHardware } from '@partscope/fit/case-fit'
import { plan, rearMatrices, caseMatrices, powerDatum } from '@partscope/fit/placement'
import { Box3, BufferGeometry, Matrix4, Line3, Vector3, Quaternion } from 'three'
import { at, vector as xyz } from '../../engine/coordinates.ts'
import {
  inspectionProduct,
  inspectionViewer,
  type InspectionCandidate,
  type InspectionViewer,
} from './inspection-input.ts'
import { fixture, nearestSurface, meshTree as tree, type FixturePart, type FixtureMesh } from './fixture.ts'

type RawPart = { id: string; meshes: Pick<FixtureMesh, 'g' | 'm'>[] }
type Distance = NonNullable<ReturnType<typeof nearestSurface>>
interface FanSurvey {
  loop?: CoolerInfo['radiator']
  shell: { chassis: ChassisInfo }
  frame: FixturePart[]
  cold: FixturePart[]
  hidden?: string[]
  model?: string
}
interface MountSurvey extends Omit<FanSurvey, 'model' | 'hidden'> {
  sample: BuildConfig
  idx: Inventory
  models: AssemblyAssets
  psu?: HardwareProduct
  caseFile: InspectionViewer
  model: (p: HardwareProduct) => Promise<FixturePart[]>
  viewer: (p: HardwareProduct) => InspectionViewer
}
const key = (p: HardwareProduct) => p.id + '@' + p._bundle.version
const vector = (p: Vector3) => xyz(p.toArray().map((x) => +x.toFixed(4)))
const vec = (a: number[] = []) => new Vector3(...a)
function place(
  parts: RawPart[],
  loc: Pose,
  datum?: number[] | null,
  hidden = new Set<string>(),
  shifts?: Map<string, Triple>,
) {
  if (!loc.center || !loc.rot) throw Error('Incomplete installation pose')
  const pose = new Matrix4().compose(loc.center, loc.rot, loc.scale || vec([1, 1, 1]))
  if (datum) pose.multiply(new Matrix4().makeTranslation(...xyz(datum.map((n) => -n))))
  return parts
    .filter((p) => !hidden.has(p.id))
    .map((p) => {
      const bounds = new Box3()
      const shift = shifts?.get(p.id)
      const matrix = shift ? pose.clone().multiply(new Matrix4().makeTranslation(...shift)) : pose
      const meshes = p.meshes.map((mesh) => {
        const m = mesh.m.clone().premultiply(matrix)
        if (!mesh.g.boundingBox) throw Error('Missing mesh bounds for ' + p.id)
        const b = mesh.g.boundingBox.clone().applyMatrix4(m)
        bounds.union(b)
        return { g: mesh.g, m, inv: m.clone().invert(), bounds: b }
      })
      return { id: p.id, meshes, bounds }
    })
}
// A triangle intersection can be intentional contact. Store its measured
// bounds and points for inspection; never treat an AABB as penetration depth.
// Many triangles can hit the same physical edge. Coalesce contact segments
// within 0.2 mm, keeping disconnected pieces (e.g. two pads) separate.
function addSection(sections: Box3[], segment: Box3) {
  const region = segment.clone()
  for (let i = sections.length - 1; i >= 0; i--) {
    if (!region.clone().expandByScalar(0.2).intersectsBox(at(sections, i))) continue
    region.union(at(sections, i))
    sections.splice(i, 1)
  }
  sections.push(region)
}
function witness(closest: Distance, datum: Vector3): ClearanceSample
function witness(closest: Distance | { gap: number } | undefined, datum: Vector3): ClearanceSample | undefined
function witness(
  closest: Distance | { gap: number } | undefined,
  datum: Vector3,
): ClearanceSample | undefined {
  if (!closest || !('trayPoint' in closest)) return
  return {
    gap: closest.gap,
    host: closest.frame,
    part: closest.part,
    span: [vector(vec(closest.trayPoint).sub(datum)), vector(vec(closest.partPoint).sub(datum))],
  }
}
export { place as installedParts }
export function installedFrame(
  walls: FixturePart[],
  rear?: RearOption | null,
  moves = rearMatrices(rear ?? undefined),
) {
  return walls.map((p) => {
    const matrix = moves.get(p.id)
    if (!matrix) return p
    const position = vec(),
      rot = new Quaternion(),
      scale = vec()
    matrix.decompose(position, rot, scale)
    return at(place([p], { center: position, rot, scale }), 0)
  })
}
function wallSurvey(
  walls: FixturePart[],
  moving: FixturePart[],
  labels: Map<string, string>,
  datum: Vector3,
  rear?: RearOption,
) {
  return inspectPairs(installedFrame(walls, rear), moving, labels, datum)
}
function inspectPairs(
  target: FixturePart[],
  body: FixturePart[],
  labels: Map<string, string>,
  origin: Vector3,
  fixed?: Set<string>,
) {
  const contacts: ContactSample[] = []
  const line = new Line3()
  for (const a of target)
    for (const b of body) {
      if (!a.bounds.intersectsBox(b.bounds)) continue
      const area = new Box3(),
        sections: Box3[] = []
      // A shank may enter a bore while a separate shoulder seats on top.
      // Require every intersecting mesh pair to meet at opposing extrema.
      // A thin intersection alone is not evidence of a seated fastener.
      let seated = fixed?.has(b.id)
      let seatSide: number
      for (const x of a.meshes)
        for (const y of b.meshes) {
          if (!x.bounds.intersectsBox(y.bounds)) continue
          const region = x.bounds.clone().intersect(y.bounds).expandByScalar(0.0001)
          tree(x.g).bvhcast(tree(y.g), x.inv.clone().multiply(y.m), {
            intersectsTriangles(t1, t2) {
              if (t1.intersectsTriangle(t2, line, true)) {
                const segment = new Box3()
                for (const v of [line.start, line.end]) {
                  const p = v.clone().applyMatrix4(x.m)
                  if (region.containsPoint(p)) segment.expandByPoint(p.sub(origin))
                }
                if (!segment.isEmpty()) {
                  if (seated) {
                    // A rear nut seats against the underside of the backplate.
                    // Every witness must be on the same opposing extremes.
                    const touches = (host: number, part: number) =>
                      Math.abs(host - part) <= 0.0001 &&
                      Math.abs(segment.min.z + origin.z - host) <= 0.0001 &&
                      Math.abs(segment.max.z + origin.z - part) <= 0.0001
                    const side = touches(x.bounds.max.z, y.bounds.min.z)
                      ? 1
                      : touches(x.bounds.min.z, y.bounds.max.z)
                        ? -1
                        : 0
                    if (!side || (seatSide && side !== seatSide)) seated = false
                    seatSide = side
                  }
                  area.union(segment)
                  addSection(sections, segment)
                }
              }
              return false
            },
          })
        }
      if (!area.isEmpty())
        contacts.push({
          host: a.id,
          name: labels.get(a.id) || a.id,
          part: b.id,
          ...(seated &&
          area.max.x - area.min.x > 0.1 &&
          area.max.y - area.min.y > 0.1 &&
          area.max.z - area.min.z < 0.0001
            ? { face: 'shoulder' }
            : {}),
          min: vector(area.min),
          max: vector(area.max),
          sections:
            sections.length > 1 && sections.length <= 24
              ? sections.map((c) => ({ min: vector(c.min), max: vector(c.max) }))
              : undefined,
        })
    }
  return contacts
}
// A U-shaped pipe can surround an entire DIMM without touching it. Rank
// pairs by a lower bound from their BVH cells, so a nearby fin or frame
// supplies a tight search radius before testing the detailed pipe surfaces.
// The fixture creates one ungrouped geometry per primitive. Never use cell
// bounds as the reported clearance or as a contact witness.
function nearest(target: FixturePart[], body: FixturePart[]) {
  if (!target.length || !body.length) return
  const distance = (a: Box3, b: Box3) => {
    const x = Math.max(0, b.min.x - a.max.x, a.min.x - b.max.x)
    const y = Math.max(0, b.min.y - a.max.y, a.min.y - b.max.y)
    const z = Math.max(0, b.min.z - a.max.z, a.min.z - b.max.z)
    return Math.sqrt(x * x + y * y + z * z)
  }
  type Piece = FixturePart & { cells?: Box3[] }
  const pieces = (rows: FixturePart[]) =>
    rows.flatMap((part) => part.meshes.map((m) => ({ id: part.id, bounds: m.bounds, meshes: [m] })))
  const cells = (p: Piece) => {
    if (p.cells) return p.cells
    const { g, m } = at(p.meshes, 0)
    // Indexed groups can generate independent BVH roots. A traversal of
    // root zero alone would exclude entire faces from the search.
    if (g.groups?.length) return [p.bounds]
    const boxes: Box3[] = []
    tree(g).traverse((depth, leaf, box) => {
      if (!leaf && depth < 5) return false
      boxes.push(new Box3(vec().fromArray(box), vec().fromArray(box, 3)).applyMatrix4(m))
      return true
    })
    p.cells = boxes
    return boxes
  }
  const lowerBound = (a: Piece, b: Piece) => {
    let min = Infinity
    const right = cells(b)
    for (const x of cells(a)) {
      if (distance(x, b.bounds) >= min) continue
      for (const y of right) {
        min = Math.min(min, distance(x, y))
        if (!min) return 0
      }
    }
    return min
  }
  const pairs: { a: Piece; b: Piece; d: number }[] = [],
    right = pieces(body)
  for (const a of pieces(target))
    for (const b of right) {
      if (distance(a.bounds, b.bounds) > 50) continue
      const d = lowerBound(a, b)
      if (d <= 50) pairs.push({ a, b, d })
    }
  pairs.sort((a, b) => a.d - b.d)
  let closest: Distance | undefined
  for (const { a, b, d } of pairs) {
    const gap = closest?.gap ?? 50
    if (d > gap) break
    const hit = nearestSurface(a, b, gap)
    if (hit && hit.gap < gap) closest = hit
    if (closest?.gap === 0) return closest
  }
  return closest
}
const names = (d: ModelData) => new Map(d.components.map((c) => [c.id, c.label || c.name || c.id]))
// The stock bank is fixed in case coordinates. It does not depend on the
// CPU, pump cover or PSU. Measure each registered grid just once per flip.
// A missing member invalidates the entire pair, even if the remaining
// frame alone appears to clear the radiator.
export function stockFanClearances({ loop, shell, frame, cold, hidden = [], model }: FanSurvey) {
  const h = shell.chassis
  const seats = h.mounts?.fans?.filter((f) => f.installedThickness && f.installed?.length)
  if (!validLoop(loop) || !seats?.length) return
  const elements = (items: FixturePart[], ids: string[]) => {
    const rows = items.filter((part) => ids.includes(part.id))
    return ids.length && ids.every((id) => rows.some((p) => p.id === id)) ? rows : null
  }
  const bank = elements(
    cold,
    loop.parts.filter((id) => !hidden.includes(id)),
  )
  if (!bank) return
  const samples: RadiatorSample[] = []
  for (const rail of radiatorChoices(h, loop)) {
    for (const flip of [false, true]) {
      const pose = radiatorPose(loop, rail, flip)
      if (!pose.fixture.ok) continue
      const rot = new Quaternion().setFromRotationMatrix(
        new Matrix4().makeBasis(vec(pose.axes[0]), vec(pose.axes[1]), vec(pose.axes[2])),
      )
      const installed = place(bank, { rot, center: vec(pose.at) }, loop.at)
      for (const f of seats) {
        if (
          !f.installed?.length ||
          rail.fanIds.includes(f.id) ||
          f.installed.some((id) => rail.hide?.includes(id))
        )
          continue
        const fan = elements(frame, f.installed)
        if (!fan) continue
        const n = nearest(fan, installed)
        if (!n) continue
        samples.push({ seat: f.id, rail: rail.id, flip, slide: pose.fixture.slide, ...witness(n, vec()) })
      }
    }
  }
  if (samples.length) return { model, samples }
}
// Mounting brackets can project past the nominal PSU box. Use the same
// rigid poses as the builder, once at publication time. A measurement is
// reusable only for this shell, supply and physical rail orientation.
async function mountingGaps({
  loop,
  shell,
  psu,
  idx,
  sample,
  models,
  model,
  viewer,
  frame,
  cold,
  caseFile,
}: MountSurvey) {
  const h = shell.chassis,
    positions = powerPositions(h)
  if (!validLoop(loop) || !positions.length || !psu?.viewerUrl || !psu.modelUrl || !psu.rig?.info) return
  const source = viewer(psu),
    center = powerDatum(psu.rig.info, source.data)
  if (!center) return
  const body = await model(psu)
  const bank = cold.filter((p) => loop.parts.includes(p.id))
  const caseNames = names(caseFile.data),
    supplyNames = names(source.data)
  const samples: RadiatorSample[] = []
  for (const mount of positions) {
    const cfg = { ...sample, psu: psu.id, psuMount: mount.id }
    const result = evaluate(idx, cfg),
      c = result.fit.case
    if (!c?.psu || c.powerMount?.id !== mount.id || result.unplaced.has('psu')) continue
    const slot = plan(result, { ...models, psu: source }, cfg).plan.psu?.[0]
    if (!slot) continue
    const supply = place(body, slot, center, new Set(psu.rig.info.fitHidden || []))
    const members = new Set([
      ...(mount.move || []),
      ...(mount.show || []),
      ...(mount.moves || []).flatMap((m) => m.ids),
    ])
    const hidden = parkedHardware(h, mount, true)
    const matrices = caseMatrices(c)
    const parts = frame
      .filter((p) => members.has(p.id) && !hidden.has(p.id))
      .map((p) => {
        const m = matrices.get(p.id)
        if (!m) return p
        return at(
          place([p], {
            center: vec().setFromMatrixPosition(m),
            rot: new Quaternion().setFromRotationMatrix(m),
          }),
          0,
        )
      })
    for (const rail of radiatorChoices(h, loop)) {
      if (mount.blocks?.some((id) => id === rail.id || rail.fanIds.includes(id))) continue
      for (const flip of [false, true]) {
        const pose = radiatorPose(loop, rail, flip)
        if (!pose.fixture.ok) continue
        const rot = new Quaternion().setFromRotationMatrix(
          new Matrix4().makeBasis(vec(pose.axes[0]), vec(pose.axes[1]), vec(pose.axes[2])),
        )
        const installed = place(bank, { rot, center: vec(pose.at) }, loop.at)
        const n = nearest([...parts, ...supply], installed)
        if (!n) continue
        samples.push({
          mount: mount.id,
          rail: rail.id,
          flip,
          slide: pose.fixture.slide,
          bracket: caseNames.get(n.frame) || supplyNames.get(n.frame) || n.frame,
          ...witness(n, vec()),
        })
      }
    }
  }
  if (samples.length) return { psu: key(psu), samples }
}
// Some looms are authored as a single part and hidden when a flexible
// lead is solved. The overmould at the outlet remains rigid. Recover its
// source triangles in the cold-plate frame for all installed rotations.
function fixedOutlets(
  parts: FixturePart[],
  info: CoolerInfo,
  insert: string | undefined,
  hidden: Set<string>,
) {
  const result: RawPart[] = []
  if (info.loopLeads?.version !== 1) return result
  for (const lead of info.loopLeads.fixed || []) {
    const witness = lead.bootMesh
    if (!witness || (lead.only && lead.only !== insert) || !hidden.has(witness.owner)) continue
    const mesh = parts.find((q) => q.id === witness.owner)?.meshes[witness.primitive]
    if (!mesh?.g.index || !lead.bootCenter || !lead.bootSize) throw Error('缺少固定压套网格 ' + lead.id)
    const bounds = new Box3()
      .setFromCenterAndSize(vec(lead.bootCenter).add(vec(info.contact)), vec(lead.bootSize))
      .expandByScalar(0.01)
    const { m } = mesh,
      index = mesh.g.index,
      position = mesh.g.getAttribute('position'),
      ids: number[] = [],
      point = new Vector3()
    for (let i = 0; i < index.count; i += 3) {
      const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      if (face.every((j) => bounds.containsPoint(point.fromBufferAttribute(position, j).applyMatrix4(m))))
        ids.push(...face)
    }
    if (ids.length !== 3 * witness.triangles || !ids.length) throw Error('请重新标定压套端面 ' + lead.id)
    const geo = new BufferGeometry()
    geo.setAttribute('position', position)
    geo.setIndex(ids)
    geo.boundingBox = new Box3()
    for (const id of ids) geo.boundingBox.expandByPoint(point.fromBufferAttribute(position, id))
    result.push({ id: 'lead-boot/' + lead.id, meshes: [{ g: geo, m }] })
  }
  return result
}

function isCooler(info?: RigFields): info is CoolerInfo {
  return !!info && Array.isArray(info.sockets) && Array.isArray(info.size) && info.size.length === 3
}
export async function coolerSurvey(
  store: { root?: string; catalog(): { products: readonly unknown[] } },
  entry: InspectionCandidate,
  rig: { example?: BuildConfig; info?: RigFields },
  bytes: Uint8Array,
  read = readInstalled,
): Promise<CoolerSurvey | undefined> {
  const sample = rig.example
  if (
    !sample?.board ||
    !sample.cpu ||
    sample.cooler !== entry.id ||
    !isCooler(rig.info) ||
    !rig.info.mountTurns?.length
  )
    return
  const catalog = store
    .catalog()
    .products.map(inspectionProduct)
    .filter((p) => p.id !== entry.id)
  const get = (k: keyof BuildConfig) => catalog.find((p) => p.id === sample[k])
  const board = get('board'),
    cpu = get('cpu'),
    source = get('chassis')
  if (!board?.rig?.info?.mount || !board.viewerUrl || !source?.chassis?.mounts || !cpu) return
  const h = selectCaseProfile(source.chassis, sample.caseProfile)
  if (!source.modelUrl || !h.groups) return
  const caseProfile = h.activeProfile?.id
  if (sample.caseProfile && sample.caseProfile !== caseProfile) return
  const shell = { ...source, chassis: h }
  const model = (p: HardwareProduct) => {
    if (!p.modelUrl) throw Error('Missing GLB for ' + p.id)
    return fixture(read(p.modelUrl, store.root))
  }
  const viewer = (p: HardwareProduct) => {
    if (!p.viewerUrl) throw Error('Missing viewer for ' + p.id)
    return inspectionViewer(read(p.viewerUrl, store.root))
  }
  const boardFile = viewer(board),
    caseFile = viewer(shell)
  const memory = get('memory')
  // Use every released kit of the reference electrical class for liquid
  // blocks. Two UDIMMs can have very different height and shoulder geometry.
  const kits: { module: HardwareProduct; sticks: FixturePart[]; edge: Triple }[] = []
  const reference = memory?.rig?.info
  const extras =
    rig.info.radiator && memory && reference
      ? catalog.filter(
          (p) =>
            p.type === memory.type &&
            p.id !== memory.id &&
            p.modelUrl &&
            p._bundle?.version &&
            p.rig?.info &&
            p.rig.info.type === reference.type &&
            p.rig.info.kind === reference.kind &&
            !!p.rig.info.buffered === !!reference.buffered,
        )
      : []
  for (const module of [memory, ...extras]) {
    if (!module?.modelUrl || !module.rig?.info) continue
    const sticks = await model(module)
    const anchor = ['edge', 'contacts', 'interface']
      .map((id) => sticks.find((q) => q.id === id))
      .find(Boolean)
    if (!anchor) continue
    const point = anchor.bounds.getCenter(vec())
    point.y = Math.min(...sticks.map((q) => q.bounds.min.y))
    kits.push({ module, sticks, edge: point.toArray() })
  }
  const edge = kits.find((q) => q.module === memory)?.edge
  const models: AssemblyAssets = {
    board: boardFile,
    cooler: {},
    chassis: {},
    cpu: {},
    ...(edge ? { memory: {} } : {}),
  }
  const idx = inventory([...catalog, inspectionProduct({ ...entry, rig })])
  // Survey in the same board-up frame as the builder. A physical GLB
  // contains inactive trays as well as the selected layout's owners.
  const pieces = await model(board),
    frame = await fixture(read(source.modelUrl, store.root), profileBasis(h), [...profileHidden(h)]),
    cold = await fixture(bytes)
  const mounted = selectMountKit(rig.info, cpu.rig?.info?.socket || board.rig?.info?.socket).info
  const fixed = new Set(mounted.fixedParts || [])
  // A hose follows both ports. Neither the display curve nor the remote
  // radiator is part of the socket stack. Check those in the chassis solver.
  const loop = rig.info.radiator
  const modules = moduleOptions(rig.info.modules)
  const sets = modules.length ? modules.map((q) => q.id) : [undefined]
  const surveyed: Record<string, CoolerSurvey['runs']> = {}
  const ext = new Set(board.rig.info.extension?.members || [])
  for (const insert of sets) {
    const runs: Record<number, CoolingRun> = {}
    const loose = new Set([
      ...(mounted.fitHidden || []),
      ...fixed,
      ...(loop?.parts || []),
      ...(loop?.hoses || []).map((h) => h.id),
      ...insertAt(rig.info.modules, insert).hidden,
    ])
    const outlets = fixedOutlets(cold, mounted, insert, loose)
    for (const turns of new Set(rig.info.mountTurns)) {
      const cfg: BuildConfig = {
        board: board.id,
        chassis: shell.id,
        caseProfile,
        ...(caseProfile ? { riserMount: sample.riserMount, psuMount: sample.psuMount } : {}),
        cpu: cpu.id,
        memory: edge ? memory?.id : undefined,
        // Survey every slot on the reference board, independently of
        // the subset installed by the example. Only compare to matching kits.
        count: loop && board.rig.info.two?.length === 2 ? 2 : sample.count,
        cooler: entry.id,
        ...(loop ? { pumpTurn: turns, insert } : { coolerTurn: turns, towerLifts: sample.towerLifts }),
        omitCard: false,
      }
      const r = evaluate(idx, cfg)
      if (r.v.cooler?.turns !== turns || !r.fit.case || r.unplaced.has('board')) continue
      const layout = plan(r, models, cfg),
        mount = layout.plan.cooler?.[0]
      if (!mount?.center || !layout.plan.board?.[0]) continue
      const datum = vec(r.fit.case.origin)
      const exclude = new Set([
        ...(h.groups.looseCable || []),
        ...(r.fit.case.removeSideBracket ? h.groups.sideBracket : []),
      ])
      const c = r.fit.case
      if (caseProfile) {
        for (const id of parkedHardware(r.v.chassis ?? h, c.powerMount, false)) exclude.add(id)
        for (const id of [
          ...(layout.riserParts || []),
          ...(c.posts && 'hidden' in c.posts ? c.posts.hidden : []),
        ])
          exclude.add(id)
      }
      const active = frame.filter((p) => !exclude.has(p.id))
      const walls = caseProfile
        ? installedFrame(active, null, caseMatrices({ ...c, rear: undefined }, r.unplaced))
        : active
      const bodies = place(pieces, layout.plan.board[0], null, layout.hidden)
      const rails = place(
        cold.filter((p) => fixed.has(p.id)),
        { ...mount, rot: new Quaternion() },
        mounted.contact,
        new Set(mounted.fitHidden || []),
      )
      // Match positionTower in the renderer. Both clips travel with their
      // own fan. The socket mounting hardware and the fin stack stay put.
      const slides = r.v.cooler.airFit?.slides
      const shifts = new Map<string, Triple>()
      for (const slide of slides || [])
        if (slide.raise > 0) for (const id of slide.parts) shifts.set(id, slide.lift)
      const moving = [
        ...place(cold, mount, mounted.contact, loose, shifts),
        ...place(outlets, mount, mounted.contact),
        ...rails,
      ]
      const option = bodies.filter((p) => ext.has(p.id))
      const hits = inspectPairs(bodies, moving, names(boardFile.data), datum, fixed)
      // A fixed rear mounting plate may finish exactly on the PCB. Preserve
      // its witnesses separately only when the *entire part* is behind the
      // common plane and every independent footprint is on that plane.
      const pads = hits.filter((hit) => {
        if (hit.face === 'shoulder') return true
        if (
          hit.host !== (boardFile.profile?.pcbId || 'PCB') ||
          !hit.sections ||
          hit.sections.length < 2 ||
          !fixed.has(hit.part)
        )
          return false
        const plate = rails.find((x) => x.id === hit.part),
          z = hit.max[2]
        return (
          plate &&
          z < 0 &&
          Math.abs(plate.bounds.max.z - datum.z - z) < 0.0001 &&
          hit.min[2] === z &&
          hit.sections.every((a) => a.min[2] === z && a.max[2] === z)
        )
      })
      const near = hits.some((hit) => ext.has(hit.host)) ? { gap: 0 } : nearest(option, moving)
      const dimmSets: MemorySurvey[] = []
      for (const { module, sticks, edge } of kits) {
        const dimms: MemorySurvey['slots'] = {}
        for (const [i, slot] of (layout.plan.memory || []).entries()) {
          const aligned = place(sticks, slot, edge)
          const result = witness(nearest(aligned, moving), datum)
          if (result) {
            if (result.gap === 0) result.intersections = inspectPairs(aligned, moving, new Map(), datum)
            dimms[at(r.fit.dimm ?? [], i)] = result
          }
        }
        if (Object.keys(dimms).length) dimmSets.push({ model: key(module), slots: dimms })
      }
      const labels = names(caseFile.data)
      runs[turns] = {
        offset: vector(mount.center.clone().sub(datum)),
        ...(slides?.length ? { fanLifts: Object.fromEntries(slides.map((s) => [s.id, s.raise])) } : {}),
        bracketRemoved: !!r.fit.case.removeSideBracket,
        board: hits.filter((hit) => !ext.has(hit.host) && !pads.includes(hit)),
        ...(pads.length ? { mating: pads } : {}),
        extension: hits.filter((hit) => ext.has(hit.host)),
        extensionGap: near?.gap,
        extensionWitness: witness(near, datum),
        dimms: dimmSets[0],
        ...(dimmSets.length > 1 ? { dimmSets: dimmSets.slice(1) } : {}),
        chassis: wallSurvey(walls, moving, labels, datum),
        rear: Object.fromEntries(
          rearOptions(shell.chassis).map((o) => [o.id, wallSurvey(walls, moving, labels, datum, o)]),
        ),
      }
    }
    if (Object.keys(runs).length) surveyed[insert ?? 'default'] = runs
  }
  const first = modules.length && rig.info.modules ? rig.info.modules.default : 'default'
  const runs = surveyed[first]
  if (runs) {
    delete surveyed[first]
    const mounts = await mountingGaps({
      loop,
      shell,
      psu: get('psu'),
      idx,
      sample,
      models,
      model,
      viewer,
      frame,
      cold,
      caseFile,
    })
    const stockFrame =
      loop && caseProfile
        ? installedFrame(frame, null, caseMatrices({ activeProfile: h.activeProfile }))
        : frame
    const stockFans = stockFanClearances({
      loop,
      shell,
      frame: stockFrame,
      cold,
      hidden: mounted.fitHidden,
      model: entry.assembly?.hash,
    })
    return {
      board: key(board),
      chassis: key(shell),
      ...(caseProfile ? { caseProfile } : {}),
      runs,
      ...(mounts ? { mounts } : {}),
      ...(stockFans ? { stockFans } : {}),
      ...(modules.length ? { defaultInsert: first, byInsert: surveyed } : {}),
    }
  }
}
