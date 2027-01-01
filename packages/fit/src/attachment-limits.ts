import type { FanMount, GpuInfo } from './types.ts'
export function fanDepthLimit(
  seat: Pick<FanMount, 'maxThickness' | 'thicknessByGpuSlots'>,
  gpu?: Pick<GpuInfo, 'size'>,
) {
  const fixed = seat?.maxThickness ?? Infinity
  if (!seat?.thicknessByGpuSlots?.length || !gpu?.size) return fixed
  // Use the envelope, not the integer count of rear bracket openings.
  const width = gpu.size[2] / 20.32
  const band = seat.thicknessByGpuSlots.find((r) => width <= r.slots + 1e-6)
  return Math.min(fixed, band?.max ?? 0)
}
type Rail = Pick<FanMount, 'railGroup' | 'railFace'>
export function railConflict(a?: Rail, b?: Rail) {
  return (
    !!a?.railGroup &&
    a.railGroup === b?.railGroup &&
    !!a.railFace &&
    !!b.railFace &&
    a.railFace !== b.railFace
  )
}
