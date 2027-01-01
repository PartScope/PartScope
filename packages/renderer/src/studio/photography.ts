import { resolutions, fsrModes, type Resolution, type FsrMode } from './resolution.ts'
// Distances in the render graph are metres. The UI stores a relative rack focus
// so that a saved shot can also be used for a CPU or a full tower.
export const stops = [0, 16, 11, 8, 5.6, 4, 2.8, 2, 1.4] as const
export type Stop = (typeof stops)[number]
export interface Photography {
  enabled: boolean
  fStop: Stop
  focusShift: number
  haze: number
  resolution: Resolution
  fsr: FsrMode
  sharpness: number
}
export const defaultPhotography: Readonly<Photography> = Object.freeze({
  enabled: true,
  fStop: 5.6,
  focusShift: 0,
  haze: 22,
  resolution: 'auto',
  fsr: 'off',
  sharpness: 65,
})
function bounded(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(value, max)) : fallback
}

export function photography(input?: Partial<Photography> | null): Photography {
  return {
    enabled: input?.enabled !== false,
    fStop: stops.find((v) => v === input?.fStop) ?? defaultPhotography.fStop,
    focusShift: bounded(input?.focusShift, -100, 100, 0),
    resolution: resolutions.find((v) => v === input?.resolution) ?? defaultPhotography.resolution,
    fsr: fsrModes.find((v) => v === input?.fsr) ?? defaultPhotography.fsr,
    sharpness: bounded(input?.sharpness, 0, 100, defaultPhotography.sharpness),
    haze: bounded(input?.haze, 0, 100, defaultPhotography.haze),
  }
}
