import { map3 } from '../axes.ts'
import type { Triple } from '../types.ts'
// Torrent Nano Black TG Dark Tint FD-C-TOR1N-01, releases 1.0.1 and 1.1.1.
// Both decode to the same GLB (SHA-256 prefix 84503bbbe7b80c).
// Jacket ring centres in the installed GP-18 mesh, before its loose storage
// loop. Coordinates are measured on the model. The bend is an approximation
// of the photographed assembly, not a manufacturer-specified cable curve.
const fixed: Triple[] = [
  [106.97, 30, -25.7],
  [106.398, 48.926, -43.085],
  [106.126, 61.074, -55.159],
  [106.119, 73.902, -70.49],
  [106.473, 82.66, -81.752],
  [106.761, 86.064, -86.329],
  [106.331, 87.717, -88.605],
  [104.809, 89.214, -90.46],
  [102.461, 90.054, -91.783],
]

export function sandwichFanLeads(hash?: string) {
  if (hash !== 'v-fb6e952e326f40' && hash !== 'v-84503bbbe7b80c') return
  return {
    'front-180': {
      device: 'Dynamic X2 GP-18 PWM',
      source:
        'https://assets.fractal-design.com/files/uxzbxy2o/production/b0340a43de3a085483844e74539d4e87b9f136ca.pdf#page=5',
      radius: 1.36,
      at: fixed.at(-1)!,
      fixed,
      axis: map3(fixed.at(-1)!, (v, i) => v - fixed.at(-2)![i]),
      pins: 4,
      volts: 12,
      wireLength: 1000,
      amps: 0.35,
      ampBasis: 'maximum',
      hide: ['gp-wire'],
      exitGrade: 'inferred',
      note: '原模固定支臂引线实测至托盘转弯点。弯形为示意，电流与线长参考同款零售风扇。',
    },
  }
}
