import { map3 } from './axes.ts'
import type { CaseFit, FittedRotor } from './fit-state.ts'
import type { Vector3, Matrix4 } from 'three'
import type { PsuInfo } from './hardware.ts'
import type {
  Evaluation,
  BuildConfig,
  RearOption,
  MemoryInfo,
  AssemblyAsset,
  BoardInfo,
  ModelComponent,
  Triple,
  PsuMount,
  ModelData,
  AssemblyPlan,
  AssemblyAssets,
  AssemblyLayout,
  HardwareRole,
  Pose,
  GpuPose,
  MountedDrive,
} from './types.ts'
// Product coordinate system is x right, y down, z forward, in millimetres.
// Convert into one right-handed 3D frame relative to the PCB front. A board
// photographed sideways needs the same rotation for *all* of its anchors.
import * as T from 'three'
import { profileBasis, profileMatrices } from './case-profiles.ts'
import { powerMoves, hardwareTransform } from './mount-moves.ts'
import { caseFanQuaternion, rotorQuaternion } from './fan-pose.ts'
import { mountExpansion } from './expansion-pose.ts'
import {
  packagePlanes,
  packageTurn,
  seatOffset,
  socketCovers,
  loadPlateSeat,
  retentionParts,
} from './cpu-seat.ts'
import { PowerPlug } from './specs-power.ts'
import { CpuSocket, MemoryType } from './specs-platform.ts'
import { DriveSize, isM2Size } from './specs-storage.ts'
import { topOffset } from './case-fit.ts'
import { memoryMeasurements, memoryRotation, mountMemoryKit } from './memory-bridge.ts'
import { rearPeg, riserHidden } from './riser.ts'
import { point3, reference } from './pcie.ts'
import { rearScrewMoves } from './fasteners.ts'
import { gpuCards, gpuSeat, gpuTip } from './gpu-frames.ts'
import { expansionHidden, slotCovers } from './expansion.ts'
const X = [1, 0, 0],
  Z: Triple = [0, 0, 1]
const vec = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
// Older previews use true to select the mating face without a measured point.
function gpuAnchor(value: number[] | Vector3 | boolean | undefined) {
  const point = value instanceof T.Vector3 ? [value.x, value.y, value.z] : value
  if (point3(point)) return vec(...point)
}
const from = ([x = 0, y = 0, z = 0]: number[]) => vec(x, -y, z)
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/^(dimm|ddr5|ddr4)/, '')
    .replace(/[^a-z0-9]/g, '')
const axis = (x: number, y: number, z: number) => new T.Quaternion().setFromEuler(new T.Euler(x, y, z))
const basis = (a: T.Vector3, b: T.Vector3, c: T.Vector3) =>
  new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(a, b, c))
const quad = Math.PI / 2
// Shared by the WebGL assembly and the offline triangle survey.
export function rearMatrices(option?: RearOption) {
  const matrices = new Map<string, Matrix4>()
  for (const item of option?.moves || []) {
    const mat = new T.Matrix4().makeRotationZ((item.turns || 0) * quad).setPosition(...item.translation)
    for (const id of item.ids) matrices.set(id, mat)
  }
  return matrices
}
// A rail fixed to the chassis and the hardware on that rail need not
// travel together. Only the declared members inherit each rigid move.
export function caseMatrices(
  c?: Partial<Omit<CaseFit, 'riser'>> & { riser?: Pick<NonNullable<CaseFit['riser']>, 'moves'> },
  unplaced = new Set<string>(),
  withProfile = true,
) {
  const matrices = rearMatrices(c?.rear)
  const position = c?.powerMount
  const bank = [
    ...(unplaced.has('fan') ? [] : c?.fans || []),
    !unplaced.has('cooler') && c?.loop,
    !unplaced.has('gpu') && c?.gpuLoop,
  ]
  for (const move of [
    ...bank.flatMap((s) => (s && 'moves' in s && s.moves) || []),
    ...powerMoves(position),
    ...(c?.accessoryMoves || []),
    ...(!unplaced.has('board') ? c?.boardSlides?.filter((s) => s.offset > 0) || [] : []),
    ...(c?.riser?.moves || []),
    ...(!unplaced.has('board') ? (c?.posts && 'moves' in c.posts && c.posts.moves) || [] : []),
  ]) {
    const mat = hardwareTransform(move)
    for (const id of move.ids) matrices.set(id, mat)
  }
  for (const [id, move] of rearScrewMoves(c?.rearLocks, unplaced)) {
    const prev = matrices.get(id)
    const shift = new T.Matrix4().makeTranslation(...move)
    matrices.set(id, prev ? shift.multiply(prev) : shift)
  }
  // Mesh owners start in the physical GLB. Its root is first aligned by R.
  // Conjugate each physical pose into fit space, then apply movable rails,
  // locks and posts. Declared wiring zones and solids already include poses.
  if (withProfile && c?.activeProfile?.moves?.length) {
    const basis = profileBasis(c)
    const inverse = basis.clone().invert()
    for (const [id, pose] of profileMatrices(c)) {
      const move = basis.clone().multiply(pose).multiply(inverse)
      const adjustment = matrices.get(id)
      matrices.set(id, adjustment ? move.premultiply(adjustment) : move)
    }
  }
  return matrices
}
const metric = (center: Vector3, rot = axis(0, 0, 0), shift = vec(), size?: Triple, ref = false) => ({
  center,
  rot,
  shift,
  size,
  ref,
})
const added = (v: T.Vector3, x: number, y: number, z: number) => v.clone().add(vec(x, y, z))

// Older DDR5 packages retain the gold comb but omit edgeTurn. Identify the
// break between the 75 and 69 contacts in the *assembled* module frame.
// Its midpoint (±2.55) differs from the mechanical key centre (±1.425).
export function memoryEdgeTurn(
  edge: T.Object3D | undefined,
  bounds: T.Box3 | undefined,
  info?: Partial<Pick<MemoryInfo, 'type' | 'edgeTurn'>>,
) {
  if (info?.edgeTurn != null || !edge || !bounds || !MemoryType.is(info?.type, MemoryType.DDR5)) return
  if (Math.abs(bounds.getSize(vec()).x - 127.25) > 0.1) return
  const center = bounds.getCenter(vec()),
    point = vec()
  const gaps = [1, -1].map((sign) => ({ sign, radius: Infinity }))
  edge.traverse((mesh) => {
    const positions = mesh instanceof T.Mesh && (mesh.geometry as T.BufferGeometry).getAttribute('position')
    if (!positions) return
    for (let i = 0; i < positions.count; i++) {
      const x = point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld).x - center.x
      if (Math.abs(x) > 6) continue
      for (const gap of gaps) gap.radius = Math.min(gap.radius, Math.abs(x - gap.sign * 2.55))
    }
  })
  const [small, large] = gaps.sort((a, b) => a.radius - b.radius)
  if (small && large && small.radius < 0.45 && Math.abs(large.radius - 2.675) < 0.1)
    return large.sign < 0 ? 2 : 0
}

// Unregistered sockets from the common full-height fixture. The 5.1 mm
// card stop is measured from the base. The latch projects 12.167 mm above
// it and the single-ended latch shifts the centre of the bounding box.
function legacyMemorySeat(type: string | undefined, size: Triple, center: T.Vector3, along: T.Vector3) {
  const [width, length, height] = size
  const span = Math.max(width, length)
  if (MemoryType.is(type, MemoryType.DDR5) && Math.abs(height - 17.25) < 0.2) {
    if (Math.abs(span - 144.915) < 0.01) return center.setZ(5.1).addScaledVector(along, -0.3625)
    const overhang = 146.669 - span
    if (overhang >= -0.01 && overhang <= 1.15) {
      center.z += height / 2 - 12.167
      center.addScaledVector(along, Math.max(0, overhang / 2))
      // A metal sleeve adds width on one side of the single-latch body.
      if (overhang > 1 && Math.abs(Math.min(width, length) - 7.369) < 0.01)
        center.addScaledVector(along.clone().cross(vec(...Z)), 0.0405)
      return center
    }
  }
  return added(center, 0, 0, Math.max(0, height / 2 - 5))
}

export function boardFrame(
  asset: Pick<AssemblyAsset, 'data' | 'profile'>,
  info: Pick<BoardInfo, 'w' | 'h' | 'rules' | 'expansionSlots' | 'peg' | 'type'> & { socket?: string },
) {
  const components = asset.data?.components || [],
    node = (id?: string) => components.find((c) => c.id === id)
  const profile = asset.profile || {},
    pcb = node('PCB') || node('pcb')
  const w = info.w || 244,
    h = info.h || 305
  const frame = info.rules?.frame,
    body = pcb?.center || frame?.center || [418, 518, 0]
  const [px, py] = frame?.pixels || [750, 928]
  const s = pcb ? vec(1, 1, 1) : vec(w / px, h / py, w / px)
  const top = body[2] + (pcb?.size?.[2] || 0) * 0.5
  const q = axis(0, 0, (frame?.turns || 0) * quad)
  const flat: Triple = [body[0], body[1], top]
  const point = (a: number[]) => from(a).sub(from(flat)).multiply(s).applyQuaternion(q)
  const center = (c: ModelComponent) => point(c.center)
  const origin = point([
    (asset.data?.dimensions?.width || 800) / 2,
    (asset.data?.dimensions?.height || 987) / 2,
    0,
  ])
  const cpu = node(profile.targets?.cpu) || node('AM5') || node('LGA1851')
  const peg = node(profile.targets?.peg) || node('PCI_E1') || node('PCIEX16')
  const socketCenter = cpu ? added(center(cpu), 0, 0, cpu.size[2] / 2) : null
  const slotCenter = peg ? center(peg) : null
  // A latch or lever can extend past its socket. Prefer the actual edge seat
  // measured from the top left of the board over the centre of a mesh.
  function fixture(c: Pick<ModelComponent, 'id'> | undefined) {
    const at = c && frame?.seats?.[c.id]?.at
    if (!Array.isArray(at) || at.length !== 3 || !at.every(Number.isFinite)) return null
    return point([body[0] - w / 2 + at[0], body[1] - h / 2 + at[1], top + at[2]])
  }
  // Slots measured in the installed orientation have already gone through
  // the board rotation. Keep the native fixture transform for all other parts.
  const pciAt =
    frame?.pciSpace === 'installed' ? ([x, y, z]: Triple) => vec(x - w / 2, h / 2 - y, z) : undefined
  const primary = info.expansionSlots?.find((s) => s.primary)?.id || peg?.id || info.peg
  const pciSeat = primary ? frame?.seats?.[primary]?.at : undefined
  const pegSeat =
    primary && point3(pciSeat) ? (pciAt ? pciAt(pciSeat) : fixture({ id: primary })) : fixture(peg)
  // Ignore the overhang of the release arm at the right end of long slots.
  if (peg && slotCenter) slotCenter.x -= Math.max(0, (Math.max(peg.size[0], peg.size[1]) - 89) / 2)
  const memory = (name: string) => {
    const m =
      components.find((c) => /^(dimm|ddr5)/i.test(c.id) && norm(c.id) === norm(name)) ||
      components.find((c) => c.label?.replace(/^DIMM/, '').split(' ')[0] === name)
    if (m) {
      const seat = frame?.seats?.[name] || frame?.seats?.[m.id]
      const ax = seat?.axis
      const a = (
        Array.isArray(ax) && ax.length === 3 && ax.every(Number.isFinite) && !ax[2] && Math.hypot(...ax) > 0
          ? from(ax).normalize()
          : vec(...(m.size[0] > m.size[1] ? X : [0, -1, 0]))
      ).applyQuaternion(q)
      return metric(
        fixture({ id: name }) || fixture(m) || legacyMemorySeat(info.type, m.size, center(m), a),
        basis(a, vec(...Z), a.clone().cross(vec(...Z))),
      )
    }
    return null
  }
  const drive = (name: string, format?: number | string | null) => {
    const c = profile.drives?.find((d) => d.name === name)
    if (!c?.origin || !c.axis) return null
    const normal = from(c.normal || Z)
        .applyQuaternion(q)
        .normalize(),
      along = from(c.axis).applyQuaternion(q).normalize()
    // The M.2 card's edge is at +X. The mount is at the opposite end.
    const a = along.clone().negate(),
      b = normal.clone().cross(a)
    // The post follows the M.2 fixing pattern, not the measured length of
    // the heat spreader. Move in the original board frame before rotation.
    const length = isM2Size(format) ? Number(DriveSize.of(format)?.slice(2)) : null
    const parts = (table?: Record<number, string[]>) => {
      const ids = length && table?.[length]
      return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && id.length) : []
    }
    const posts = parts(c.moveByLength)
    const move =
      posts.length &&
      length != null &&
      c.postLength != null &&
      Number.isFinite(c.postLength) &&
      c.postLength > 0 &&
      c.postLength <= 110 &&
      c.postLength !== length
        ? {
            ids: posts,
            delta: from(c.axis)
              .normalize()
              .multiplyScalar(length - c.postLength)
              .toArray(),
          }
        : undefined
    return {
      ...metric(point(c.origin), basis(a, b, normal)),
      normal,
      cover: c.cover,
      coverParts: [...(c.coverParts || []), ...parts(c.hideByLength)],
      move,
    }
  }
  return {
    w,
    h,
    origin,
    q,
    s,
    point,
    slotCenter,
    pegSeat,
    pciAt,
    fixtureAt: (at: Triple) => point([body[0] - w / 2 + at[0], body[1] - h / 2 + at[1], top + at[2]]),
    socketCenter,
    socket: cpu,
    memory,
    drive,
    valid: !!pcb,
  }
}

// A slot centre is not always the screw axis. Accept the case's fitted
// axis only within its allowance and if it coincides with a single measured
// thread in this PSU drawing. A different model falls back to its PCB bounds.
function measuredThread(
  f: NonNullable<PsuMount['fasteners']> & { axes?: [number, number][]; maxAxisOffset?: number },
  index: number,
  psu: PsuInfo,
  asset: AssemblyAsset,
  center: T.Vector3,
) {
  const q = psu.screwChecks
  if (
    !q ||
    q.datum !== 'ac' ||
    !Array.isArray(q.holes) ||
    !/^[a-f0-9]{64}$/.test(q.sha256) ||
    asset.p?._bundle?.geometrySha256 !== q.sha256 ||
    f.diameter == null ||
    !f.thread ||
    f.thread !== q.thread ||
    ![q.maxAxisOffset, q.testedReach, q.diameter, q.radius].every(Number.isFinite) ||
    q.maxAxisOffset < 0 ||
    q.testedReach <= 0 ||
    Math.abs(q.diameter - f.diameter) > 1e-4 ||
    Math.abs(2 * q.radius - q.diameter) > 1e-4
  )
    return
  const point = f.points[index],
    uv = f.axes?.[index] || point
  if (!point || !Array.isArray(uv) || uv.length !== 2 || !uv.every(Number.isFinite)) return
  const allowance =
    f.maxAxisOffset != null && Number.isFinite(f.maxAxisOffset) && f.maxAxisOffset >= 0 ? f.maxAxisOffset : 0
  if (Math.hypot(uv[0] - point[0], uv[1] - point[1]) > allowance + 1e-6) return
  const unique = q.holes.filter(
    (h) =>
      h &&
      Number.isFinite(h.u) &&
      Number.isFinite(h.v) &&
      Math.hypot(uv[0] - h.u, uv[1] - h.v) <= q.maxAxisOffset + 1e-6,
  )
  if (unique.length !== 1) return
  const h = unique[0]!
  if (
    ![h.at, h.axis, h.contact].every((a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)) ||
    !Number.isFinite(h.clearance) ||
    h.clearance < 0 ||
    !h.part ||
    Math.hypot(h.axis[0] + 1, h.axis[1], h.axis[2]) > 1e-5 ||
    Math.abs(h.at[0] - center.x - psu.size[0] / 2) > 0.1 ||
    Math.hypot(h.at[1] - center.y - h.u, center.z - h.at[2] - h.v) > 0.01 ||
    Math.abs(h.at[0] - h.contact[0] - h.clearance) > 0.011 ||
    Math.hypot(h.at[1] - h.contact[1], h.at[2] - h.contact[2]) > q.radius + 0.01
  )
    return
  return { part: h.part, available: h.clearance, tested: q.testedReach, axis: uv, source: q.source }
}

// The case stores hole coordinates in the AC mounting plane (+u across
// the rear of the enclosure, +v towards the non-fan side). The PSU GLB
// points its inlet along +X. This relative geometry is invariant when
// the whole assembly turns or changes rails. A PCB box is a review hint,
// not a solid interference verdict: the board may have a clearance cut.
export function powerScrewDepth(fasteners: PsuMount['fasteners'], psu: PsuInfo, asset?: AssemblyAsset) {
  const f = fasteners,
    center = asset?.anchors?.center,
    data = asset?.data
  const d = data?.dimensions
  if (
    !f ||
    !Number.isFinite(f.length) ||
    !Number.isFinite(f.sheet) ||
    !(f.length > f.sheet) ||
    !(f.sheet > 0) ||
    !d ||
    d.width == null ||
    d.height == null ||
    f.diameter == null ||
    !Number.isFinite(f.diameter) ||
    !(f.diameter > 0) ||
    !Array.isArray(f.points) ||
    !f.points.length ||
    !center ||
    !psu?.size ||
    ![center.x, center.y, center.z, d?.width, d?.height, psu.size[0]].every(Number.isFinite)
  )
    return
  const round = (n: number) => Math.round(n * 1000) / 1000
  const reach = f.length - f.sheet
  const boards = (data?.components || []).filter(
    (p) =>
      p.kind === 'pcb' &&
      [p.size, p.center].every((a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)),
  )
  if (!boards.length && !psu.screwChecks) return
  type Depth = { hole: number; part: string; available: number }
  type Measured = Depth & { tested: number; axis: [number, number]; source: string }
  type ScrewCheck = { overlap: number } & (
    (Measured & { basis: 'contact' | 'length' }) | (Depth & { basis?: undefined })
  )
  const checks: ScrewCheck[] = [],
    measured: Measured[] = []
  for (const [index, point] of f.points.slice(0, 12).entries()) {
    if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) continue
    const registration = measuredThread(f, index, psu, asset, center)
    if (registration) {
      const record = { ...registration, hole: index + 1 }
      measured.push(record)
      const overlap = round(reach - registration.available)
      if (overlap >= 0 || reach > registration.tested + 1e-6)
        checks.push({ ...record, overlap: Math.max(0, overlap), basis: overlap >= 0 ? 'contact' : 'length' })
      continue
    }
    const [u, v] = point
    for (const p of boards) {
      const [x, y, z] = p.center
      const [depth, width, height] = p.size
      const dy = Math.max(0, Math.abs(d.height / 2 - y - center.y - u) - width / 2)
      const dz = Math.max(0, Math.abs(z - center.z + v) - height / 2)
      if (Math.hypot(dy, dz) > f.diameter / 2) continue
      const room = psu.size[0] / 2 - (x - d.width / 2 - center.x + depth / 2)
      if (room + depth < 0 || room >= reach - 1e-4) continue
      checks.push({ hole: index + 1, part: p.id, available: round(room), overlap: round(reach - room) })
    }
  }
  return {
    length: f.length,
    diameter: f.diameter,
    sheet: f.sheet,
    reach: round(reach),
    checks,
    ...(measured.length ? { measured } : {}),
  }
}

// Workshop GLBs made before bodyCenter was added place the individual
// owners at a shared design origin. The compact mesh bakes this transform.
// There, recover it from the folded shell, never from the switch or cord.
export function powerDatum(
  info: Partial<Pick<PsuInfo, 'bodyCenter' | 'size'>> | undefined,
  data?: ModelData,
  document?: {
    scene?: number
    scenes?: { nodes?: number[] }[]
    nodes?: { extras?: { partscopeId?: unknown }; translation?: number[] }[]
  },
): Triple | undefined {
  const valid = (v?: number[]): v is Triple => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
  if (!info) return
  if (valid(info.bodyCenter)) return info.bodyCenter
  if (!valid(info?.size) || !Array.isArray(data?.components)) return
  const [depth, height, width] = info.size
  if (
    data.dimensions?.width !== depth ||
    data.dimensions?.height !== width ||
    data.dimensions?.depth !== height
  )
    return
  const scene = document?.scenes?.[document?.scene ?? 0]
  const owners = scene?.nodes
    ?.map((k) => document?.nodes?.[k])
    .filter((n): n is NonNullable<typeof n> => !!n?.extras?.partscopeId)
  if (owners && owners.length > 2) {
    const shared = owners.find((o) => valid(o.translation))?.translation
    if (
      valid(shared) &&
      shared.every((x) => Math.abs(x) < 0.006) &&
      owners.filter((o) => o.translation?.every((x, i) => Math.abs(x - shared[i]!) < 1e-7)).length >=
        owners.length * 0.9
    )
      return map3(shared, (x) => +(1000 * x).toFixed(5))
  }
  const bases = data.components
    .filter(
      ({ size, center }) =>
        valid(size) &&
        valid(center) &&
        Math.abs(size[0] - depth) < 0.32 &&
        Math.abs(size[1] - width) < 0.32 &&
        size[2] < height * 0.45 &&
        Math.abs(center[2] - size[2] / 2 + height / 2) < 0.5,
    )
    .map(({ size, center }): Triple => [
      center[0] - depth / 2,
      width / 2 - center[1],
      center[2] - size[2] / 2 + height / 2,
    ])
  if (!bases.length) {
    const fold = data.components.find(
      ({ size, center }) =>
        valid(size) &&
        valid(center) &&
        Math.abs(size[0] - depth) < 0.32 &&
        Math.abs(size[1] - width) < 0.32 &&
        size[2] > height * 0.9 &&
        Math.abs(center[2] + size[2] / 2 - height / 2) < 0.5,
    )
    if (fold)
      bases.push([
        fold.center[0] - depth / 2,
        width / 2 - fold.center[1],
        fold.center[2] + fold.size[2] / 2 - height / 2,
      ])
  }
  if (
    !bases.length ||
    bases.some((row) => row.some((x, i) => Math.abs(x - bases[0]![i]!) > 0.15 || Math.abs(x) > 6))
  )
    return
  return map3(bases[0]!, (x) => +x.toFixed(5))
}
// Shaft and clamp axes are independent of case fan assignments. The
// hydraulic ends stay in the radiator's frame when the pump is rotated.
function attachCoolingFans(result: Evaluation, plan: AssemblyPlan, assets: AssemblyAssets) {
  const swaps: FittedRotor[] = []
  for (const item of result.fit.rotors || []) {
    const { owner, site, choice, assetKey } = item
    const body = owner === 'gpu' ? plan.gpu?.find((p) => p.slot === 'gpu') : plan[owner]?.[0]
    if (
      item.reason ||
      !site ||
      !body?.shift ||
      !body.center ||
      !body.rot ||
      !assets[owner] ||
      (!item.off && !assets[assetKey])
    )
      continue
    const plate = result.fit.case?.[owner === 'gpu' ? 'gpuLoop' : 'loop']
    if (site.radiator && !plate) continue
    // Old/partial packages must not get a second impeller on the same shaft.
    const parts = assets[owner].parts
    if (parts && item.hide?.some((k) => !parts.has(k.toLowerCase()))) continue
    swaps.push(item)
    if (item.off || !item.hub) continue
    const local =
      site.radiator && plate ? basis(...map3(plate.fanAxes || plate.axes, (d) => vec(...d))) : body.rot
    const center = vec(...item.hub)
    if (site.radiator && plate) {
      const origin = result.v[owner]?.radiator?.at
      if (!origin) continue
      center
        .sub(vec(...origin))
        .applyQuaternion(local)
        .add(vec(...(plate.fanAt || plate.at)))
    } else center.applyQuaternion(local).add(body.center)
    const rot = local.clone().multiply(rotorQuaternion(item))
    const shift = body.shift.clone().addScaledVector(vec(...site.into).applyQuaternion(local), 75)
    ;(plan.fan ??= []).push({
      ...metric(center, rot, shift),
      assetKey,
      slot: owner + '/' + site.id,
      host: owner,
      info: item.info,
      bare: !!choice.bare,
      finish: choice.finish,
      removedKeys: item.removedKeys,
      quarter: choice.quarter,
      exhaust: item.outward,
    })
  }
  return swaps
}
// A chassis kit may replace the stock grille of a particular power supply.
// A shared owner name on an unrelated PSU is never enough to remove it.
export function removableSupplyParts(
  h: { mounts?: { psu: Pick<PsuMount, 'removeParts'> } } | null,
  id: string | undefined,
  components: Pick<ModelComponent, 'id' | 'kind'>[] = [],
) {
  const option = h?.mounts?.psu?.removeParts?.find((p) => p.model === id)
  if (!option || !Array.isArray(components)) return []
  const parts = components.filter((p) => option.ids.includes(p.id))
  if (!parts.some((p) => p.kind === 'guard' || p.kind === 'cover')) return []
  return parts.filter((p) => ['guard', 'cover', 'mount'].includes(p.kind ?? '')).map((p) => p.id)
}

export function plan(
  result: Evaluation,
  assets: AssemblyAssets,
  config: BuildConfig,
): AssemblyLayout &
  Required<Pick<AssemblyLayout, 'standby' | 'swaps' | 'boardMoves' | 'dims' | 'riserParts'>> {
  const { v, rows, fit, unplaced } = result
  const b = assets.board && v.board && !unplaced.has('board') ? boardFrame(assets.board, v.board) : null
  const plan: AssemblyPlan = {},
    hidden = new Set<string>(),
    boardMoves: NonNullable<AssemblyLayout['boardMoves']> = [],
    standby: string[] = [],
    dims: NonNullable<AssemblyLayout['dims']> = []
  const allowed = (k: HardwareRole) => v[k] && !unplaced.has(k)
  const isSmall = rows.chassis?.id === 'nr200'
  const h = v.chassis && !unplaced.has('chassis') ? v.chassis : null
  const shell: Triple =
    h?.size ||
    (allowed('gpu') && v.gpu?.rad
      ? [503, 509, 240]
      : [Math.max(410, b ? b.w + 92 : 0), Math.max(460, b ? b.h + 129 : 0), 220])
  const [L, H, D] = shell,
    w = b?.w || v.board?.w || 244,
    ht = b?.h || v.board?.h || 305
  const left = -L / 2 + (h && isSmall ? 9 : 20),
    top = H / 2 - (h && isSmall ? 34 : 55)
  const registered = fit.case
  const center = registered
    ? added(vec(...registered.origin), w / 2, -ht / 2, 0)
    : vec(left + w / 2, top - ht / 2, -D / 2 + (h && isSmall ? 16 : 34))
  const pos = (a: T.Vector3 | null | undefined, x = 0, y = 0, z = 0) => {
    if (!a) throw new Error('Missing placement origin')
    return added(a, x, y, z).add(center)
  }
  if (registered && h)
    plan.chassis = [metric(vec(), new T.Quaternion().setFromRotationMatrix(profileBasis(h)))]
  else if (h) dims.push({ id: 'chassis', size: shell, center: vec(), frame: true })
  if (b && v.board && assets.board) {
    plan.board = [{ ...metric(pos(b.origin), b.q, vec(0, 0, -56)), scale: b.s }]
    const optional = new Set((v.board.extensions || []).flatMap((e) => e.members))
    for (const id of assets.board?.data?.skill?.defaultHidden || []) if (!optional.has(id)) hidden.add(id)
    for (const ex of fit.expansion?.accessories || [])
      if (ex.omitted) for (const id of ex.members) hidden.add(id)
    if (fit.extension?.omitted ?? config.omitCard)
      for (const id of v.board.extension?.members || []) hidden.add(id)
    // A declared magnetic wiring cover is removed for the powered assembly.
    // Keep it on bare boards. Never clear a fixed obstacle or an unrelated part.
    if (v.psu && !unplaced.has('psu')) {
      for (const port of v.board.headers || []) {
        if (!port.powerCover || hidden.has(port.id) || port.dualPsuOnly) continue
        if (
          ![PowerPlug.EPS, PowerPlug.EPS8, PowerPlug.ATX, PowerPlug.ATX24].includes(
            PowerPlug.of(port.type) ?? '',
          )
        )
          continue
        const guard = assets.board.data?.components?.find((p) => p.id === port.powerCover)
        if (guard && (guard.kind === 'guard' || guard.kind === 'cover')) hidden.add(guard.id)
      }
    }
  }
  if (b?.socketCenter && v.board && assets.board && plan.board?.[0] && v.cpu && !unplaced.has('cpu')) {
    const q = b.q.clone().multiply(axis(0, 0, packageTurn(v.board))),
      loc = pos(b.socketCenter, 0, 0, packagePlanes(v.cpu) ? seatOffset(v.board, b.socket) : 0.12)
    if (assets.cpu) plan.cpu = [{ ...metric(loc, q, vec(0, 0, 75)), face: 'bottom' }]
    else if (!rows.cpu?.product) {
      const is1851 = CpuSocket.is(v.cpu.socket, CpuSocket.LGA1851)
      const size: Triple = CpuSocket.is(v.cpu.socket, CpuSocket.SP3)
        ? [75.4, 58.5, 5]
        : is1851
          ? [37.5, 45, 4]
          : [58, 78, 5]
      if (Math.abs(Math.sin(packageTurn(v.board))) > 0.5) [size[0], size[1]] = [size[1], size[0]]
      dims.push({ id: 'cpu', size, center: added(loc, 0, 0, size[2] / 2), shift: vec(0, 0, 75) })
    }
    if (plan.cpu) {
      const tabs = loadPlateSeat(
        v.board,
        v.cpu,
        rows.cpu?.product?.assembly?.hash,
        assets.board.data?.components,
      )
      if (tabs) plan.board[0].pressureTabs = tabs
    }
    if (plan.cpu || !rows.cpu?.product)
      for (const key of socketCovers(assets.board.data, assets.board.profile ?? {})) hidden.add(key)
  }
  if (b?.socketCenter && v.board && assets.board && plan.board?.[0] && v.cooler && !unplaced.has('cooler')) {
    if (assets.cooler && fit.removeILM) {
      const parts = retentionParts(v.board, assets.board.data?.components)
      if (parts.length) {
        for (const key of parts) hidden.add(key)
        delete plan.board[0].pressureTabs
      } else standby.push('原装压框无法单独拆卸，接触框安装位置待核')
    }
    if (assets.cooler && fit.removeSocketClips) {
      // Unbolt only the two stock mounting bars. The threaded AM5 backplate
      // and socket retention assembly stay on the board.
      for (const id of v.board.coolerClips ?? ['UPPER_CLIP', 'LOWER_CLIP', 'AM5_BRACKET_A', 'AM5_BRACKET_B'])
        hidden.add(id)
    }
    const size: Triple = [...v.cooler.size]
    if (config.singleFan && v.cooler.dual) size[0] = 127
    size[2] = fit.air ?? size[2]
    const offset = v.cooler.dual && !config.singleFan ? 12.5 : 0
    const seat = pos(
      b.socketCenter,
      0,
      0,
      registered || packagePlanes(v.cpu) ? topOffset(v.cpu, v.board, b.socket) : 6,
    )
    if (assets.cooler)
      plan.cooler = [
        {
          ...metric(seat, axis(0, 0, (v.cooler.turns || 0) * quad), vec(0, 0, 245)),
          face: 'contact',
          ...(point3(v.cooler.contact) ? { datum: vec(...v.cooler.contact) } : {}),
        },
      ]
    else if (!rows.cooler?.product)
      dims.push({
        id: 'cooler',
        size,
        center: pos(
          b.socketCenter,
          offset,
          0,
          size[2] / 2 + (registered || packagePlanes(v.cpu) ? topOffset(v.cpu, v.board, b.socket) : 6),
        ),
        shift: vec(0, 0, 245),
      })
  }
  if (b && v.memory && !unplaced.has('memory')) {
    const anchors = (fit.dimm || []).map(b.memory)
    if (!anchors.length || !anchors.every((m) => m != null)) standby.push('内存插法待定位')
    else if (v.memory.modules || v.memory.bridge) {
      if (assets.memory) {
        const kit = mountMemoryKit({
          info: v.memory,
          anchors,
          asset: assets.memory,
          fit,
          config,
          pos,
          standby,
          frame: b,
        })
        if (kit) {
          plan.memory = kit
          if (kit.some((m: Pose & { memoryBridge?: boolean }) => m.memoryBridge))
            for (const id of fit.memoryBridge?.removed || []) hidden.add(id)
        }
      }
    } else
      for (const [i, m] of anchors.entries()) {
        const shift = vec(0, 0, 87 + 30 * i)
        if (assets.memory)
          (plan.memory ??= []).push({
            ...metric(pos(m.center), memoryRotation(m.rot, v.memory, assets.memory.anchors?.edgeTurn), shift),
            face: 'edge',
          })
        else if (!rows.memory?.product)
          dims.push({
            id: 'memory',
            size: [133.35, v.memory.height, 3.5],
            rot: m.rot,
            center: pos(m.center, 0, 0, v.memory.height / 2),
            shift,
          })
      }
  }
  const child = mountExpansion({ plan, fit, assets, b, pos, standby, registered, unplaced })
  const unitList: MountedDrive[] =
    fit.storage?.units ||
    (['drive', 'second'] as const).map((role) => ({
      role,
      m2: fit[role],
      row: rows[role] ?? null,
      key: role,
      choice: { id: rows[role]?.id ?? role, key: role },
    }))
  for (const [i, unit] of unitList.entries()) {
    if (unit.m2?.slot?.gpu) continue
    const k = unit.role
    const hosted = child(unit, i)
    if (hosted) {
      if (hosted !== true) dims.push(hosted)
      continue
    }
    if (unit.place && registered && !unplaced.has('chassis')) {
      const { at, along, normal, owner } = unit.place
      if (!at || !along || !normal || !unit.dimensions || !unit.row) {
        standby.push(unit.label + ' · 缺少装配基准')
        continue
      }
      const [width, depth, height] = unit.dimensions
      const n = vec(...normal),
        x = vec(...along),
        rot = basis(x, n.clone().cross(x), n)
      const assetKey = k === 'second' ? 'disk@' + unit.key : k
      const measured = assets[assetKey]?.size
      const h = measured && measured.z > 0 ? measured.z : height
      const center = vec(...at).addScaledVector(n, h / 2),
        shift = n.clone().multiplyScalar(92 + i * 16)
      if (measured && measured.x > 0 && Math.abs(width - measured.x) < 0.1)
        center.addScaledVector(x, (width - measured.x) / 2)
      const place = {
        ...metric(center, rot, shift),
        assetKey,
        owner,
        slot: unit.key,
        location: unit.position,
      }
      if (unit.row.product) (plan[k] ??= []).push(place)
      else dims.push({ id: k, ...place, size: [width, depth, height] })
      continue
    }
    if (!unit.m2 || !b || unplaced.has('board') || unplaced.has(k)) continue
    const socket = b.drive(unit.m2.slot.name, unit.row?.info?.format ?? v[k]?.format)
    if (!socket) standby.push(unit.m2.slot.name + ' 无三维定位')
    else {
      if (socket.cover) hidden.add(socket.cover)
      for (const id of socket.coverParts || []) hidden.add(id)
      if (socket.move) boardMoves.push(socket.move)
      ;(plan[k] ??= []).push({
        ...metric(pos(socket.center), socket.rot, socket.normal.clone().multiplyScalar(45 + 38 * i)),
        face: 'plug',
        slot: unit.key,
        location: unit.m2.slot.name,
        ...(k === 'second' && unit.key ? { assetKey: 'disk@' + unit.key } : {}),
      })
    }
  }
  const riser = registered?.riser
  const rear = registered?.rearDirect || (!h && rearPeg(v.board))
  const gpuSeats: GpuPose[] = []
  for (const card of gpuCards(result)) {
    const { key, info, assetKey, bank, location, first, span } = card
    const state = registered?.gpus?.find((q) => q.key === key)
    if (!b || !v.board || !info || card.place === false || unplaced.has(assetKey)) continue
    const socket = bank === 'riser' ? riser : bank === 'rear' ? rear : null
    const asset = assets[assetKey]
    const seated = gpuSeat(v.board, card)
    const point =
      seated &&
      (b.pciAt || b.fixtureAt)(
        card.socket?.seat?.at || v.board.rules?.frame.seats?.[location ?? v.board.peg ?? '']?.at || seated.at,
      )
    const legacy = !location || card.socket?.primary || location === v.board.peg
    const peg = point || (legacy ? b.pegSeat : null)
    if (
      bank !== 'direct' ? !socket || !b.valid || (bank === 'rear' && !peg) : !peg && !(legacy && b.slotCenter)
    ) {
      if (location) standby.push(location + ' · 显卡安装基准缺失')
      continue
    }
    const lock = registered?.rearLocks?.[key]
    const bracket = state?.gpuBracket ?? card.bracket
    const meta = { assetKey, slot: key, location, first, span, bank, info, ...(bracket && { bracket }) }
    const rot =
      socket || seated
        ? basis(...map3((socket || seated)!.axes, (a) => vec(...a))).normalize()
        : axis(quad, 0, 0)
    const shift = socket
      ? (bank === 'rear' ? vec(0, 176, 0) : vec(0, 75, 156)).applyQuaternion(rot)
      : vec(0, -84, 131)
    const anchor = asset?.anchors?.pegTip
    const recorded = gpuAnchor(anchor)?.toArray() || info.edge?.tip
    const tip = gpuAnchor(gpuTip(card, socket ? info.edge?.tip : recorded))
    let seat: Vector3 | undefined
    if (socket) {
      seat =
        bank === 'rear'
          ? pos(peg).addScaledVector(vec(...socket.axes[1]), lock?.lift || 0)
          : vec(...(lock?.at || socket.at))
      if (bank === 'rear' && !registered) plan.board?.[0]?.shift?.set(0, 0, 0)
    } else if (peg) seat = pos(peg, 0, 0, lock?.lift ?? card.insertion?.lift ?? 0)
    const body = state?.gpu || (key === 'gpu' && registered?.gpu)
    if (card.row?.product) {
      if (socket && !tip) {
        standby.push((location || key) + ' · 显卡金手指末端待定位')
        continue
      }
      const exact = seat && (tip || anchor === true)
      const center = exact && seat ? seat : pos(peg || b.slotCenter, 0, 0, 2.1)
      const pose: GpuPose = {
        ...metric(center, rot, shift),
        ...meta,
        face: (socket && socket.face) || (exact ? 'pegTip' : 'peg'),
      }
      if (exact && tip) {
        pose.datum = tip
        pose.loopDatum = tip.toArray()
      } else if (!exact && key === 'gpu' && registered?.gpuLoop) {
        pose.loopDatum = gpuAnchor(asset?.anchors?.peg)?.toArray()
      }
      ;(plan.gpu ??= []).push(pose)
      if (asset) gpuSeats.push(meta)
      if (!registered && info.rad && asset?.fitLoop) {
        pose.roof = vec(-12, H / 2 - 5, 22)
        standby.push('显卡冷排仅作规格示意，未配准机箱安装孔')
      }
    } else if (info.size) {
      const [length, height, thickness] = info.size
      const mid = body
        ? vec(...body.min).lerp(vec(...body.max), 0.5)
        : seat
          ? vec(
              length / 2 - reference.keyToTipX - reference.keyToFace,
              height / 2,
              thickness / 2 - (socket ? 0 : 3.5),
            )
              .applyQuaternion(rot)
              .add(seat)
          : pos(b.slotCenter, length / 2 - 85, 3 - thickness / 2, 10 + height / 2)
      // Legacy direct proxies expose their dimensions in chassis axes.
      const standard = !socket && (!seated || seated.axes[0][0] > 0.99999)
      const proxy = standard
        ? metric(mid, new T.Quaternion(), shift, [length, thickness, height])
        : metric(mid, rot, shift, info.size)
      dims.push({ id: 'gpu', ...proxy, ...meta })
      gpuSeats.push(meta)
    }
    if (!registered && info.rad && h && !asset?.fitLoop)
      dims.push({ id: 'gpu', size: [360, 28, 120], center: vec(0, H / 2 - 18, 22), shift: vec(0, 66, 0) })
  }
  // A GPU's resolved frame includes any riser and rear fastener adjustment.
  for (const [i, unit] of unitList.entries()) if (unit.m2?.slot?.gpu) child(unit, i)
  if (
    v.support &&
    !unplaced.has('support') &&
    fit.support &&
    assets.support &&
    plan.gpu?.some((p) => p.slot === 'gpu')
  ) {
    plan.support = [
      {
        ...metric(vec(...fit.support.base), new T.Quaternion(), vec(0, -100, 100)),
        datum: vec(...v.support.base),
        moving: v.support.moving,
        lift: fit.support.delta,
      },
    ]
  }
  const boardCards = {
    accessories: fit.expansion?.accessories,
    gpu: gpuSeats,
    hostSocket: b && registered?.riser ? fit.expansion?.hostSocket : undefined,
    aic: plan.aic?.filter((item) => item.assetKey && assets[item.assetKey]),
  }
  for (const id of slotCovers(fit.expansion?.slots || [], boardCards)) hidden.add(id)
  if (v.psu && !unplaced.has('psu') && registered?.psu) {
    const { center, axes } = registered.psu
    const at = vec(...center),
      // A seat stores [inward depth, height axis, width axis]. Delivered
      // GLBs use [+X AC face, Y breadth, +Z fan]. Set the inlet upwards
      // and the fan towards the removable side, without mirroring a mesh.
      rot = assets.psu
        ? basis(vec(...axes[0]).negate(), vec(...axes[2]).negate(), vec(...axes[1]).negate())
        : basis(...map3(axes, (a) => vec(...a))),
      shift = vec(124, 78, 98)
    if (assets.psu) plan.psu = [metric(at, rot, shift)]
    else if (!rows.psu?.product) dims.push({ id: 'psu', size: v.psu.size, center: at, rot, shift })
  } else if (v.psu && !unplaced.has('psu')) {
    const [depth, height, width] = v.psu.size,
      small = h && isSmall
    const at = small
      ? vec(L / 2 - height / 2 - 26, H / 2 - depth / 2 - 38, -D / 2 + width / 2 + 9)
      : vec(-L / 2 + depth / 2 + 5, -H / 2 + height / 2 + 8, 4)
    const shift = vec(-44, -33, 64)
    if (assets.psu) plan.psu = [metric(at, basis(vec(-1), vec(0, 0, 1), vec(0, 1, 0)), shift)]
    else if (!rows.psu?.product)
      dims.push({ id: 'psu', size: small ? [height, depth, width] : v.psu.size, center: at, shift })
  }
  if (v.fan && !unplaced.has('fan') && registered) {
    for (const seat of registered.fans) {
      const center = vec(...(seat.hub || seat.center)),
        dir = vec(...seat.into),
        shift = seat.owner === 'cooler' ? vec(0, 0, 169) : dir.clone().multiplyScalar(-180)
      const info = seat.info || v.fan
      const rot = caseFanQuaternion(seat, info)
      if (seat.assetKey ? !seat.proxy : rows.fan?.product)
        (plan.fan ??= []).push({
          ...metric(center, rot, shift),
          owner: seat.owner,
          slot: seat.id,
          info,
          bare: seat.bare ?? config.bareFan,
          assetKey: seat.assetKey,
          exhaust: seat.exhaust,
          removedKeys: seat.removedKeys,
          quarter: seat.quarter,
          variant: seat.variant,
          insert: seat.insert,
          rpmOffset: seat.rpmOffset,
        })
      else dims.push({ id: 'fan', size: seat.extent, center: vec(...seat.center), shift, owner: seat.owner })
    }
  } else if (v.fan && !unplaced.has('fan') && h) {
    const r = v.fan.diameter / 2
    plan.fan = [
      isSmall
        ? metric(vec(-L / 2 + r + 12, H / 2 - 16, 4), axis(quad, 0, 0), vec(0, 85, 0))
        : metric(vec(-L / 2 + 17, top - r + 25, 21), axis(0, quad, 0), vec(-76, 0, 0)),
    ]
  }
  const swaps = attachCoolingFans(result, plan, assets)
  if (registered) {
    // Unseat from the component side. The board travels out of its standoffs,
    // not backwards through the perforated tray. Fans stay with their mount.
    const separation = (id: string, item: Pose) => {
      if (id === 'chassis') return
      // Front carriers and their disks leave on the guides, independently
      // of the motherboard's lateral lift off its standoffs.
      if (id === 'bay' || item.location?.startsWith('rack/') || item.location?.startsWith('case/')) return
      if (
        (id === 'gpu' && item.bank && item.bank !== 'direct') ||
        (item.host === 'gpu' && gpuSeats.some((p) => p.slot === 'gpu' && p.bank !== 'direct'))
      )
        return
      if (id === 'board') item.shift = vec(0, 0, 68)
      else if (id === 'fan' && item.owner && h?.groups?.sideBracket?.includes(item.owner))
        item.shift = vec(0, 0, 365)
      else if (item.shift) item.shift.z += 68
    }
    for (const [id, group] of Object.entries(plan))
      if (id !== 'accessories' && Array.isArray(group)) for (const item of group) separation(id, item)
    for (const item of dims) separation(item.id, item)
  }
  const riserParts = riserHidden(h, registered, gpuSeats.find((p) => p.bank === 'riser')?.span ?? 0)
  return {
    plan,
    swaps,
    hidden,
    boardMoves,
    psuHidden: plan.psu?.length ? removableSupplyParts(h, rows.psu?.id, assets.psu?.data?.components) : [],
    riserParts,
    expansionParts: expansionHidden(h, registered, plan, assets, v.gpu, dims),
    dims,
    standby,
    b,
    center,
    freeRoute: config.freeRoute === true,
    memorySeats: memoryMeasurements(result, b),
  }
}
