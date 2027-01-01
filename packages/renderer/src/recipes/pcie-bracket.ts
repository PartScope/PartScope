import type { RecipeKit } from './types.ts'
import type { Group, Material } from 'three'
import * as T from 'three'
import { reference } from '@partscope/fit/pcie'

// A folded two-slot bracket, in the same drawing coordinates as the
// verified connector. CEM fig. 63/73. Apertures belong to the actual SKU.
// The two elongated holes provide assembly tolerance on the pitch axis.
export function twoSlotBracket(k: RecipeKit, owner: Group, metal: Material) {
  const { key, edge: south, at } = k.settings.pcie!
  const { sheet: t, lock, pitch, keyToFace, fixing } = reference
  const z = at[2],
    x = key - keyToFace,
    top = south - lock - t,
    bottom = top + 120.07
  const a = z - 1.09,
    b = a + 38.74,
    r = 0.64,
    root = top + t + r
  const bendX = x - r,
    heel = bottom - 7.14
  const plate = k.path([
    [a, root + 0.045],
    [b, root + 0.045],
    [b, heel - 3.65],
    [b - 3.75, heel + 0.1],
    [b - 3.75, bottom - 1.22],
    [b - 4.97, bottom],
    [b - 13.07, bottom],
    [b - 14.29, bottom - 1.22],
    [b - 14.29, heel],
    [b - 18.5, heel - 4.21],
    [a + 18.5, heel - 4.21],
    [a + 14.29, heel],
    [a + 14.29, bottom - 1.22],
    [a + 13.07, bottom],
    [a + 4.97, bottom],
    [a + 3.75, bottom - 1.22],
    [a + 3.75, heel + 0.1],
    [a, heel - 3.65],
  ])
  // One annular quarter section through 90 degrees. The outside and
  // inside tangents land on the sheet faces, without a square overlap.
  const bend = new T.Shape()
  bend.absarc(bendX, -root, t + r, 0, Math.PI / 2, false)
  bend.absarc(bendX, -root, r, Math.PI / 2, 0, true)
  bend.closePath()
  const fillet = k.slab(owner, metal, bend, a, b - a, 0)
  fillet.name = 'pcie-return-radius'
  const left = x - 11.43
  const lip = k.path([
    [bendX - 0.04, -a],
    [bendX - 0.04, -b],
    [x - 2.35, -b],
    [x - 4.22, -(b - 1.87)],
    [left + 1.4, -(b - 1.87)],
    [left, -(b - 3.27)],
    [left, -(z - 3.2)],
    [left + 1.4, -(z - 4.6)],
    [x - 2.64, -(z - 4.6)],
    [x - 2.64, -a],
  ])
  for (let i = 0; i < 2; i++) {
    const c = z + 0.315 + i * pitch
    const hole = new T.Path()
    hole.absarc(x - fixing, c - 1.06, 2.27, Math.PI, 2 * Math.PI, false)
    hole.absarc(x - fixing, c + 1.06, 2.27, 0, Math.PI, false)
    hole.closePath()
    lip.holes.push(hole)
  }
  const tab = k.slab(owner, metal, lip, 0, t, 0.04)
  tab.name = 'pcie-lock-flange'
  tab.rotation.x = Math.PI / 2
  tab.position.set(-k.W / 2, k.H / 2 - top - 0.04, 0)
  return { x, z, plate, thickness: t }
}
