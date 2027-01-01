import type { HardwareProduct, AtlasView } from '@partscope/fit/types'
// Legacy photographed carriers only. Factory products own their locked GLBs.
// M.2 SATA uses a B+M edge; protocol alone never selects a 2.5-inch plug.
export function driveStockId(p: HardwareProduct | undefined) {
  if (p?.kind !== 'ssd' || p.assembly || !p.drive || p.form !== p.drive.form) return null
  if (p.form === 'M.2')
    return p.drive.key === 'M' ? 'm2-m-67-v2' : p.drive.key === 'B+M' ? 'm2-bm-59-v2' : null
  if (p.form === 'SATA') return 'sata-22'
  if (p.form === 'U.2') return 'sff-8639'
  if (['E1.S', 'E1.L', 'E3.S', 'E3.L'].includes(p.form)) return 'sff-ta-1002-1c'
  return null
}

// The locked GLB and the older photographed boards share one framing in
// board millimetres. Flip about Y so the short M bank stays at the bottom.
export function m2ContactShot(
  length: number,
  height: number,
  face: string,
): Pick<AtlasView, 'frame' | 'center' | 'width' | 'fitHeight' | 'direction' | 'up'> & {
  yaw: number
  paired: boolean
} {
  const sign = face === 'back' ? -1 : 1
  return {
    frame: '@contacts',
    center: [length - 4.6, height / 2, 0],
    width: 13.5,
    fitHeight: 23.35,
    direction: [0.225 * sign, -0.097, sign],
    up: [0, 1, 0],
    yaw: sign < 0 ? 180 : 0,
    paired: true,
  }
}
