import type {
  DrivePlacement,
  DriveInfo,
  AssemblyPlan,
  AssemblyAssets,
  BoardFrame,
  FitState,
  CaseFit,
  Triple,
  Pose,
  CardInfo,
  CardBracket,
} from './types.ts'
import type { MountedDrive } from './fit-state.ts'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { cardEdgeAt } from './expansion.ts'
const V = (a: number[]) => new Vector3(...a)
const finite = (a?: number[]): a is Triple => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const X: Triple = [1, 0, 0],
  Y: Triple = [0, 1, 0],
  Z: [number, number, number] = [0, 0, 1]
function xy(x: number[], y: number[]) {
  if (!finite(x) || !finite(y)) return
  const a = V(x).normalize(),
    b = V(y).normalize()
  if (Math.abs(a.dot(b)) > 0.0005 || a.lengthSq() < 0.9 || b.lengthSq() < 0.9) return
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(a, b, a.clone().cross(b))).normalize()
}
function xz(x?: number[], z?: number[]) {
  if (finite(x) && finite(z)) return xy(x, V(z).cross(V(x)).toArray())
}
function yz(y?: number[], z?: number[]) {
  if (finite(y) && finite(z)) return xy(V(y).cross(V(z)).toArray(), y)
}
function through(p: Pose & { datum: Vector3; rot: Quaternion; center: Vector3 }, at: number[]) {
  return V(at).sub(p.datum).applyQuaternion(p.rot).add(p.center)
}
// A bare backplane in the atlas and a front-mounted backplane in a case
// use the exact same drive-to-carrier transform, in millimetres.
export function trayPose(seat: DrivePlacement, d: DriveInfo) {
  if (!finite(seat?.at) || !finite(seat.normal) || !finite(seat.along)) return
  const rot = xz(seat.along, seat.normal)
  if (!rot) return
  if (seat.m2) return { center: V(seat.at), rot, shift: V(seat.normal).multiplyScalar(40) }
  const forward = V(seat.normal).cross(V(seat.along)).normalize()
  const travel =
    seat.travel != null && Number.isFinite(seat.travel) && seat.travel > 0 && seat.travel <= 500
      ? seat.travel
      : 128
  const shift = forward.multiplyScalar(-travel)
  if (seat.dock) {
    // Register the EDSFF terminal edge. The drive and cage need not use
    // the same longitudinal axis or the same definition of body length.
    const local = yz(d.dock?.out, d.dock?.up)
    if (!local || !finite(d.dock?.at) || !finite(seat.dock)) return
    return { datum: V(d.dock.at), center: V(seat.dock), rot: rot.multiply(local.invert()), shift }
  }
  if (!(d.height != null && Number.isFinite(d.height) && d.height > 0)) return
  return { center: V(seat.at).addScaledVector(V(seat.normal), d.height / 2), rot, shift }
}
// A front opening and a card-edge slot both mate two rigid coordinate
// frames. Work in the original GLB, even for a deliberately asymmetric part.
export function mountExpansion({
  plan,
  fit,
  assets,
  b,
  pos,
  standby,
  registered,
  unplaced,
}: {
  plan: AssemblyPlan
  fit: FitState
  assets: AssemblyAssets
  b?: BoardFrame | null
  pos: (a: Vector3 | null, x?: number, y?: number, z?: number) => Vector3
  standby: string[]
  registered?: CaseFit
  unplaced: Set<string>
}) {
  type Parent = Pose & { datum: Vector3; center: Vector3; rot: Quaternion; shift: Vector3; assetKey: string }
  const racks = new Map<string, Parent>(),
    cards = new Map<string, Parent>()
  if (registered && !unplaced.has('chassis'))
    for (const a of fit.storage?.adapters || []) {
      const info = a.spec?.row?.info,
        f = info?.face,
        seat = a.place
      if (!seat || !f || a.reason || !info || !seat.at || !seat.along || !seat.normal) continue
      const src = xz(f.along || X, f.normal || Z),
        dst = xz(seat.along, seat.normal)
      if (!src || !dst || !finite(f.at)) {
        standby.push(a.label + ' · 面板基准缺失')
        continue
      }
      const travel = info.depth != null && Number.isFinite(info.depth) ? Math.max(176, info.depth + 8) : 176
      const p = {
        center: V(seat.at),
        datum: V(f.at),
        rot: dst.multiply(src.invert()),
        shift: V(seat.along).cross(V(seat.normal)).normalize().multiplyScalar(travel),
        slot: a.key,
        location: a.slots?.join('+'),
        assetKey: 'bay@' + a.key,
        hide: [...(info.fitHidden || [])],
      }
      racks.set(a.key, p)
      ;(plan.bay ??= []).push(p)
    }
  if (b && !unplaced.has('board'))
    for (const card of fit.expansion?.cards || []) {
      if (!card.place || !card.socket?.seat || !card.row || !card.row.info.edge) continue
      const { id, mechanical, seat } = card.socket
      const e = card.row.info.edge,
        at = seat!.at
      const datum = cardEdgeAt(card.row.info, mechanical)
      const along = seat!.axis || X
      const src = xy(e.along || X, e.up || Y),
        dst = xy([along[0], -along[1], along[2]], Z)
      if (!src || !dst || !finite(datum)) {
        standby.push(id + ' · 卡边定位待核对')
        continue
      }
      const p: Parent & { hide: string[]; info?: CardInfo; bracket?: CardBracket | null } = {
        center: pos(
          (b.pciAt || b.fixtureAt)(at),
          0,
          0,
          registered?.rearLocks?.[card.key]?.lift ?? card.insertion?.lift ?? 0,
        ),
        datum: V(datum),
        rot: (b.pciAt ? new Quaternion() : b.q.clone()).multiply(dst).multiply(src.invert()),
        shift: V([0, -52, 162]),
        slot: card.key,
        location: id,
        assetKey: 'aic@' + card.key,
        ...(card.bare ? { bare: true } : {}),
        hide: [...(card.row.info.fitHidden || [])],
        first: card.first,
        span: card.span,
      }
      p.bracket = card.bracket || null
      p.info = card.row.info
      for (const candidate of Object.values(p.info.brackets || {})) {
        if (!candidate?.id) continue
        if (p.bracket === candidate) p.hide.push(...(candidate.hide ?? []))
        else p.hide.push(candidate.id)
      }
      cards.set(card.key, p)
      ;(plan.aic ??= []).push(p)
    }
  return function mountChild(unit: MountedDrive, i: number) {
    const rack = unit.place?.rack,
      card = unit.place?.card ?? unit.m2?.slot?.card
    if (!rack && !card) return false
    const gpu = unit.m2?.slot?.gpu
    const parent = gpu ? plan.gpu?.find((p) => p.slot === card) : rack ? racks.get(rack) : cards.get(card!)
    const k = unit.role,
      key = k === 'second' ? 'disk@' + unit.key : k
    if (!unit.row) return true
    const d = unit.row.info,
      seat = unit.place?.tray ?? unit.m2?.slot
    if (
      !parent ||
      !parent.datum ||
      !parent.assetKey ||
      !parent.shift ||
      !parent.rot ||
      !parent.center ||
      !seat ||
      !finite(seat?.at) ||
      !finite(seat.normal) ||
      !finite(seat.along)
    ) {
      standby.push(unit.label + ' · 缺少装配基准')
      return true
    }
    const local = unit.m2?.slot?.card
      ? {
          center: V(seat.at),
          rot: xz(seat.along, seat.normal),
          shift: V(seat.normal).multiplyScalar(40 + i * 9),
        }
      : trayPose(seat, d)
    if (!local?.rot) {
      standby.push(unit.label + (seat.dock ? ' · 盘端待定位' : ' · 基准轴或厚度待核'))
      return true
    }
    const p: Pose & { shift: Vector3 } = {
      center: through(
        { center: parent.center, rot: parent.rot, datum: parent.datum },
        local.center.toArray(),
      ),
      assetKey: key,
      slot: unit.key,
      location: unit.position,
      shift: local.shift.applyQuaternion(parent.rot).add(parent.shift),
      rot: parent.rot.clone().multiply(local.rot),
    }
    if (unit.m2?.slot?.card) p.face = 'plug'
    else if ('datum' in local && local.datum) p.datum = local.datum
    if (!assets[parent.assetKey]) return true
    if (rack && seat.id && (assets[key] || (!unit.row.product && d.size?.length === 3 && !seat.dock))) {
      const members = Array.isArray(seat.members) && seat.members.length ? seat.members : [seat.id]
      ;(parent.trays ??= []).push({ members, key: unit.key, shift: p.shift.clone().sub(parent.shift) })
    }
    if (unit.row.product) {
      if (assets[key] && Array.isArray(seat.hide) && seat.hide.length) (parent.hide ??= []).push(...seat.hide)
      ;(plan[k] ??= []).push(p)
    } else if (d.size?.length === 3 && !seat.dock) {
      // A spec-only drive must never masquerade as an installed GLB.
      return { id: k, ...p, size: d.size }
    }
    return true
  }
}
