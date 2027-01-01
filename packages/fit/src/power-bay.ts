import { map3, axes as axes3 } from './axes.ts'
import type { SupplyPlacement } from './fit-state.ts'
import type { PsuInfo } from './hardware.ts'
import type {
  ChassisInfo,
  GpuInfo,
  Bounds,
  BayReport,
  GpuBasis,
  IssueLevel,
  Triple,
  BayDistance,
} from './types.ts'
// Power bay dimensions in the chassis fit frame (millimetres). A box
// intersection is a warning. It cannot override a chassis limit or certify fit.
import { point3 } from './pcie.ts'
import { gpuBackBoxes, projectPartBoxes } from './gpu-frames.ts'

const mm = (n: number) => (Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-8)) / 100
const aligned = (axis?: [number, number, number]) =>
  point3(axis) && axis.filter((x) => x !== 0).length === 1 && axis.some((x) => Math.abs(x) === 1)

export function powerEnvelopes(seat: SupplyPlacement | undefined, psu?: PsuInfo) {
  const local = psu?.envelopeBoxes
  if (
    !Array.isArray(local) ||
    !local.length ||
    local.length > 256 ||
    !point3(seat?.center) ||
    seat.axes?.length !== 3 ||
    !seat.axes.every(aligned) ||
    new Set(seat.axes.map((v) => v.findIndex(Boolean))).size !== 3
  )
    return
  // In the PSU model +X points to AC. Its breadth and fan axes
  // are reversed in the installed coordinate frame.
  const reverse = (v: Triple) => map3(v, (x) => -x)
  const axes: GpuBasis['axes'] = [reverse(seat.axes[0]), reverse(seat.axes[2]), reverse(seat.axes[1])]
  const parts = projectPartBoxes(local, { at: seat.center, axes })
  if (parts.length === local.length) return parts
}

export function measurePowerBay(
  h: ChassisInfo,
  seat: SupplyPlacement,
  psu: PsuInfo,
  gpu: GpuInfo,
  frame: GpuBasis,
  tip = gpu?.edge?.tip,
) {
  const bay = h?.mounts?.psu?.gpuBay
  const bounds = gpu?.cableBounds
  const ref = bounds?.frame
  if (
    !bay ||
    !aligned(bay.axis) ||
    !Number.isFinite(bay.wall) ||
    !(bay.tolerance >= 0) ||
    !seat?.box ||
    !seat.axes?.every(aligned) ||
    frame?.axes?.length !== 3 ||
    !frame.axes.every(aligned) ||
    !frame.axes[0].every((x, i) => x === bay.axis[i]) ||
    bounds?.version !== 1 ||
    ref?.unit !== 'mm' ||
    ref.base !== 'edge.tip' ||
    ref.axes?.join?.() !== 'tail,awayFromBoard,fanSide' ||
    !point3(ref.tip) ||
    !point3(gpu.edge?.tip) ||
    ref.tip.some((x, i) => Math.abs(x - gpu.edge!.tip![i]!) > 0.001)
  )
    return

  const card = gpuBackBoxes({ edge: gpu.edge, backKeepouts: bounds.boxes }, frame, tip)
  if (!card.length || card.length !== bounds.boxes.length) return
  const k = axes3.find((i) => bay.axis[i])
  if (k == null) return
  const axis = k
  const sign = bay.axis[k]
  const near = sign > 0 ? 'min' : 'max'
  const far = sign > 0 ? 'max' : 'min'
  const cross = axes3.filter((i) => i !== k)
  // Compare only coincident slices across the bay. A stepped connector
  // shelf and the fan shroud may be disjoint even if their overall boxes touch.
  function closest(boxes: (Bounds & { id?: string; owner?: string })[]) {
    let result: (BayDistance & { edge: number }) | undefined
    for (const box of boxes) {
      for (const part of card) {
        if (cross.some((i) => part.max[i] <= box.min[i] || box.max[i] <= part.min[i])) continue
        if (sign * (box[far][axis] - part[near][axis]) <= 0) continue
        const edge = part[far][axis]
        const gap = sign * (box[near][axis] - edge)
        if (!result || gap < result.gap) result = { gpu: part.id, other: box.id ?? box.owner, gap, edge }
      }
    }
    return result && { ...result, gap: mm(result.gap) }
  }
  const occupied = closest([seat.box])
  if (!occupied) return
  const result: BayReport = {
    axis: bay.axis,
    tolerance: bay.tolerance,
    nominalGap: occupied.gap,
    bayLeft: mm(Math.max(0, seat.size[k] + Math.min(0, occupied.gap))),
    toWall: mm(sign * (bay.wall - occupied.edge)),
  }
  if (bay.divider) result.divider = closest((h.keepouts || []).filter((b) => b.owner === bay.divider))
  const parts = powerEnvelopes(seat, psu)
  if (parts && psu.envelopeBoxes) {
    result.shell = closest(parts)
    const ports = new Set(psu.envelopeBoxes.filter((b) => point3(b.outletAxis)).map((b) => b.id))
    // A socket in a recessed end can miss every tail section. Measure
    // shortest 3D envelope distance, not a projection onto an unrelated pin.
    for (const port of parts.filter((b) => ports.has(b.id))) {
      for (const part of card) {
        const gap = mm(
          Math.hypot(...map3(part.min, (x, i) => Math.max(0, x - port.max[i], port.min[i] - part.max[i]))),
        )
        if (!result.port || gap < result.port.gap) result.port = { gpu: part.id, other: port.id, gap }
      }
    }
  }
  return result
}

export function powerBayReport(
  bay: BayReport,
  trial: boolean,
): { level: IssueLevel; label: string; text: string } {
  const delta = (n: number) => (n < 0 ? '重叠 ' + -n + ' mm' : '间距 ' + n + ' mm')
  const lines = [
    trial ? '显卡未装入，按插槽位置模拟。' : '按当前安装位置估算。',
    '沿卡长方向，卡尾与电源标称外廓' + delta(bay.nominalGap) + '，原电源占位内剩余 ' + bay.bayLeft + ' mm。',
    bay.toWall < 0 ? '卡尾超出机箱内壁 ' + -bay.toWall + ' mm。' : '卡尾到机箱内壁 ' + bay.toWall + ' mm。',
  ]
  if (bay.divider)
    lines.push(
      bay.divider.gap < 0
        ? '卡尾越过隔板近面 ' + -bay.divider.gap + ' mm。'
        : '与隔板' + delta(bay.divider.gap) + '。',
    )
  if (bay.shell) lines.push('与电源分件包络' + delta(bay.shell.gap) + '。')
  if (bay.port) lines.push('显卡与模组座包络最近相距 ' + bay.port.gap + ' mm。')
  lines.push('未计插头和线束。定位误差约 ±' + bay.tolerance + ' mm，请复核实物。')
  const clearance = Math.min(bay.nominalGap, bay.divider?.gap ?? Infinity, bay.shell?.gap ?? Infinity)
  return {
    level: trial || clearance <= bay.tolerance ? 'check' : 'note',
    label:
      (trial ? '试放' : '') +
      (bay.toWall < 0
        ? '卡尾超出电源仓内壁 ' + -bay.toWall + ' mm'
        : '卡尾至电源仓内壁 ' + bay.toWall + ' mm'),
    text: lines.join(''),
  }
}
