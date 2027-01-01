import type { RecipeKit, FanModel } from './types.ts'
import { blades, polymer } from './fan-foil.ts'
import { driveTrain, bell } from './fan-motor.ts'
import { shell } from './fan-shell.ts'
import { support, rotorFace } from './fan-badge.ts'
import { mirrors } from './fan-optics.ts'
import { harnesses } from './fan-cable.ts'

function palette(k: RecipeKit, f: FanModel) {
  const { mat } = k,
    no = f.shape === 'sterrox',
    t = f.shape === 'vapo'
  const colors: Record<FanModel['shape'], [string, string, string, string, string]> = {
    sterrox: ['#ddc9ab', '#d6be9e', '#b6a086', '#804333', '#824638'],
    vapo: ['#34353b', '#40444a', '#181b22', '#8f9195', '#73777f'],
    arctic: ['#292b2e', '#242528', '#19191b', '#555755', '#303133'],
    wings: ['#1e2026', '#181a20', '#17181c', '#101219', '#1c1d20'],
    infinity: ['#292930', '#22222a', '#18191f', '#202026', '#2c303e'],
  }
  const [frame, wall, shade, pad, leaf] = colors[f.shape]
  const resin = no || t ? polymer(k, leaf, f.shape, no ? 0.245 : 0.403) : mat(leaf, 0.018, 0.397)
  return {
    frame: mat(frame, 0.04, 0.473),
    wall: mat(wall, 0.024, 0.467),
    shade: mat(shade, 0.029, 0.528),
    pad: mat(pad, 0.016, 0.694),
    wallBrown: mat('#693d2f', 0.02, 0.606),
    leaf: resin,
    hub: resin,
  }
}
export function fan(k: RecipeKit) {
  const { W, H, product, part, focus, pcb, settings } = k
  const f = product.fan!,
    x = W / 2,
    y = H / 2,
    d = f.depth / 2,
    m = palette(k, f)
  const blade = part('impeller', 57),
    pads = shell(k, f, m)
  const { motor, section } = driveTrain(k, f)
  const { p: back, control } = support(k, f, m)
  bell(k, blade, f, m.hub)
  rotorFace(k, blade, f, m)
  const glass = f.rgb ? mirrors(k, f, blade, m) : null
  blades(k, blade, f, glass?.blade || m.leaf)
  const cable = harnesses(k, f, m)
  const lead = cable.p
  const offset = f.reverse ? 0 : f.shape === 'sterrox' ? -21 : f.shape === 'vapo' ? 24 : 22
  settings.homePivot = [x + offset, y, 0]
  settings.explodedPivot = [x + offset, y, 29]
  settings.uncover = ['impeller', 'pads-top']
  settings.insidePivot = [x, y, -3]
  settings.insideFit = [W + 19, H + 16]
  settings.openPitch = 0.63
  settings.sceneRadius = W * 1.83
  settings.fan = {
    impeller: blade,
    motor,
    hub: f.hub,
    frame: pcb,
    rotatingRadius: f.band || f.tip,
    bore: f.wall,
  }
  pcb.userData.target = 5
  focus(motor, x, y, 3, -1, -0.19, f.hub * 2.23, f.hub * 1.88, [-0.62, -0.107, -0.21], settings.uncover, {
    internal: true,
  })
  focus(
    blade,
    x + f.tip * 0.576,
    y - f.tip * 0.516,
    5,
    1,
    -0.07,
    f.tip * 1.73,
    f.tip * 1.24,
    [-0.413, -0.17, -0.106],
  )
  focus(pads, x + f.pitch / 2, y + f.pitch / 2, d, 1, 0.077, 45, 41, [-0.66, 0.49, -0.247])
  focus(back, x, y, -d, 1, -0.007, W + 15, H + 9, [-0.21, Math.PI - 0.14, 0.046], [], { rear: true })
  focus(lead, ...cable.point, f.shape === 'sterrox' ? -1 : 1, 0.1, ...cable.size, cable.angles, [], {
    overview: true,
  })
  focus(pcb, x, y - f.wall, d - 1, -1, 0.05, 61, 45, [-0.62, -0.12, -0.099])
  focus(section, x, y, 0, 1, 0.174, 29, f.depth + 6, [-1.32, 0.077, 0.11], [], {
    isolate: ['bearing-section', 'shaft-section'],
    silent: true,
  })
  if (control)
    focus(control.button, ...control.location, -1, 0.13, 70, 52, [-0.236, Math.PI - 0.175, 0.081], [], {
      rear: true,
      center: [x - 3, y + 8, -d],
    })
  if (glass) {
    focus(blade, x, y, d, 1, 0.01, 53, 48, [-0.38, -0.49, 0.02])
    focus(glass.mirrors, x, y + 60.49, 0, -1, -0.09, 128, 55, [-1.293, 0.21, -0.037])
  }
}
