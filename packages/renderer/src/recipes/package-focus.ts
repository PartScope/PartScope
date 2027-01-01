import type { RecipeKit } from './types.ts'
import * as T from 'three'
// Isolated guides are absent from normal, exploded, clay geometry exports
// and camera shadows. They remain depth-tested on the actual package.
export function guideCorners(
  k: RecipeKit,
  entries: { x: number; y: number; w: number; h: number }[],
  root: number,
  first: number,
  { z, back = false }: { z: number; back?: boolean },
) {
  const m = new T.MeshBasicMaterial({ color: 0x44d8ca, transparent: true, opacity: 0.91, depthWrite: false })
  m.userData.nativePhysical = true
  entries.forEach(({ x, y, w, h }, i) => {
    const p = k.part('memory-selection-' + i, 0)
    Object.assign(p.userData, { inspectOnly: true, showFor: [root, i + first], target: i + first })
    const d = back ? -1 : 1
    for (const dx of [-1, 1])
      for (const dy of [-1, 1]) {
        const u = x + dx * (w * 0.5 + 0.092),
          v = y + dy * (h * 0.5 + 0.092)
        k.row(p, m, u - dx * 0.796, v, z + d * 0.024, 1.866, 0.184, 0.048, 'box')
        k.row(p, m, u, v - dy * 0.794, z + d * 0.024, 0.184, 1.848, 0.048, 'box')
      }
  })
}
