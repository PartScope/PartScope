import { map3 } from './axes.ts'
import type { Vector3 } from 'three'
import type { AssemblyLayout, ModelComponent } from './layout.ts'
import type { GpuInfo, PowerSocket } from './hardware.ts'
import type { GpuFeed } from './fit-state.ts'
import type {
  Evaluation,
  BuildConfig,
  ChassisInfo,
  BoardInfo,
  Wire,
  AssemblyAssets,
  ModelData,
  WireEnd,
  PowerEnd,
  WireRule,
  Pair,
  TerminalWire,
  SocketTools,
  ProposedWire,
  Triple,
  Pose,
  RoutingSpace,
  Barrier,
  AssemblyAsset,
  PsuMount,
  PowerGuide,
  HeaderPort,
  SignalHeader,
} from './types.ts'
import { coolerLightLines } from './front-io.ts'
import { SignalPlug, panelSignals, isFrontSignal } from './specs-signal.ts'
import { PowerPlug, gpu16Socket, atxBranch } from './specs-power.ts'
import { fanBounds } from './fan-pose.ts'
import { gpuShell, modelCoreDiameter, nativeStraight } from './conductors.ts'
import { installedStock } from './installed-ports.ts'
import { powerEnvelopes } from './power-bay.ts'
import { displayLeads } from './case-equipment.ts'
export { displayLeads }
import { compactPlugDepth } from './compact-routes.ts'
import { preferClearOutlet } from './routing-bank.ts'
import { bendLimits, preferredLeadRadius } from './flex.ts'
import { fastenerBounds } from './fasteners.ts'
import { chassisCircuits } from './chassis-leads.ts'
import { boardPowerOutlet, expansionLeads, sharedOutlet, twinOutlets } from './card-leads.ts'
import { gpuPlug, gpuPlugSize } from './gpu-plug.ts'
import { x16Size } from './pcie.ts'
import { gpuOutletLimit } from './riser.ts'
import { coolerCableZones, fanLeadLines } from './fan-leads.ts'
import { traySpace } from './tray-routes.ts'
import { storageHidden } from './storage.ts'
import { carrierBox } from './optical.ts'
// The assembly solver sees only real mounting frames, end fittings and
// stationary envelopes. All coordinates passed to it are world millimetres.
import { Vector3 as V, Matrix4, Quaternion, Box3 } from 'three'
import { casePatterns } from './route-patterns.ts'
import { fitToWorld } from './case-profiles.ts'
import { normalGravity } from './hose-gravity.ts'
import { parkedHardware } from './case-fit.ts'
import { caseMatrices } from './placement.ts'
import { portBounds, replacedFans } from './liquid.ts'

const xyz = (p: unknown): p is Triple => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
const v = (p: number[]) => new V(...p)
const box = (center: Triple, size: Triple, label?: string) => ({
  label,
  min: map3(center, (a, i) => a - size[i]! / 2),
  max: map3(center, (a, i) => a + size[i]! / 2),
})
function extent(size: Triple, q: Quaternion) {
  const x = new V(size[0], 0, 0).applyQuaternion(q),
    y = new V(0, size[1], 0).applyQuaternion(q),
    z = new V(0, 0, size[2]).applyQuaternion(q)
  return map3(['x', 'y', 'z'] as const, (i) => Math.abs(x[i]) + Math.abs(y[i]) + Math.abs(z[i]))
}
function localPorts(data?: ModelData) {
  return data?.components?.filter((c) => xyz(c.center) && xyz(c.size) && c.size.every((q) => q > 0)) || []
}

type CardSeat = Omit<Pose, 'datum'> & { datum?: Vector3 | Triple }
function cardDatum(pose?: CardSeat) {
  if (xyz(pose?.loopDatum)) return pose.loopDatum
  return Array.isArray(pose?.datum) ? pose.datum : pose?.datum?.toArray()
}

// Graphics card bounds use the insertion tip. A rotated rear slot,
// riser or shifted lock therefore moves every local section together.
// Remote radiators and their flexible runs have their own transforms.
export function gpuCableBounds(info: GpuInfo | undefined, pose: Pose | undefined, hasCollars = false) {
  const data = info?.cableBounds,
    tip = info?.edge?.tip
  if (
    data?.version !== 1 ||
    data.frame?.base !== 'edge.tip' ||
    !xyz(tip) ||
    !xyz(data.frame.tip) ||
    data.frame.tip.some((v, i) => Math.abs(v - tip[i]!) > 0.001) ||
    !Array.isArray(data.boxes) ||
    !data.boxes.length ||
    data.boxes.length > 128 ||
    !pose?.center ||
    !pose?.rot
  )
    return
  const ref = cardDatum(pose)
  if (!xyz(ref)) return
  const origin = v(tip).sub(v(ref)).applyQuaternion(pose.rot).add(pose.center)
  const out: Barrier[] = []
  for (const b of data.boxes) {
    if (!xyz(b?.min) || !xyz(b.max) || b.max.some((q, i) => q <= b.min[i]!)) return
    if (hasCollars && String(b.owner).startsWith('card-port-')) continue
    const center = v(b.min).lerp(v(b.max), 0.5).applyQuaternion(pose.rot).add(origin)
    const size = extent(
      map3(b.max, (q, i) => q - b.min[i]!),
      pose.rot,
    )
    out.push(box(center.toArray(), size, '显卡'))
  }
  if (out.length) return out
}

// Placement uses the edge of the gold fingers, not the centre of the
// storage device. Use that very same transform for the keep-out volume,
// including a flipped drive behind a board or on an expansion carrier.
function m2Barriers(result: Evaluation, layout: AssemblyLayout, assets: AssemblyAssets) {
  const out: Barrier[] = []
  if (result.unplaced.has('board')) return out
  for (const unit of result.fit.storage?.units || []) {
    if (!unit.m2 || result.unplaced.has(unit.role)) continue
    const pose = layout.plan?.[unit.role]?.find((p) => p.slot === unit.key && p.face === 'plug')
    if (!pose?.rot || !pose.center?.isVector3) continue
    const key = pose.assetKey || unit.role
    if (result.unplaced.has(key)) continue
    const asset = assets[key]
    const spec = asset?.p?.assembly || unit.row?.product?.assembly
    const size = asset?.size?.isVector3 ? asset.size.toArray() : [spec?.width, spec?.height, spec?.depth]
    if (!xyz(size) || !size.every((n) => n > 0)) continue
    const { center, plug } = asset?.anchors || {}
    // A geometry-free preview only supplies the published envelope.
    // Single-sided stock is measured from the PCB (0.8 mm) centre plane.
    const offset =
      center?.isVector3 && plug?.isVector3
        ? center.clone().sub(plug)
        : new V(-size[0] / 2, 0, unit.row?.info?.single ? Math.max(0, (size[2] - 0.8) / 2) : 0)
    const at = offset.applyQuaternion(pose.rot).add(pose.center)
    out.push(box(at.toArray(), extent(size, pose.rot), 'M.2 · ' + (unit.label || pose.location || unit.key)))
  }
  return out
}

export function routingSpace(
  result: Evaluation,
  layout: AssemblyLayout,
  assets: AssemblyAssets = {},
  exclude?: string,
) {
  const { v: info, fit, unplaced } = result,
    c = fit.case,
    h = unplaced.has('chassis') ? null : info.chassis
  const obstacles: Barrier[] = []
  const add = (b: (Barrier & { id?: string }) | null | undefined, label?: string, host?: string) => {
    if (b && xyz(b.min) && xyz(b.max))
      obstacles.push({
        min: b.min,
        max: b.max,
        label: label || b.label,
        ...(host ? { host } : {}),
        ...(b.owner ? { owner: b.owner } : {}),
        ...(b.id ? { zoneId: b.id } : {}),
        ...(b.fanSeam ? { fanSeam: b.fanSeam } : {}),
        ...(b.fanSlot ? { fanSlot: b.fanSlot } : {}),
        ...(b.port ? { port: b.port } : {}),
      })
  }
  const size = h?.size
  const bounds = xyz(size) ? box(xyz(h?.center) ? h.center : [0, 0, 0], size) : null
  if (bounds && h?.sideInnerZ) {
    if (Number.isFinite(h.sideInnerZ.positive)) bounds.max[2] = h.sideInnerZ.positive
    if (Number.isFinite(h.sideInnerZ.negative)) bounds.min[2] = h.sideInnerZ.negative
  }
  // The outer dimension of an open rack ends at the feet or rails. Its
  // component side has no panel. Bound the search by the assembly envelope
  // measured from the board while retaining physical rail obstacles.
  if (bounds && h?.openFrame === true && !Number.isFinite(h.sideInnerZ?.positive)) {
    const plane = h.mounts?.board?.at?.[2]
    if (plane != null && Number.isFinite(plane) && Number.isFinite(h.maxAir) && h.maxAir > 0)
      bounds.max[2] = Math.max(bounds.max[2], plane + h.maxAir)
  }
  const space: RoutingSpace = { obstacles, bounds }
  if (h?.routing?.separateWires === true) space.separateWires = true
  // The profile already describes geometry in solver coordinates. Gravity
  // alone follows the physical shell, independently of the viewer camera.
  if (h?.activeProfile || h?.profiles)
    space.gravity = map3(
      new V(0, -1, 0).transformDirection(fitToWorld(h).invert()).multiplyScalar(normalGravity).toArray(),
      (n) => (Math.abs(n) < 1e-10 ? 0 : n),
    )
  if (
    bounds &&
    h?.openFrame &&
    size &&
    h.rearHoseSpace &&
    xyz(h.rearHoseSpace.floorPoint) &&
    !Number.isFinite(h.sideInnerZ?.negative)
  ) {
    // The back of an open radiator bracket is not a side panel. Preserve
    // the wire dressing envelope, and clip hoses against the actual desk.
    const up = new V(...(space.gravity || [0, -1, 0])).normalize().negate()
    const level = up.dot(new V(...h.rearHoseSpace.floorPoint))
    const min: Triple = [...bounds.min]
    min[2] = up.z > 0.999999 ? level : min[2] - size[2]
    space.hoseBounds = { min, max: [...bounds.max], floor: { normal: up.toArray(), level } }
  }
  if (!c || unplaced.has('chassis')) return space
  const mountedGPU = !unplaced.has('gpu') && !unplaced.has('board')
  if (mountedGPU && c.gpus?.some((g) => g.key === 'gpu' && g.bank === 'riser')) space.gpuOnRiser = true
  if (exclude !== 'gpu' && mountedGPU) {
    const sections = gpuCableBounds(
      info.gpu,
      layout.plan?.gpu?.find((p) => (p.assetKey || 'gpu') === 'gpu'),
      !!c.gpuLoop?.ports?.length,
    )
    if (sections) for (const section of sections) add(section, undefined, 'gpu')
    else add(c.gpu, '显卡', 'gpu')
  }
  for (const card of c.gpus || []) {
    if (
      card.key === 'gpu' ||
      unplaced.has(card.assetKey) ||
      unplaced.has('board') ||
      exclude === card.assetKey
    )
      continue
    const pose = layout.plan?.gpu?.find((p) => p.assetKey === card.assetKey)
    const sections = gpuCableBounds(pose?.info, pose)
    if (sections) for (const section of sections) add(section, undefined, card.assetKey)
    else if (card.gpu) add(card.gpu, '显卡', card.assetKey)
  }
  if (mountedGPU && c.gpuLoop) {
    obstacles.push(...fastenerBounds(c.gpuLoop.fixture))
    for (const s of c.gpuLoop.solids) add(s, '显卡' + s.label)
    for (const p of c.gpuLoop.ports) for (const z of p.collar) obstacles.push(z)
    for (const h of waterLines(result, layout, {}, 'gpu')) {
      obstacles.push(...portBounds(h.from, h.fromAxis, h.inletCollar, h.fromOwner, '显卡水管压环'))
    }
  }
  if (fit.support) add(fit.support.box, '显卡支架', 'support')
  if (!unplaced.has('psu')) {
    const parts = powerEnvelopes(c.psu, info.psu)
    if (parts) for (const part of parts) add(part, '电源', 'psu')
    else add(c.psu?.box, '电源', 'psu')
  }
  if (!unplaced.has('fan')) for (const f of c.fans || []) add({ ...f.box, fanSlot: f.id }, f.label)
  if (!unplaced.has('cooler')) {
    obstacles.push(...fastenerBounds(c.loop?.fixture))
    for (const s of c.loop?.solids || []) add(s)
    for (const p of c.loop?.ports || []) for (const z of p.collar || []) obstacles.push(z)
    const collars = c.loop ? waterLines(result, layout, {}) : []
    for (const h of collars)
      obstacles.push(...portBounds(h.from, h.fromAxis, h.inletCollar, h.fromOwner, '冷头水管压环'))
    if (c.coolerZones?.length) {
      for (const z of coolerCableZones(result, layout)) {
        if (z.id?.startsWith('port-') && c.loop) {
          // The sleeve starts inside its own ferrule, never another run's.
          const end = collars.find(
            (h) =>
              h.from.every((v, i) => v >= z.min[i]! - 0.02 && v <= z.max[i]! + 0.02) &&
              (h.fromOwner === z.id ||
                h.fromAxis.some(
                  (v, i) =>
                    Math.abs(v) > 0.999 && Math.abs(h.from[i]! - (v > 0 ? z.max[i]! : z.min[i]!)) < 0.02,
                )),
          )
          // A fixed bearing surrounds the pivot, not the hose tip. Keep it solid
          // for hoses, neighbouring arms and cables even when its own elbow turns.
          const bearing = collars.find(
            (h) =>
              h.fromOwner === z.id &&
              h.swivel?.pivot.every((x, i) => x >= z.min[i]! - 0.02 && x <= z.max[i]! + 0.02),
          )
          obstacles.push({
            min: z.min,
            max: z.max,
            label: z.label,
            port: end?.fromOwner,
            ...(bearing && { bearing: bearing.fromOwner }),
          })
        } else add(z)
      }
    } else add(c.cooler, '散热器')
  }
  const drives = m2Barriers(result, layout, assets)
  for (const drive of drives) add(drive)
  for (const disk of fit.storage?.units || []) {
    const seat = disk.place
    if (!seat?.normal || !seat?.along || !seat?.at || !disk.dimensions || unplaced.has('chassis')) continue
    const n = v(seat.normal),
      x = v(seat.along),
      y = n.clone().cross(x)
    const size = map3(seat.at, (_, i) =>
      [x, y, n].reduce((total, t, j) => total + Math.abs(t.getComponent(i)) * disk.dimensions![j]!, 0),
    )
    add(
      box(
        v(seat.at)
          .addScaledVector(n, disk.dimensions[2] * 0.5)
          .toArray(),
        size,
        '硬盘 · ' + disk.label,
      ),
    )
  }
  const cards = unplaced.has('board') || unplaced.has('aic') ? [] : layout.plan?.aic || []
  for (const card of cards) {
    if (!card.rot || !card.center || !card.datum || !card.info) continue
    const transform = new Matrix4()
      .makeRotationFromQuaternion(card.rot)
      .setPosition(card.center)
      .multiply(new Matrix4().makeTranslation(...card.datum.clone().negate().toArray()))
    for (const p of [...(card.info.keepouts || []), ...(card.bracket ? [card.bracket] : [])]) {
      if (!xyz(p.min) || !xyz(p.max) || card.hide?.includes(p.id) || p.kind === 'intake') continue
      // A single render group may contain widely spaced surface-mount
      // parts. Prefer verified sub-volumes to filling the air between them.
      const { min, max, solids } = p
      const fine =
        Array.isArray(solids) &&
        solids.length &&
        solids.length <= 256 &&
        solids.every(
          (q) =>
            xyz(q?.min) &&
            xyz(q.max) &&
            q.min.every((x, i) => x < q.max[i]! && x >= min[i]! - 0.001 && q.max[i]! <= max[i]! + 0.001),
        )
      for (const solid of fine ? solids : [{ min, max }]) {
        const b = new Box3(v(solid.min), v(solid.max)).applyMatrix4(transform)
        add(
          { min: b.min.toArray(), max: b.max.toArray(), owner: 'aic/' + card.slot + '/' + p.id },
          '扩展卡 · ' + p.label,
        )
      }
    }
  }
  // An empty backplane still occupies its whole housing. The front datum
  // is not necessarily the GLB centre (e.g. protruding tray latches).
  for (const p of layout?.plan?.bay || []) {
    const rack = fit.storage?.adapters.find((a) => a.key === p.slot)
    if (!rack?.place || !rack.spec || rack.reason) continue
    add(carrierBox(rack.spec, rack.place), '光驱扩展 · ' + rack.label)
  }
  // The solid envelopes and their attached passages must agree about
  // which physical parts remain after fitting the board and expansion cards.
  if (h) {
    const hidden = parkedHardware(h, c.powerMount, !!layout?.plan?.psu?.length && !unplaced.has('psu'))
    for (const id of replacedFans(h, fit, unplaced)) hidden.add(id)
    for (const id of storageHidden(fit)) hidden.add(id)
    for (const id of layout?.riserParts || []) hidden.add(id)
    for (const id of layout?.expansionParts || []) hidden.add(id)
    if (!unplaced.has('board') && c.posts && 'hidden' in c.posts)
      for (const id of c.posts.hidden || []) hidden.add(id)
    if (c.removeSideBracket && !unplaced.has('cooler'))
      for (const k of h?.groups?.sideBracket || []) hidden.add(k)
    for (const seat of h?.mounts?.fans || []) {
      if (!seat.installed?.length || !seat.installedThickness || seat.installed.some((id) => hidden.has(id)))
        continue
      const t = seat.installedThickness
      add(
        box(
          map3(seat.at, (x, i) => x + t * 0.5 * seat.into[i]!),
          fanBounds(seat, undefined, seat.size, t),
          seat.label,
        ),
      )
    }
    // Replacing a display harness with routed wires does not remove the
    // installed fan. Only physical removals above disable its swept volume.
    for (const id of displayLeads(h)) hidden.add(id)
    if (Array.isArray(h?.keepouts) || h?.routing) {
      // Each profile already supplies fit-space solids and openings. Apply
      // only subsequent rail, mounting and accessory adjustments here.
      const moves = caseMatrices(c, unplaced, false)
      if (h.routing && !layout?.freeRoute) {
        space.tray = traySpace(h.routing, moves, hidden, layout.center)
        space.patterns = casePatterns(h.routing, c, moves, hidden)
      }
      // Keep the same cap as the chassis contract. The last envelopes often
      // describe the window lips, rear panels or removable rack fasteners.
      for (const base of (Array.isArray(h.keepouts) ? h.keepouts : []).slice(0, 1024)) {
        if (!base || !xyz(base.min) || !xyz(base.max) || hidden.has(base.owner)) continue
        const transform = moves.get(base.owner)
        if (!transform) {
          add(base)
          continue
        }
        const b = new Box3(v(base.min), v(base.max)).applyMatrix4(transform)
        add({ min: b.min.toArray(), max: b.max.toArray(), owner: base.owner }, base.label)
      }
    }
  }
  const frame = layout?.b
  if (frame?.valid && layout.center && !unplaced.has('board')) {
    // Guides come from the current mounting transform and populated slots.
    // The two cylindrical features only propose gaps. All original solids
    // remain in the obstacle list and every proposal is checked against it.
    const tower = layout.plan?.cooler?.[0]
    const stems = info.cooler?.cableStems
    if (tower?.rot && tower.center && !unplaced.has('cooler') && Array.isArray(stems) && stems.length <= 64) {
      const shift = info.cooler?.airFit?.local
      const posts: { id: string; low: Triple; high: Triple; radius: number }[] = []
      for (const stem of stems) {
        if (!xyz(stem?.low) || !xyz(stem.high) || !Number.isFinite(stem.radius) || stem.radius <= 0) continue
        const move = (p: number[]) => {
          const q = v(p)
          if (!stem.fixed && xyz(shift)) q.add(v(shift))
          return q.applyQuaternion(tower.rot!).add(tower.center!).toArray()
        }
        posts.push({ id: stem.id, low: move(stem.low), high: move(stem.high), radius: stem.radius })
      }
      if (posts.length) space.tower = { stems: posts, plates: [], barriers: [] }
    }
    const firstBoardPart = obstacles.length
    const point = (coords: number[]) => frame.point(coords).add(layout.center!).toArray()
    const parts = localPorts(assets.board?.data)
    const thickness = parts.find((p) => /^pcb$/i.test(p.id))?.size[2] ?? 2
    const rear = layout.center.z - thickness
    add(box([layout.center.x, layout.center.y, rear + thickness / 2], [frame.w, frame.h, thickness], '主板'))
    for (const part of parts) {
      if (layout.hidden.has(part.id) || part.kind === 'cable') continue
      if (/^(PCB|AM5|LGA\d+|SP\d+)$/i.test(part.id) || part.id === assets.board?.profile?.targets?.cpu)
        continue
      if (part.kind === 'accessory' || part.kind === 'tool' || part.fitHidden) continue
      const at = point(part.center),
        s = extent(part.size, frame.q)
      // The PCB datum is its component face. A rear socket, backplate
      // or guard can project into the same chamber as a rear-mounted GPU.
      // Use its actual extent, including for packages without a side tag.
      const behind = at[2] - s[2] * 0.5 < rear - 0.01
      if (!behind) {
        if (part.side === 'back' || s[2] < 3 || part.kind === 'cover') continue
        if (s[0] > frame.w * 0.9 && s[1] > frame.h * 0.9) continue
        if (at[2] + s[2] * 0.5 <= layout.center.z + 1) continue
      }
      const contours = info.board?.routingContours?.shapes?.[part.id]
        ? info.board.routingContours
        : assets.board?.data?.routingContours
      const tiles = contours?.version === 1 && contours.shapes?.[part.id]
      // Baked boxes are relative to the part centre, in right-handed GLB
      // millimetres. Discard the entire subdivision if a tile is malformed.
      if (
        Array.isArray(tiles) &&
        tiles.length > 0 &&
        tiles.length <= 16 &&
        tiles.every(
          (a) =>
            Array.isArray(a) &&
            a.length === 6 &&
            a.every(Number.isFinite) &&
            part.size.every(
              (length, i) =>
                a[i + 3]! > a[i]! && a[i]! >= -length * 0.5 - 0.02 && a[i + 3]! <= length * 0.5 + 0.02,
            ),
        )
      ) {
        for (const a of tiles) {
          const delta = map3(part.size, (_, i) => (a[i]! + a[i + 3]!) / 2)
          const shape = map3(part.size, (_, i) => a[i + 3]! - a[i]!)
          add(
            box(
              v(delta).applyQuaternion(frame.q).add(v(at)).toArray(),
              extent(shape, frame.q),
              part.label || part.id,
            ),
          )
        }
      } else add(box(at, s, part.label || part.id))
    }
    // A raised bridge occupies the space above the modules, including its
    // offset overhang. Leave the actual channel between the sticks open.
    if (!unplaced.has('memory')) for (const m of layout.plan?.memory || []) if (m.memoryBridge) add(m.box)
    // The catalog bounds describe a single module only on a single-stick
    // model. A paired kit includes its bridge and has its own bar dimensions.
    if (space.tower) space.tower.barriers = [...drives, ...obstacles.slice(firstBoardPart)]
    const single = !info.memory?.modules && !info.memory?.bridge
    const moduleSize = single
      ? result.rows?.memory?.product?.assembly || assets.memory?.data?.dimensions
      : undefined
    const edge = single
      ? assets.memory?.data?.components?.find((p) => /^(edge|contacts|interface)$/i.test(p.id))
      : undefined
    for (const [index, id] of (fit.dimm || []).entries()) {
      if (unplaced.has('memory') || !info.memory?.height) break
      const m = frame.memory(id)
      if (!m) continue
      const at = m.center.clone().add(layout.center!)
      const rot = layout.plan?.memory?.[index]?.rot || m.rot
      // On a single-sided stick the PCB need not bisect its overall depth.
      if (moduleSize?.width && xyz(edge?.center))
        at.add(v([moduleSize.width / 2 - edge.center[0], 0, -edge.center[2]]).applyQuaternion(rot))
      at.z += info.memory.height * 0.5
      const length = info.memory.length || moduleSize?.width || 133.35
      const depth = info.memory.thickness || moduleSize?.depth || 7
      const plate = box(at.toArray(), extent([length, info.memory.height, depth], rot), id)
      add(plate)
      if (space.tower) space.tower.plates.push(plate)
    }
  }
  return space
}

export function waterLines(
  result: Evaluation,
  layout: AssemblyLayout,
  config: BuildConfig,
  role: 'gpu' | 'cooler' = 'cooler',
) {
  const r = result.v[role]?.radiator,
    p = layout?.plan[role]?.[0],
    gpu = role === 'gpu'
  const pose = gpu ? result.fit.case?.gpuLoop : result.fit.case?.loop
  const datum = gpu ? cardDatum(p) : result.v.cooler?.contact
  if (
    !p?.rot ||
    !p.center ||
    !r ||
    !pose ||
    !xyz(datum) ||
    [role, 'chassis', 'board'].some((k) => result.unplaced?.has(k))
  )
    return []
  const at = (a: number[]) => v(a).sub(v(datum)).applyQuaternion(p.rot!).add(p.center!).toArray()
  const hoses = r.hoses ?? []
  return hoses.map((h, i) => ({
    ...h,
    ...pose.ports[i]!,
    bundle: hoses.length === 2 ? role + '-loop' : undefined,
    kind: gpu ? 'gpu-hose' : 'hose',
    family: gpu ? 'gpu-hose' : 'hose',
    ...(h.swivel &&
      xyz(h.swivel.pivot) &&
      xyz(h.swivel.axis) && {
        swivel: {
          ...h.swivel,
          pivot: at(h.swivel.pivot),
          axis: v(h.swivel.axis).applyQuaternion(p.rot!).normalize().toArray(),
        },
      }),
    from: at(h.from),
    fromAxis: v(h.fromAxis).applyQuaternion(p.rot!).normalize().toArray(),
    maxBendDegPer10: config.hoseBend ?? h.maxBendDegPer10,
    bendGrade: config.hoseBend ? 'manual' : h.bendGrade,
  }))
}

function wire(
  family: string,
  id: string,
  source: WireEnd,
  dest: WireEnd,
  rule: WireRule,
  angle?: number,
): TerminalWire {
  const a = source.at.clone().addScaledVector(source.axis, source.depth)
  const b = dest.at.clone().addScaledVector(dest.axis, dest.depth)
  const span = a.distanceTo(b)
  // An unmeasured lead is a length enquiry, not a claim that a bundled
  // cable reaches the socket. Show the required run and the plug allowances.
  const overall =
    rule.overallLength != null && Number.isFinite(rule.overallLength) && rule.overallLength > 0
      ? rule.overallLength
      : null
  const budget = overall
    ? Math.max(0, overall - source.depth - dest.depth)
    : rule.length != null && Number.isFinite(rule.length) && rule.length > 0
      ? rule.length
      : null
  const length = budget ?? span * 2.1 + Math.max(140, rule.radius * 24)
  return {
    id,
    kind: 'wire',
    family,
    cores: family === 'eps' ? 8 : family === 'gpu' ? 16 : family === 'pcie' ? 6 : undefined,
    ...(isFrontSignal(family) && dest.plug ? { termination: SignalPlug.of(family) } : {}),
    ...(family === 'eps' && dest.registered && dest.pins === 8 ? { termination: PowerPlug.EPS8 } : {}),
    radius: rule.radius,
    length,
    lengthMode: 'maximum',
    budget,
    overall,
    source: rule.source,
    maxBendDegPer10: angle ?? rule.maxBendDegPer10,
    minBendRadius: rule.minBendRadius,
    ...(rule.strandDiameter && !rule.boot && { strandDiameter: rule.strandDiameter }),
    bendGrade: angle ? 'manual' : rule.bendGrade,
    from: a.toArray(),
    to: b.toArray(),
    fromStraight: rule.fromStraight,
    toStraight: rule.toStraight,
    ...(rule.looseTail && { looseTail: true }),
    fromAxis: source.axis.toArray(),
    toAxis: dest.axis.toArray(),
    plugs: [source, dest]
      .filter((t): t is PowerEnd => !!t.plug && !!t.up)
      .map((t) => ({
        at: t.at.toArray(),
        axis: t.axis.toArray(),
        depth: t.depth,
        size: t.plug,
        ...(t.id ? { socketId: t.id } : {}),
        up: t.up.toArray(),
        ...(t.pitch ? { pitch: t.pitch } : {}),
        ...(t.keyed ? { keyed: true } : {}),
      })),
  }
}

// The fitted AC plug belongs to the chassis. The mating IEC inlet belongs
// to the PSU. Derive the rigid plug frame at the newly installed inlet;
// only the flexible sleeve is re-routed, never the connector solids.
function acFeed(psu: Pose, asset: AssemblyAsset, frame: PsuMount | undefined, angle?: number) {
  const ac = frame?.ac
  if (
    !ac ||
    ![ac.at, ac.axis, ac.plugAt, ac.plugAxis, ac.exit, ac.exitAxis, frame.across].every(xyz) ||
    typeof ac.plug !== 'string' ||
    !(ac.radius > 0)
  )
    return
  const data = asset.data
  if (
    !psu.rot ||
    !psu.center ||
    !asset.anchors?.center ||
    !data?.dimensions?.width ||
    !data.dimensions.height
  )
    return
  const dim = data.dimensions
  const iec = localPorts(data).find(
    (p) => p.kind === 'connector' && /\bC14\b/i.test(p.label || '') && p.center[0] > dim.width! * 0.6,
  )
  if (!iec) return
  const [depth, width] = [data.dimensions.width, data.dimensions.height]
  const at = new V(iec.center[0] + (iec.size[0] - depth) * 0.5, width * 0.5 - iec.center[1], iec.center[2])
    .sub(asset.anchors.center)
    .applyQuaternion(psu.rot)
    .add(psu.center)
  const x = v(ac.plugAxis).negate(),
    y = v(frame.across).negate()
  if (Math.abs(x.dot(y)) > 1e-4) return
  const home = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(x, y, new V().crossVectors(x, y)),
  )
  const q = psu.rot.clone().multiply(home.invert())
  const move = new Matrix4()
    .makeRotationFromQuaternion(q)
    .setPosition(at.sub(v(ac.plugAt).applyQuaternion(q)))
  const dest = { at: v(ac.exit).applyMatrix4(move), axis: v(ac.exitAxis).applyQuaternion(q), depth: 0 }
  const source = { at: v(ac.at), axis: v(ac.axis), depth: 0 }
  const line = wire(
    'ac',
    'AC · 机内延长线',
    source,
    dest,
    {
      radius: ac.radius,
      length: ac.length,
      minBendRadius: ac.minBendRadius,
      fromStraight: ac.radius * 1.5,
      toStraight: ac.radius * 1.5,
    },
    angle,
  )
  // A chassis-specific guide describes fixed passages and retainers.
  // The appliance coupler still follows the actual inlet, and the solver
  // checks the complete candidate against hardware and bending limits.
  if (ac.via?.length && ac.via.every(xyz)) line.hints = [{ label: '机箱交流线导向', points: ac.via }]
  return { ...line, terminal: { id: ac.plug, matrix: move.toArray() } }
}

// Registration is relative to the inserted edge, in the same frame as
// cableBounds. The opening is only a routing preference. It cannot move
// the power housing or exempt a wire from collisions with the card.
export function powerChannel(guide: PowerGuide | undefined, tip: number[] | undefined, seat?: CardSeat) {
  if (!seat?.center || !seat.rot) return
  const ref = cardDatum(seat)
  if (guide?.base !== 'edge.tip' || !xyz(tip) || !xyz(ref) || !xyz(guide.corner) || !xyz(guide.exit)) return
  const origin = v(tip).sub(v(ref)).applyQuaternion(seat.rot).add(seat.center)
  const world = (p: number[]) => v(p).applyQuaternion(seat.rot!).add(origin).toArray()
  return { corner: world(guide.corner), exit: world(guide.exit) }
}

function installedFeed(
  socket: PowerSocket | undefined,
  seat: CardSeat | undefined,
  h: ChassisInfo | undefined,
  hint?: GpuFeed,
  tip?: number[],
) {
  if (!seat?.rot || !seat.center) return
  const datum = cardDatum(seat)
  let offset: Vector3 | undefined
  if (xyz(socket?.offset) && socket.datum === seat.face) offset = v(socket.offset)
  else if (xyz(socket?.offset) && socket.datum === 'peg' && seat.face === 'pegTip')
    offset = v(socket.offset).add(new V(0, x16Size[1] / 2, 0))
  else if (xyz(socket?.at) && xyz(datum)) offset = v(socket.at).sub(v(datum))
  let at: Vector3, axis: Vector3
  if (offset && xyz(socket?.out)) {
    at = offset.applyQuaternion(seat.rot).add(seat.center)
    axis = v(socket.out).applyQuaternion(seat.rot)
    if (Math.abs(axis.length() - 1) > 0.001) return
  } else if (xyz(hint?.at) && xyz(hint.end)) {
    at = v(hint.at)
    axis = v(hint.end).sub(at)
  } else return
  if (!axis.lengthSq()) return
  axis.normalize()
  // In old drawings with no keying direction, carry the estimated latch
  // side with the card. World +Y can be parallel to a rear card's outlet.
  let up = xyz(socket?.up) ? v(socket.up).applyQuaternion(seat.rot) : xyz(hint?.up) ? v(hint.up) : null
  if (up && Math.abs(up.clone().normalize().dot(axis)) > 0.001) return
  const grade = up && offset ? socket?.grade : 'inferred'
  if (!up) {
    up = new V(0, 0, -1).applyQuaternion(seat.rot)
    if (Math.abs(up.dot(axis)) > 0.99) up.set(0, 1, 0).applyQuaternion(seat.rot)
  }
  up.addScaledVector(axis, -up.dot(axis))
  if (up.lengthSq() < 1e-8) return
  up.normalize()
  return {
    at,
    up,
    axis,
    grade,
    channel: powerChannel(socket?.guide, tip, seat),
    ...gpuOutletLimit(h, at.toArray(), axis.toArray()),
  }
}

const twoRowPlug = (pins: number): [number, number] => [(4.2 * pins) / 2 + 0.6, 10]

// Old assemblies locate the 12+4 housing without an explicit type or pin
// count. If present, both fields must agree with a 12+4 device input.
const acceptsGpu16 = (socket?: PowerSocket) =>
  (socket?.type == null || gpu16Socket(socket.type)) && (socket?.pins == null || socket.pins === 16)

// A role alone cannot convert an EPS plug into an ATX plug, or vice versa.
// A numbered end is accepted for its role only at the declared pin count.
function boardPowerType(type: string, pins: number) {
  const plug = PowerPlug.of(type)
  if (plug === PowerPlug.ATX24) return pins === 24 ? PowerPlug.ATX : undefined
  if (plug === PowerPlug.EPS8) return pins === 8 ? PowerPlug.EPS : undefined
  if (plug === PowerPlug.PCIE8) return pins === 8 ? PowerPlug.PCIE8 : undefined
  if (plug === PowerPlug.ATX || plug === PowerPlug.EPS) return plug
}

// A header can face the case wall, a board edge or the back of the tray.
// The registration uses PCB upper-left coordinates. Direction vectors must
// receive the same Y reflection as the origin, without any translation.
export function boardHeaders(layout: AssemblyLayout, board: BoardInfo | undefined, type: string) {
  const b = layout.b
  if (!b?.valid || !b.fixtureAt || !Array.isArray(board?.headers)) return []
  const direction = ([x, y, z]: Triple) => new V(x, -y, z).applyQuaternion(b.q).normalize()
  const headers: (PowerEnd & SignalHeader & HeaderPort & { minGpus?: number })[] = []
  const power = PowerPlug.has(
    [PowerPlug.ATX, PowerPlug.EPS, PowerPlug.ATX24, PowerPlug.EPS8, PowerPlug.PCIE8],
    type,
  )
  for (const h of board.headers) {
    if (h.dualPsuOnly) continue
    const matches = power
      ? PowerPlug.same(boardPowerType(h.type, h.pins), boardPowerType(type, h.pins))
      : SignalPlug.same(h.type, type)
    if (!matches || layout.hidden.has(h.id) || ![h.at, h.out, h.up].every(xyz)) continue
    const at = b.fixtureAt(h.at).add(layout.center!),
      axis = direction(h.out),
      up = direction(h.up)
    if (!axis.lengthSq() || !up.lengthSq() || Math.abs(axis.dot(up)) > 0.001) continue
    const rows = power ? 2 : 1
    const plug: Pair = rows === 2 ? twoRowPlug(h.pins) : [10.5, 5.1]
    headers.push({
      id: h.id,
      registered: true,
      at,
      axis,
      up,
      plug,
      depth: rows === 2 ? 16 : 9,
      pins: h.pins,
      amps: h.amps,
      volts: h.volts,
      pitch: h.pitch,
      ...(xyz(h.seat) ? { seat: b.fixtureAt(h.seat).add(layout.center!) } : {}),
      usage: h.usage,
      sharedControl: h.sharedControl,
      defaultSpeed: h.defaultSpeed,
      ...(h.minGpus != null && { minGpus: h.minGpus }),
    })
  }
  return headers
}

// A header assignment is specific to the current build. Spare caps and
// fixed heatsinks are retained, including when a fan moves to a hub.
export function headerCovers(
  board: { headers?: { id: string; hide?: string[] }[] } | undefined,
  components: Pick<ModelComponent, 'id' | 'kind'>[] | undefined,
  lines: (Partial<Pick<Wire, 'header' | 'unavailable' | 'control'>> & { hub?: string | boolean })[],
) {
  const candidates = board?.headers?.filter((p) => Array.isArray(p.hide) && p.hide.length)
  if (!candidates?.length || !Array.isArray(components)) return []
  const used = new Set(
    lines.filter((l) => l.header && !l.unavailable && (!l.hub || l.control)).map((l) => l.header),
  )
  const owners = new Set(candidates.filter((p) => used.has(p.id)).flatMap((p) => p.hide))
  return components
    .filter((p) => (p.kind === 'guard' || p.kind === 'cover') && owners.has(p.id))
    .map((p) => p.id)
}

// A repeated preview can reuse the same layout after a hub reassignment.
// Only undo caps this helper added so unrelated user selections survive.
export function syncHeaderCovers(layout: Pick<AssemblyLayout, 'hidden' | 'routedCaps'>, ids: string[]) {
  if (!layout.hidden) return
  for (const id of layout.routedCaps || []) layout.hidden.delete(id)
  const added = ids.filter((id) => !layout.hidden.has(id))
  for (const id of added) layout.hidden.add(id)
  if (added.length) layout.routedCaps = added
  else if (layout.routedCaps) delete layout.routedCaps
}

export function powerLines(
  result: Evaluation,
  layout: AssemblyLayout,
  assets: AssemblyAssets,
  config: BuildConfig,
  space?: RoutingSpace,
) {
  const { v: info, fit } = result,
    c = fit.case
  const plan = layout.plan,
    lines: ProposedWire[] = []
  const blocked = result.unplaced
  if (!c || blocked?.has('chassis')) return lines
  const psu = !blocked?.has('psu') && plan.psu?.[0],
    power = installedStock(info.psu, assets.psu?.data),
    lead = power?.gpuLead
  // Build every physical inlet first. Allocate modular ports once for the whole
  // assembly, including two or more copies of the same graphics board.
  const devices = [
    { key: 'gpu', info: info.gpu, hint: c.gpuFeed },
    ...(fit.expansion?.gpus || [])
      .filter((card) => card.place)
      .map((card) => ({
        key: 'gpu@' + card.key,
        info: card.row?.info,
        hint: c.gpus?.find((p) => p.key === card.key)?.gpuFeed,
      })),
  ]
  type Outlet = {
    input: ReturnType<typeof installedFeed>
    socket?: PowerSocket
    hint?: GpuFeed
    tilt?: number
    owner: string
  }
  const outlets16: Outlet[] = [],
    outlets8: Outlet[] = []
  for (const device of devices) {
    const card = device.info
    const pose = plan.gpu?.find((p) => (p.assetKey || 'gpu') === device.key)
    if (
      blocked?.has('board') ||
      blocked?.has(device.key) ||
      (!pose && !(layout.dims || []).some((p) => p.id === device.key))
    )
      continue
    const feeds = card?.powerSockets?.length ? card.powerSockets : [card?.powerSocket]
    const count8 =
      card?.gpu8 ?? (PowerPlug.is(feeds[0]?.type, PowerPlug.PCIE8) && feeds[0]?.pins === 8 ? 1 : 0)
    const count16 = card?.gpu16 ?? (device.key === 'gpu' && devices.length === 1 ? fit.gpuCable?.demand : 0)
    for (const [count, list] of [
      [count8, outlets8],
      [count16, outlets16],
    ] as const) {
      if (count == null || !Number.isInteger(count)) continue
      for (let i = 0; i < Math.min(4, count); i++) {
        const socket = feeds[i],
          hint = i ? undefined : device.hint
        const input = installedFeed(socket, pose, info.chassis, hint, card?.edge?.tip)
        const tilt =
          xyz(socket?.out) && input && input.grade !== 'inferred'
            ? (Math.acos(Math.min(1, Math.abs(v(socket.out).normalize().y))) * 180) / Math.PI
            : undefined
        list.push({ socket, input, hint, tilt, owner: device.key })
      }
    }
  }
  const requested = outlets16.length
  const gpuName = 'GPU · 12+4'
  const inputId = (name: string, count: number, i: number) => (count > 1 ? name + ' · ' + (i + 1) : name)
  // Mechanical port recognition for older packages. An unrecognised pair
  // must stay unattached. DC socket positions come from the assembled model;
  // these shape descriptors do not assert any modular pin compatibility.
  let sockets: SocketTools & { signalPorts: NonNullable<SocketTools['signalPorts']> } = {
    wire,
    signalPorts: Object.fromEntries(
      panelSignals.map((type) => [type, boardHeaders(layout, info.board, type)]),
    ),
  }
  const data = assets.psu?.data
  const size = data?.dimensions
  const board = localPorts(assets.board?.data).filter((p) => !layout.hidden.has(p.id) && p.side !== 'back')
  if (
    psu &&
    psu.rot &&
    psu.center &&
    data &&
    power &&
    assets.psu?.anchors?.center &&
    size?.width != null &&
    size.height != null &&
    Number.isFinite(size.width) &&
    Number.isFinite(size.height)
  ) {
    const base = info.chassis?.mounts?.psu
    const frame =
      base?.ac &&
      (!base.ac.mounts || base.ac.mounts.includes(c.powerMount?.id ?? '')) &&
      info.chassis &&
      !parkedHardware(info.chassis, c.powerMount, true).has(base.ac.plug)
        ? { ...base, across: c.powerMount?.across ?? base.across }
        : undefined
    const ac = acFeed(psu, assets.psu, frame, config.wireBend)
    if (ac) lines.push(ac)
    const outlets = power?.outlets
    const dc = localPorts(data).filter((p) => {
      if (!outlets) return p.kind === 'connector' && p.center[0] < size.width! * 0.3
      const o = outlets[p.id]
      return (
        xyz(o?.at) &&
        xyz(o.axis) &&
        xyz(o.up) &&
        Math.abs(Math.hypot(...o.axis) - 1) < 0.001 &&
        Math.abs(Math.hypot(...o.up) - 1) < 0.001 &&
        Math.abs(v(o.axis).dot(v(o.up))) < 0.001 &&
        o.depth > 0 &&
        o.depth <= 100 &&
        o.plug?.length === 2 &&
        Array.isArray(o.plug) &&
        o.plug.every((x) => x > 0 && x < 150)
      )
    })
    const occupied = new Set<string>()
    const origin = assets.psu.anchors.center,
      rotation = psu.rot,
      psuCenter = psu.center,
      depth = size.width,
      width = size.height
    function outlet(part: ModelComponent): PowerEnd {
      // The outlet datum is at the pin-row centre in the original GLB.
      // Reuse the body-centre transform, including for an offset L-shaped shell.
      const o = outlets?.[part.id]
      if (o)
        return {
          at: v(o.at).sub(origin).applyQuaternion(rotation).add(psuCenter),
          axis: v(o.axis).applyQuaternion(rotation),
          up: v(o.up).applyQuaternion(rotation),
          plug: o.plug,
          depth: o.depth,
          ...(o.pitch === 3 || o.pitch === 4.2 ? { pitch: o.pitch } : {}),
          id: part.id,
          keyed: gpu16Socket(o.role),
          registered: true,
        }
      const axis = new V(-1, 0, 0).applyQuaternion(rotation)
      const p = new V(
        part.center[0] - 0.5 * (part.size[0] + depth),
        0.5 * width - part.center[1],
        part.center[2],
      )
      const at = p.sub(origin).applyQuaternion(rotation).add(psuCenter)
      return {
        at,
        axis,
        depth: compactPlugDepth(part),
        plug: [part.size[1] * 0.94, part.size[2] * 0.88],
        up: new V(0, 0, 1).applyQuaternion(rotation),
      }
    }
    if (requested && power?.gpu16Ports === 1) {
      const supply = Math.min(requested, power.gpu16 ?? 1, power.gpu16Sockets ?? Infinity)
      const seen: V[] = []
      for (let i = 0; i < supply; i++) {
        const { input, socket: key, tilt, owner } = outlets16[i]!
        if (!input || !acceptsGpu16(key) || seen.some((p) => p.distanceTo(input.at) < 1)) continue
        const rule = power.gpuLeads?.[i] ?? lead
        const source = dc.find((t) => {
          if (occupied.has(t.id) || (rule?.part && t.id !== rule.part)) return false
          if (outlets) return gpu16Socket(outlets[t.id]?.role)
          // Older packages have no role map. Retain their exact owner or
          // a recognizable 12+4 marking on a physical modular connector.
          return !!rule?.part || /12v(hpwr|[-_ ]?2[x×]6)/i.test(t.label || t.name || '')
        })
        if (!source) continue
        const dest = {
          at: input.at,
          axis: input.axis,
          depth: 25,
          plug: [...gpuPlugSize] as Pair,
          up: input.up,
          keyed: input.grade !== 'inferred',
        }
        occupied.add(source.id)
        seen.push(input.at)
        const src = outlet(source)
        const housing =
          (source.id === 'gpu-hp' && data.hash === 'v-95255591457c4f') ||
          (['gpu-a', 'gpu-b'].includes(source.id) && data.hash === 'v-3e1b062e22b94b')
        const mating = housing
          ? {
              ...gpuPlug(src, { datum: 'housing', upSide: 'sense' }),
              plug: [...gpuPlugSize] as Pair,
              keyed: true,
            }
          : src
        const id = requested > 1 ? gpuName + ' · ' + (i + 1) : gpuName
        const native = nativeStraight(
          { radius: 5.4, fromStraight: 21, toStraight: 17, ...rule },
          mating.depth,
          dest.depth,
        )
        lines.push({
          ...(native.exitGuide && { exitGuide: native.exitGuide }),
          socketTilt: tilt,
          ...(input.channel ? { deviceGuide: input.channel } : {}),
          owner,
          datumGrade: input.grade,
          psuPort: source.id,
          ...(dest.keyed ? { termination: PowerPlug.GPU16 } : {}),
          ...wire('gpu', id, mating, dest, native, config.wireBend),
        })
      }
    }
    // A single keyed 12+4 input, fed by two independently occupied
    // modular ports. Never synthesize either socket on an unknown supply.
    if (power?.gpu16Ports === 2 && fit.gpuCable?.shared) {
      for (const [index, { socket, input: g, tilt: socketTilt, owner }] of outlets16.entries()) {
        if (!g || !xyz(socket?.up) || !acceptsGpu16(socket) || index >= (power.gpu16 ?? 1)) continue
        const pair = twinOutlets(
          data,
          dc.filter((p) => !occupied.has(p.id)),
          outlet,
          power,
        )
        if (!pair) continue
        const bundle = requested > 1 ? 'gpu-power-' + (index + 1) : 'gpu-power'
        const name = inputId(gpuName, requested, index)
        const along = g.up.clone().cross(g.axis).normalize()
        const sources = pair.ports.slice(-2).sort((a, b) => a.tail.clone().sub(b.tail).dot(along))
        for (const [i, { id, source }] of sources.entries()) {
          occupied.add(id)
          const dest = { ...g, at: g.at.clone().addScaledVector(along, i ? 4.5 : -4.5), depth: 25 }
          const branch = wire(
            'gpu',
            name + ' · ' + (i + 1),
            { ...source, pitch: source.pitch ?? 3 },
            dest,
            {
              radius: 3.55,
              fromStraight: 10,
              toStraight: pair.exitGuide
                ? Math.max(13, pair.exitGuide.mm + gpuShell(dest.depth) - dest.depth)
                : 13,
              overallLength: pair.length,
              source: pair.source,
            },
            config.wireBend,
          )
          lines.push({
            ...branch,
            ...(pair.exitGuide && { exitGuide: pair.exitGuide }),
            ...(i === 0 ? { angledReferences: pair.angledReferences } : {}),
            cores: 8,
            bundle,
            owner,
            termination: PowerPlug.GPU_TWIN,
            socketTilt,
            psuPort: id,
            datumGrade: g.grade,
            ...(g.channel ? { deviceGuide: g.channel } : {}),
            commonPlug: {
              id: bundle,
              pins: 16,
              keyed: true,
              at: g.at.toArray(),
              axis: g.axis.toArray(),
              up: g.up.toArray(),
              depth: dest.depth,
              size: [...gpuPlugSize],
            },
          })
        }
      }
    }
    if (layout.b?.valid && plan.board?.length && !blocked?.has('board')) {
      function inlet(p: ModelComponent | PowerEnd): PowerEnd {
        if ('registered' in p || !('center' in p)) return p
        const at = layout.b!.point(p.center).add(layout.center!)
        at.z += p.size[2] / 2 - 1
        return {
          at,
          axis: new V(0, 0, 1),
          depth: 16,
          plug: [Math.max(p.size[0], p.size[1]) * 0.97, Math.min(p.size[0], p.size[1]) * 0.92],
          up: (p.size[0] >= p.size[1] ? new V(0, 1, 0) : new V(1, 0, 0)).applyQuaternion(layout.b!.q),
        }
      }
      // Legacy fallback is limited to upright receptacles with a matching body.
      const registered = new Set(
        Array.isArray(info.board?.headers) ? info.board.headers.map((h) => h.id) : [],
      )
      const upright = board.filter(
        (p) =>
          !registered.has(p.id) &&
          /立式|直立|垂直|top.?entry/i.test(p.label + ' ' + p.detail) &&
          p.size[2] > 9,
      )
      const epsPorts = boardHeaders(layout, info.board, PowerPlug.EPS)
      const eps = epsPorts.length
        ? epsPorts.filter((p) => p.pins === 8)
        : upright.filter(
            (p) => /^(cpu_?pwr|eps|atx_?12v)\d*$/i.test(p.id) && /8\s*针|8\s*pin/i.test(p.label ?? ''),
          )
      const available = dc.filter(
        (p) =>
          !occupied.has(p.id) &&
          (outlets
            ? PowerPlug.has([PowerPlug.CPU_PCIE, PowerPlug.EPS, PowerPlug.EPS8], outlets[p.id]?.role)
            : /^(cpu|cpu-pcie|eps)-?\d+$/i.test(p.id) && /cpu|eps/i.test(p.label ?? '')),
      )
      const reserved = fit.gpuCable?.shared
        ? Math.min(requested, power.gpu16 ?? 1) * (fit.gpuCable.ports ?? 0)
        : 0
      const used = Math.max(0, reserved - occupied.size)
      if (used) for (const p of available.slice(-used)) occupied.add(p.id)
      const cpuLead = { radius: 3.7, fromStraight: 12, toStraight: 4, ...power?.cpuLead }
      const boardOutlet = (part: ModelComponent) => boardPowerOutlet(data, part, outlet(part))
      if (eps.length === 1 && !blocked?.has('fan')) {
        const boxes = (c.fans || []).map((f) => f.box).filter((b) => xyz(b?.min) && xyz(b.max))
        const bend = bendLimits({ ...cpuLead, maxBendDegPer10: config.wireBend ?? cpuLead.maxBendDegPer10 })
        preferClearOutlet(
          available,
          available.length - used,
          boardOutlet,
          inlet(eps[0]!).at,
          boxes,
          cpuLead,
          preferredLeadRadius(bend.radius),
        )
      }
      // On a floor mount, reach the furthest board socket with the
      // interchangeable CPU lead nearest the back tray. Other socket
      // families, including any GPU reservations, stay untouched.
      if (
        eps.length === 2 &&
        available.length - used >= 2 &&
        (power.eps ?? 0) >= 2 &&
        !layout.freeRoute &&
        info.chassis?.routing?.zones?.some((z) => z.role === 'channel' && z.at?.[2] < layout.center!.z)
      ) {
        const a = outlet(available[0]!),
          b = outlet(available[1]!)
        if (Math.abs(a.axis.x) > 0.999999 && a.axis.dot(b.axis) > 0.999999) {
          const dx = inlet(eps[0]!).at.clone().sub(inlet(eps[1]!).at).dot(a.axis)
          if (dx * (a.at.z - b.at.z) < -0.001) [available[0]!, available[1]!] = [available[1]!, available[0]!]
        }
      }
      for (let i = 0; i < Math.min(eps.length, available.length - used, power?.eps || 0); i++) {
        occupied.add(available[i]!.id)
        const lead = wire(
          'eps',
          'EPS · ' + eps[i]!.id,
          boardOutlet(available[i]!),
          inlet(eps[i]!),
          cpuLead,
          config.wireBend,
        )
        const outletBank = sharedOutlet(data, available[i]!, power)
        if (outletBank) Object.assign(lead, { outletBank, psuPort: available[i]!.id })
        lines.push(lead)
      }
      const atx =
        boardHeaders(layout, info.board, PowerPlug.ATX).find((p) => p.pins === 24) ||
        upright.find(
          (p) =>
            /^(atx_?pwr|atx|eatxpwr|atx_?24p)\d*$/i.test(p.id) && /24\s*针|24\s*pin/i.test(p.label ?? ''),
        )
      const halves = [18, 10].map((n) =>
        dc.find(
          (p) =>
            (!outlets || PowerPlug.is(outlets[p.id]?.role, PowerPlug.ATX)) &&
            new RegExp('^(mb|atx)-?' + n + '$', 'i').test(p.id),
        ),
      )
      // Compact supplies can have one keyed socket feeding the entire 20+4
      // harness. Require both the measured outlet and an explicit cable record.
      const lead = power?.boardLead ?? power?.atxLead
      const single =
        lead?.part &&
        dc.find(
          (p) =>
            p.id === lead.part &&
            PowerPlug.is(outlets?.[p.id]?.role, PowerPlug.ATX) &&
            !occupied.has(p.id) &&
            !halves.includes(p),
        )
      if (atx && single && !halves.some(Boolean)) {
        occupied.add(single.id)
        // The PSU-side pin count can differ from the 20+4 termination.
        // Keep a full collision envelope, but estimate bend and relief from
        // an individual insulated wire. No invented pin-to-pin mapping.
        const rule = atxBranch(power, 0)
        if (!lead.boot && !lead.minBendRadius && !lead.maxBendDegPer10) {
          const diameter = lead.strandDiameter ?? modelCoreDiameter(24)
          rule.strandDiameter = diameter
          rule.fromStraight = lead.fromStraight ?? 3 * diameter
          rule.toStraight = lead.toStraight ?? 3 * diameter
          if (!lead.strandDiameter) rule.bendGrade = 'inferred'
        }
        const link = wire('atx', 'ATX · 24 针', boardOutlet(single), inlet(atx), rule, config.wireBend)
        link.psuPort = single.id
        link.termination = PowerPlug.ATX24
        lines.push(link)
      } else if (atx && halves.every((p) => p != null)) {
        for (const port of halves) occupied.add(port.id)
        const plug = inlet(atx)
        const dir = plug.up.clone().cross(plug.axis).normalize()
        const first = boardOutlet(halves[0]!),
          last = boardOutlet(halves[1]!)
        const projected = first.at.clone().sub(last.at).dot(dir)
        if (projected < -0.01 || (Math.abs(projected) <= 0.01 && dir.x + dir.y + dir.z < 0)) dir.negate()
        // Two modular tails, one rigid 24-position plug. The sleeves meet
        // separate regions of the strain relief. No duplicate plug volumes.
        for (const [i, port] of [first, last].entries()) {
          const dest = {
            ...plug,
            plug: null,
            at: plug.at.clone().addScaledVector(dir, i ? -14.7 : 10.5),
          }
          const link = wire(
            'atx',
            'ATX · ' + (i ? '10' : '18') + ' 针分支',
            port,
            dest,
            atxBranch(power, i),
            config.wireBend,
          )
          link.termination = PowerPlug.ATX24
          if (port.registered) link.psuPort = port.id
          link.bundle = 'board-power'
          // Mechanical grouping only. The 18/10 tails share a 12-by-2
          // connector. No logical net or PSU pin assignment is implied.
          link.cores = i ? 10 : 18
          link.commonPlug = {
            id: atx.id,
            at: plug.at.toArray(),
            axis: plug.axis.toArray(),
            depth: plug.depth,
            size: plug.plug,
            up: plug.up.toArray(),
          }
          lines.push(link)
        }
      }
    }
    sockets = { ...sockets, dc, outlet, occupied }
  }
  // A reference card can register demand without any physical socket.
  // Allocate one independent cable for each physically located 6+2 input.
  if (outlets8.length && psu) {
    sockets.gpu8 = []
    for (const [i, { input, socket: key, owner }] of outlets8.entries()) {
      if (
        !input ||
        input.grade === 'inferred' ||
        !xyz(key?.up) ||
        (key.type != null && !PowerPlug.is(key.type, PowerPlug.PCIE8)) ||
        (key.pins != null && key.pins !== 8) ||
        sockets.gpu8.some((s) => s.dest.at.distanceTo(input.at) < 1)
      )
        continue
      sockets.gpu8.push({
        row: {
          kind: 'wire',
          family: 'gpu',
          owner,
          id: inputId('GPU · PCIe 8 针', outlets8.length, i),
          datumGrade: input.grade,
        },
        dest: { at: input.at, axis: input.axis, up: input.up, depth: 16, plug: twoRowPlug(8), keyed: true },
      })
    }
  }
  const gpuCount = devices.filter((d) => d.info && !blocked?.has(d.key)).length
  for (const header of boardHeaders(layout, info.board, PowerPlug.PCIE8)) {
    if (
      header.minGpus == null ||
      !Number.isInteger(header.minGpus) ||
      gpuCount < header.minGpus ||
      header.pins !== 8
    )
      continue
    ;(sockets.gpu8 ??= []).push({
      row: {
        kind: 'wire',
        family: 'pcie',
        id: '主板辅助供电 · ' + header.id,
        owner: 'board',
        port: header.id,
      },
      dest: { ...header, keyed: true },
    })
  }
  lines.push(...expansionLeads(result, layout, assets, config, sockets))
  const fans =
    layout.b?.valid || info.chassis?.fanHub || info.chassis?.mounts?.fans?.some((f) => f.installed?.length)
      ? fanLeadLines(
          result,
          layout,
          assets,
          config,
          boardHeaders(layout, info.board, SignalPlug.PWM),
          space ??
            (config?.routing?.targets || result.rows?.cooler?.id === 'noctua-nl-lc1-36'
              ? routingSpace(result, layout, assets)
              : undefined),
        )
      : []
  lines.push(
    ...fans,
    ...chassisCircuits(
      result,
      layout,
      assets,
      config,
      fans,
      boardHeaders(layout, info.board, SignalPlug.USB2),
      sockets,
    ),
  )
  lines.push(
    ...coolerLightLines(
      result,
      layout,
      assets,
      config,
      sockets.signalPorts,
      new Set(lines.map((l) => l.header).filter((h) => h != null)),
      sockets.wire,
    ),
  )
  // Missing connectors and multi-ended leads must remain visible in the
  // ledger. Never draw a single trunk from a guessed modular socket.
  const proxy = (id: string) => !blocked?.has(id) && layout.dims?.some((d) => d.id === id)
  if (psu || proxy('psu')) {
    for (const [i, port] of [...outlets16, ...outlets8].entries()) {
      const eight = i >= requested
      const id = eight
        ? inputId('GPU · PCIe 8 针', outlets8.length, i - requested)
        : inputId(gpuName, requested, i)
      const twin = !eight && power?.gpu16Ports === 2
      if (
        lines.some((line) => line.family === 'gpu' && (line.id === id || (twin && line.id === id + ' · 1')))
      )
        continue
      const reason = twin
        ? '电源端为双 8 针，尚未核实原装线两股线束的长度和出线位置'
        : '未配对所有显卡供电线的真实端口'
      // A legacy seat may register only the measured wall gap. It still
      // informs the ledger, without creating either endpoint of a wire.
      const clearance = Number.isFinite(port.input?.distance) ? port.input : port.hint
      const distance = clearance?.distance
      const detail =
        clearance && distance != null && Number.isFinite(distance)
          ? (clearance.boundary === 'extent' ? '。显卡接口至机箱外廓约 ' : '。显卡接口至侧板约 ') +
            Number(distance.toFixed(1)) +
            ' mm，需核对插头长度和出线方向'
          : ''
      lines.push({
        owner: port.owner,
        kind: 'wire',
        family: 'gpu',
        id,
        unassessed: true,
        missingPowerPort: !twin,
        unavailable: reason + detail,
      })
    }
  }
  // A board with a documented main receptacle still needs a route when its
  // mating axis is unknown or one of the two modular tails is unavailable.
  // Workstation boards with only a proprietary signal plug are different.
  if (psu && plan.board?.length && !blocked?.has('board') && !lines.some((l) => l.family === 'atx')) {
    const registered =
      Array.isArray(info.board?.headers) &&
      info.board.headers.some((h) => h?.pins === 24 && boardPowerType(h.type, h.pins) === PowerPlug.ATX)
    const expected = assets.board?.data?.components?.some(
      (p) =>
        /^(?:atx_?pwr|atx|eatxpwr|atx_?24p?)\d*$/i.test(p.id) &&
        /24[\s-]*(?:针|pins?|p\b)/i.test(p.label + ' ' + p.detail),
    )
    if (registered || expected)
      lines.push({
        kind: 'wire',
        family: 'atx',
        id: 'ATX · 24 针',
        unassessed: true,
        unavailable: '主板 24 针供电尚未定位完整，请核对插座朝向与电源端的模组口',
      })
  }
  if (psu && plan.board?.length && !blocked?.has('board') && info.board?.eps != null && info.board.eps > 0) {
    const count = lines.filter((line) => line.family === 'eps').length
    if (count < info.board.eps)
      lines.push({
        kind: 'wire',
        family: 'eps',
        id: 'EPS · 待核对',
        unassessed: true,
        unavailable:
          '主板登记 ' +
          info.board.eps +
          ' 个 CPU 供电口，当前可定位 ' +
          count +
          ' 路，请核对接口和模组口余量',
      })
  }
  const drives = fit.storage?.units.filter((u) => u.position && !u.m2) || []
  if (drives.length)
    lines.push({
      kind: 'wire',
      family: 'storage',
      id: '硬盘 · 数据与供电',
      missingDriveCount: drives.length,
      unassessed: true,
      unavailable:
        drives.length +
        ' 块独立硬盘已分配位置，接口需求见盘位清单。缺少完整插头和转接线几何，未计算线长与路径',
    })
  const caps = headerCovers(info.board, assets.board?.data?.components, lines)
  syncHeaderCovers(layout, caps)
  return lines
}
