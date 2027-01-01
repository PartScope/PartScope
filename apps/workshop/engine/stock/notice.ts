import type { StockLock } from '../project-types.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { root } from '../util.ts'
// Reusable across the private work order, public site and offline viewer.
export function notices(locks: StockLock[] = []): Record<string, Buffer> {
  if (!locks.length) return {}
  const ki = locks.some((x) => x.source === 'kicad')
  const entries: Record<string, Buffer> = {}
  if (ki) entries['KICAD-LICENSE.md'] = readFileSync(join(root, 'parts/kicad/LICENSE.md'))
  entries['NOTICE.txt'] = Buffer.from(
    [
      'PartScope – component model credits',
      '',
      ...(ki
        ? [
            'KiCad Packages3D https://gitlab.com/kicad/libraries/kicad-packages3D',
            'KiCad models are used under CC BY-SA 4.0 with the KiCad library exception.',
            'https://creativecommons.org/licenses/by-sa/4.0/legalcode',
            'See the accompanying KICAD-LICENSE.md. Attribution is listed per component below.',
            'Adaptations include STEP tessellation, metric unit conversion, centering, material assignment, transformation and merging into an assembly.',
            '',
          ]
        : []),
      ...locks.flatMap((m) =>
        [m.key + ' / ' + m.footprint, m.credit, m.license, m.url, ''].filter((t) => t !== undefined),
      ),
    ].join('\n'),
  )
  return entries
}
