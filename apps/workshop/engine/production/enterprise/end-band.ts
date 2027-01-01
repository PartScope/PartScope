import type { SolidInput } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
import { need } from '../../util.ts'
import { solids } from '../solids.ts'

// Visible, wrap-around metal end caps. A number of grey two-terminal parts
// have the same exterior. Neither electrical value nor internal winding is
// inferred from the shape.
export async function bands({ f, p }: Pick<SolidInput, 'f' | 'p'>) {
  need(p.enterprise?.profile === 'wrapped-bands', 'Missing band length')
  const [l, w, h] = f.size,
    t = p.enterprise.length
  need(
    f.kind === 'passive' &&
      f.scope === 'common' &&
      f.pins === 2 &&
      f.mount === 'smd' &&
      l > w &&
      w > 0.92 &&
      h < 1.38 &&
      t < l * 0.32 &&
      !p.artwork,
    '双端包边实测外形不符合限制',
  )
  const s = solids()
  const nickel: SurfaceStyle = [[0.653, 0.631, 0.603], 0.905, 0.318]
  const mix: SurfaceStyle = [[0.174, 0.154, 0.139], 0.107, 0.59]
  s.rect('ceramic', 0, 0, 0, l - 2 * t + 0.064, w - 0.027, h - 0.026, 0.072, mix)
  for (const side of [-1, 1]) s.rect('nickel electrode', (side * (l - t)) / 2, 0, 0, t, w, h, 0.073, nickel)
  return s.write()
}
