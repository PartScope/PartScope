import { photography, defaultPhotography, type Photography } from '@partscope/renderer/studio/photography'
import { resolutions, fsrModes } from '@partscope/renderer/studio/resolution'

// Output quality belongs to this display. Do not carry the previous product's
// aperture, focus plane, exposure or lights into the next shot.
const key = 'partscope.view.output.v1'
export function readOutput(storage?: Pick<Storage, 'getItem'>): Photography {
  try {
    const value: unknown = JSON.parse((storage ?? globalThis.localStorage).getItem(key) ?? 'null')
    if (value && typeof value === 'object') {
      return photography({
        resolution: resolutions.find((v) => 'resolution' in value && value.resolution === v),
        fsr: fsrModes.find((v) => 'fsr' in value && value.fsr === v),
        sharpness: 'sharpness' in value && typeof value.sharpness === 'number' ? value.sharpness : undefined,
      })
    }
  } catch {
    // Blocked storage or invalid JSON must not prevent loading a model.
  }
  return photography()
}

export function saveOutput(next: Photography, storage?: Pick<Storage, 'setItem' | 'removeItem'>) {
  const { resolution, fsr, sharpness } = next
  try {
    const area = storage ?? globalThis.localStorage
    if (
      resolution === defaultPhotography.resolution &&
      fsr === defaultPhotography.fsr &&
      sharpness === defaultPhotography.sharpness
    )
      area.removeItem(key)
    else area.setItem(key, JSON.stringify({ resolution, fsr, sharpness }))
  } catch {
    // The controls continue to work for this tab without persistence.
  }
}
