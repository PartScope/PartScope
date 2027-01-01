import type { AtlasTrack, Triple, Pair } from '@partscope/fit/types'
// Reversible assembly joints. The drawing uses X right, Y down, Z out.
// A keyframe carries [progress, rotation about its local X pin in degrees,
// lateral release in mm]. The verifier and renderer use the same transform.
export function hinge(track: AtlasTrack, t: number): Pair {
  const { keys } = track
  let j = 1
  for (; j < keys.length - 1 && t > keys[j]![0]!; j++);
  const [from, a, d] = keys[j - 1]!,
    [to, b, e] = keys[j]!
  const u = Math.max(0, Math.min(1, (t - from) / (to - from)))
  const f = u * u * (3 - 2 * u)
  return [((a + (b - a) * f) * Math.PI) / 180, d + (e - d) * f]
}
// Board-space yaw is in radians from +X towards +Y. Recover exact
// orthogonal axes after five-decimal BoardUX serialization.
export function shaftXY(track: Pick<AtlasTrack, 'yaw'>): Pair {
  const a = Number.isFinite(track.yaw) ? track.yaw! : 0
  const aligned = Math.round(a / (Math.PI / 2))
  if (Math.abs(a - (aligned * Math.PI) / 2) < 0.0000051)
    return (
      [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ] as Pair[]
    )[((aligned % 4) + 4) % 4]!
  return [Math.cos(a), Math.sin(a)]
}
export function hingeAt(track: AtlasTrack, t: number): (p: Triple) => Triple {
  const [rad, dx] = hinge(track, t),
    cs = Math.cos(rad),
    sn = Math.sin(rad),
    [cx, cy, cz] = track.pin
  const [u, v] = shaftXY(track)
  if (u === 1 && v === 0)
    return ([x, y, z]) => [x + dx, cy + (y - cy) * cs - (z - cz) * sn, cz + (y - cy) * sn + (z - cz) * cs]
  return ([x, y, z]) => {
    const k = -(x - cx) * v + (y - cy) * u
    const shift = k * (cs - 1) - (z - cz) * sn
    return [x + dx * u - shift * v, y + dx * v + shift * u, cz + k * sn + (z - cz) * cs]
  }
}
