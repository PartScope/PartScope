import type { AssemblyLayout } from './types.ts'
import type { MountedRadiator } from './fit-state.ts'
import { Matrix4, Quaternion, Vector3 } from 'three'

const vec = (p: number[]) => new Vector3(...p)

// The pump can live on the core, while the fan seats can be displaced
// from it by a carrier. Neither moves with a swivel of the CPU block.
export function radiatorFrame(loop?: MountedRadiator, fan = false) {
  if (!loop?.at || loop.axes?.length !== 3) return null
  const [x, y, z] = (fan && loop.fanAxes) || loop.axes
  return {
    center: vec((fan && loop.fanAt) || loop.at),
    rot: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(vec(x), vec(y), vec(z))),
  }
}

export function removedLoopFans(layout: AssemblyLayout) {
  const removed = new Set<string>()
  for (const s of layout.swaps || [])
    if (s.owner === 'cooler' && !s.reason && s.site?.id) removed.add(s.site.id)
  for (const s of layout.plan?.fan || [])
    if (s.host === 'cooler' && s.center?.isVector3 && s.rot?.isQuaternion)
      if (s.slot) removed.add(s.slot.split('/').at(-1)!)
  return removed
}
