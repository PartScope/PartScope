import { Matrix4, Quaternion, Vector3 } from 'three'

const vec = (p) => new Vector3(...p)

// The pump can live on the core, while the fan seats can be displaced
// from it by a carrier. Neither moves with a swivel of the CPU block.
export function radiatorFrame(loop, fan = false) {
  if (!loop?.at || loop.axes?.length !== 3) return null
  return {
    center: vec((fan && loop.fanAt) || loop.at),
    rot: new Quaternion().setFromRotationMatrix(
      new Matrix4().makeBasis(...((fan && loop.fanAxes) || loop.axes).map(vec)),
    ),
  }
}

export function removedLoopFans(layout) {
  const removed = new Set()
  for (const s of layout.swaps || [])
    if (s.owner === 'cooler' && !s.reason && s.site?.id) removed.add(s.site.id)
  for (const s of layout.plan?.fan || [])
    if (s.host === 'cooler' && s.center?.isVector3 && s.rot?.isQuaternion)
      removed.add(s.slot.split('/').at(-1))
  return removed
}
