// Sizes are physical pixels. The canvas keeps its CSS box, camera, and pointer space.
// The numbered presets are bounding boxes, rotated to follow portrait viewports.
export const resolutions = ['auto', 'native', '720', '1080', '1440', '2160'] as const
export type Resolution = (typeof resolutions)[number]
export type ViewportKind = 'atlas' | 'studio' | 'assembly' | 'compact'
export const fsrModes = ['off', 'ultra', 'quality', 'balanced', 'performance'] as const
export type FsrMode = (typeof fsrModes)[number]
export const ratios = {
  off: 1,
  ultra: 1.3,
  quality: 1.5,
  balanced: 1.7,
  performance: 2,
} as const satisfies Record<FsrMode, number>

function autoScale(w: number, h: number, dpr: number, kind: ViewportKind) {
  const area = w * h
  if (kind === 'studio')
    return Math.min(
      3.25,
      Math.max(1.65, dpr, 920 / Math.max(w, h), 390 / Math.min(w, h)),
      Math.sqrt(6300000 / area),
    )
  if (kind === 'atlas') return Math.min(2.25, Math.max(1.85, dpr), Math.sqrt(7200000 / area))
  const compact = kind === 'compact'
  const density = compact ? Math.min(1.5, Math.max(1.15, dpr)) : Math.min(2, Math.max(dpr, 1.55))
  return Math.min(density, Math.sqrt((compact ? 1900000 : 6300000) / area))
}
export function outputSize(
  width: number,
  height: number,
  ratio: number,
  kind: ViewportKind,
  resolution: Resolution,
  maxTexture = 16384,
) {
  const w = Math.max(1, width),
    h = Math.max(1, height)
  const dpr = Number.isFinite(ratio) && ratio > 0 ? ratio : 1
  const long = Math.max(w, h),
    short = Math.min(w, h)
  const density =
    resolution === 'auto'
      ? autoScale(w, h, dpr, kind)
      : resolution === 'native'
        ? dpr
        : Math.min(Number(resolution) / short, (Number(resolution) * 16) / 9 / long)
  // Bound both main/history allocations and the hardware texture size. Match
  // WebGLRenderer.setDrawingBufferSize's floor rounding even for fractional DPR.
  const scale = Math.max(
    1 / short,
    Math.min(density + 1e-9, Math.sqrt((3840 * 2160) / (w * h)), maxTexture / long),
  )
  return { scale, width: Math.floor(w * scale), height: Math.floor(h * scale) }
}
export function renderSize(width: number, height: number, mode: FsrMode) {
  const ratio = ratios[mode]
  return { width: Math.max(1, Math.round(width / ratio)), height: Math.max(1, Math.round(height / ratio)) }
}
