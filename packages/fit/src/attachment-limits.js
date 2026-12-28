export function fanDepthLimit(seat, gpu) {
  const fixed = seat?.maxThickness ?? Infinity
  if (!seat?.thicknessByGpuSlots?.length || !gpu?.size) return fixed
  // Use the envelope, not the integer count of rear bracket openings.
  const width = gpu.size[2] / 20.32
  const band = seat.thicknessByGpuSlots.find((r) => width <= r.slots + 1e-6)
  return Math.min(fixed, band?.max ?? 0)
}
export function railConflict(a, b) {
  return (
    !!a?.railGroup &&
    a.railGroup === b?.railGroup &&
    !!a.railFace &&
    !!b.railFace &&
    a.railFace !== b.railFace
  )
}
