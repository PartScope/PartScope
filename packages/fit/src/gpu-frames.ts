import { map3, axes as axes3 } from './axes.ts'
import type { GpuInfo } from './hardware.ts'
import type {
  FitContext,
  ChassisInfo,
  BoardInfo,
  SelectedRows,
  GpuWindows,
  GpuBasis,
  CardPose,
  SlotSeat,
  FittedSlot,
  Triple,
  Bounds,
  RearReceiver,
  MountedGpu,
} from './types.ts'
// A GPU can use the board connector directly, a rear connector or the
// downstream end of a riser. Only the direct bank follows the front seats.
import { point3, reference } from './pcie.ts'
import { cardTipAt, gpuCoverCount } from './expansion.ts'
import { CardLayout, PegMount } from './specs-storage.ts'

export function gpuCards({ fit, v, rows }: Pick<FitContext, 'fit' | 'v'> & { rows?: SelectedRows }) {
  const state = fit.expansion
  const cards: (Partial<MountedGpu> & { key: string; assetKey: string; info: GpuInfo; bank?: string })[] = []
  if (v.gpu) {
    const entry = state?.gpu
    const slot =
      entry?.socket || (!entry ? state?.slots?.find((s) => s.primary || s.id === v.board?.peg) : undefined)
    const bank =
      entry?.bank ??
      (CardLayout.is(v.chassis?.layout, CardLayout.RISER)
        ? 'riser'
        : PegMount.is(v.board?.pegMount?.kind, PegMount.REAR_DIRECT)
          ? 'rear'
          : 'direct')
    cards.push({ ...entry, key: 'gpu', assetKey: 'gpu', row: rows?.gpu, info: v.gpu, socket: slot, bank })
  }
  for (const item of state?.gpus || []) {
    if (item.row && item.key !== 'gpu')
      cards.push({ ...item, assetKey: item.assetKey || 'gpu@' + item.key, info: item.info || item.row.info })
  }
  return cards.map((card) => {
    const position = card.socket?.position ?? state?.occupied?.find((q) => q.key === card.key)?.position ?? 1
    const bank = card.bank ?? 'direct'
    const start = gpuWindows(v.chassis, bank)?.firstPosition ?? 1
    return {
      ...card,
      bank,
      position,
      first:
        card.first ?? (card.bank === 'direct' ? Math.max(0, position - start) : (fit.case?.firstSlot ?? 0)),
      span: card.span ?? gpuCoverCount(card.info),
      location: card.socket?.id,
    }
  })
}

export function gpuWindows(h: ChassisInfo | undefined, bank?: string): GpuWindows | undefined {
  const m = h?.mounts?.gpu
  if (bank !== 'direct' || !m) return m
  if (m.rearDirect) {
    const r: typeof m.rearDirect & { frontReceiver?: RearReceiver; frontAt?: Triple } = m.rearDirect
    return {
      slots: r.frontSlots,
      covers: r.frontCovers,
      lowProfile: r.frontLowProfile,
      maxGpu: r.frontMaxLength,
      receiver: r.frontReceiver,
      at: r.frontAt,
    }
  }
  return m.riser ? m.riser.direct : m
}

// Seat coordinates are relative to the PCB upper left (+Y down).
// Convert both the point and the slot direction once. Installed coordinates
// have already been rotated by the board author.
export function gpuSeat(
  board: BoardInfo | undefined,
  card: { socket?: FittedSlot },
): (SlotSeat & Pick<CardPose, 'axes'>) | undefined {
  const frame = board?.rules?.frame
  const id =
    card.socket?.id ??
    board?.expansionSlots?.find((s) => s.primary)?.id ??
    board?.mount?.peg?.id ??
    board?.peg
  const seat = card.socket?.seat || frame?.seats?.[id ?? '']
  if (!board || !point3(seat?.at)) return
  const turns = frame?.pciSpace === 'installed' ? 0 : frame?.turns || 0
  const theta = (turns * Math.PI) / 2,
    c = Math.cos(theta),
    s = Math.sin(theta)
  const [a, b] = seat.axis || [1, 0, 0]
  const norm = Math.hypot(a, b)
  if (!(norm > 0)) return
  const u = (a * c + b * s) / norm,
    w = (a * s - b * c) / norm
  const [x, y, z] = seat.at
  const dx = x - board.w / 2,
    dy = board.h / 2 - y
  return {
    ...seat,
    at: turns ? [board.w / 2 + dx * c - dy * s, board.h / 2 - dx * s - dy * c, z] : seat.at,
    axis: [u, -w, 0],
    axes: [
      [u, w, 0],
      [0, 0, 1],
      [w, -u, 0],
    ],
  }
}

export function gpuTip(
  card: { info: GpuInfo; bank?: string; socket?: FittedSlot },
  tip = card.info?.edge?.tip,
) {
  if (!point3(tip)) return
  const mechanical = card.bank === 'direct' && card.socket?.mechanical
  return mechanical ? cardTipAt({ ...card.info, edge: { ...card.info.edge, tip } }, mechanical) : tip
}

export function gpuFrame(seat: ReturnType<typeof gpuSeat>, origin: Triple, lift = 0): GpuBasis | undefined {
  if (!seat) return
  const [x, y, z] = seat.at
  return { axes: seat.axes, at: [origin[0] + x, origin[1] - y, origin[2] + z + lift] }
}

// Raised plates and screw heads can project beyond the nominal slot
// thickness. Bounds are registered to the physical edge tip, independent
// of any shorter host socket or adapter insertion datum.
export function gpuBackBoxes(
  info: Pick<GpuInfo, 'edge'> & { backKeepouts?: (Bounds & { id: string; label?: string })[] },
  frame?: GpuBasis,
  tip = info.edge?.tip,
) {
  const list = info.backKeepouts
  if (
    !Array.isArray(list) ||
    list.length > 256 ||
    !point3(tip) ||
    !point3(info.edge?.tip) ||
    !point3(frame?.at) ||
    frame.axes?.length !== 3 ||
    !frame.axes.every(point3)
  )
    return []
  const offset = map3(info.edge.tip, (x, i) => x - tip[i])
  return projectPartBoxes(list, frame, offset)
}

export function projectPartBoxes(
  list: (Bounds & { id: string; label?: string })[],
  frame: GpuBasis,
  offset: Triple = [0, 0, 0],
) {
  return list.flatMap((b) => {
    if (!point3(b?.min) || !point3(b.max) || !b.min.every((x, i) => x < b.max[i]!)) return []
    const min: Triple = [...frame.at],
      max: Triple = [...frame.at]
    for (const i of axes3) {
      const a = frame.axes[i]
      for (const j of axes3) {
        const component = a[j]
        const lo = (b.min[i] + offset[i]) * component
        const hi = (b.max[i] + offset[i]) * component
        min[j] += Math.min(lo, hi)
        max[j] += Math.max(lo, hi)
      }
    }
    return [{ id: b.id, label: b.label, min, max }]
  })
}

// Unmeasured legacy cards retain the chassis drawing's corner. A measured
// body follows its own edge datum even in a lower slot or on a rotated PCB.
export function directGpuBox(
  info: GpuInfo,
  frame?: GpuBasis,
  fallback?: Triple,
  tip = info.edge?.tip,
): Bounds | undefined {
  const { size, bodyBounds: bounds } = info
  const axes: CardPose['axes'] = frame?.axes || [
    [1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ]
  const measured =
    frame &&
    point3(bounds?.min) &&
    point3(bounds?.max) &&
    point3(tip) &&
    size.every((n, i) => Math.abs(bounds.max[i]! - bounds.min[i]! - n) < 0.051)
  const offset = measured
    ? map3(bounds.min, (n, i) => n - tip[i])
    : [-reference.keyToTipX - reference.keyToFace, 0, -3.5]
  const scalar = (i: number, values: number[]) => axes.reduce((sum, a, j) => sum + a[i]! * values[j]!, 0)
  const corner = !measured && fallback ? fallback : frame && map3(frame.at, (q, i) => q + scalar(i, offset))
  if (!corner) return
  const mid = map3(corner, (q, i) => q + scalar(i, size) / 2)
  const half = map3(mid, (_, i) => axes.reduce((sum, a, j) => sum + (Math.abs(a[i]) * size[j]!) / 2, 0))
  return { min: map3(mid, (n, i) => n - half[i]), max: map3(mid, (n, i) => n + half[i]) }
}
