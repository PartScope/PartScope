import type { RecipeKit } from './types.ts'
import { liquidDrawing } from '@partscope/fit/recipe-loop'
import { guideCorners } from './package-focus.ts'
import {
  astralBoard,
  astralInk,
  coolerZ,
  fanXs,
  fanY,
  motorAt,
  socketCenter,
  surface as z,
} from './astral-pcb.ts'
import { astralThermal } from './astral-thermal.ts'
import { astralCase } from './astral-case.ts'

import { attachInk } from './transfer.ts'
import { waterGpu } from './water.ts'

export function graphics(k: RecipeKit) {
  attachInk(k, k.id === 'gpu' ? astralInk(k.product.inkBook) : undefined)
  if (liquidDrawing(k.id)) return waterGpu(k)
  const { focus, settings } = k
  const b = astralBoard(k),
    { sink, chamber } = astralThermal(k, b)
  const { tail, back, rotors, lights } = astralCase(k)
  guideCorners(k, b.dram, 4, 18, { z: z + 1.17 })
  const lifted = ['shroud', 'axial-0', 'axial-1', 'axial-2', 'aura-bar']
  const bare = [...lifted, 'sink', 'vapor', 'backplate', 'tail-fan']
  const silent = { silent: true, internal: true }
  const rear = { ...silent, rear: true }
  settings.uncover = bare
  settings.insidePivot = [138.4, 74.11, z]
  settings.openPitch = 1.43
  settings.reverseX = true
  focus(rotors[0]!, fanXs[0], fanY, coolerZ + 36.5, -1, -0.156, 144, 135, [-0.29, -0.23, -0.15])
  focus(sink, 272, 66, coolerZ + 14, 1, 0.126, 219, 149, [1.037, -0.16, -0.082], lifted, {
    internal: true,
    center: [231, 66, coolerZ],
  })
  focus(b.edge, 100.1, 143, z, -1, 0.16, 109, 46, [-0.323, 0.08, -0.073], bare, { internal: true })
  focus(b.core, ...socketCenter, z + 2.04, -1, -0.131, 74.1, 71, [-0.305, 0.17, -0.108], bare, {
    internal: true,
  })
  focus(b.dram[4]!.p, 149.85, 62.91, z + 1.13, 1, -0.16, 107, 97, [-0.237, -0.13, -0.049], bare, {
    internal: true,
    center: [125.43, 69.95, z + 1],
  })
  focus(b.power, 241.683, 4.93, z + 5.24, 1, -0.12, 34.1, 22.6, [-1.453, 0.09, Math.PI + 0.021], bare, {
    internal: true,
    center: [241.683, 5.3, z + 5.2],
  })
  focus(b.io, 6.82, 94, -14.02, -1, 0.08, 109, 153, [0.065, 1.452, 0.039], [], {
    silent: true,
    center: [7.21, 81.62, 1.14],
  })
  focus(tail, ...motorAt, coolerZ - 36.6, 1, -0.122, 158, 147, [2.91, 0.189, -0.108], [], { rear: true })
  focus(back, ...socketCenter, coolerZ - 37.5, -1, 0.126, 112, 99, [2.936, -0.176, 0.087], [], { rear: true })
  focus(b.vrm, 53.94, 57, z + 4.61, -1, 0.09, 82, 133, [-0.411, 0.33, -0.175], bare, { internal: true })
  focus(b.controller, 230.25, 81.88, z + 1.01, 1, 0.11, 33.8, 28.6, [-0.273, 0.071, -0.137], bare, silent)
  focus(b.fb, 222.06, 107.33, z + 1, 1, 0.15, 25.3, 21.5, [-0.328, 0.195, -0.125], bare, silent)
  focus(b.bios, 87.69, 50.69, z + 1.4, -1, 0.15, 30, 21, [-0.324, 0.081, -0.067], bare, silent)
  focus(b.ext, 217.54, 7.26, z + 3.11, 1, -0.12, 42, 29, [1.153, -0.154, -0.053], bare, silent)
  focus(b.ec, 241.55, 106.51, z + 1.01, 1, 0.13, 36.7, 32.4, [-0.281, -0.12, -0.102], bare, silent)
  focus(b.aura, 255.24, 110.49, z + 1, -1, -0.05, 26, 21, [-0.27, 0.06, -0.185], bare, silent)
  focus(b.sense, 228.86, 51.11, z + 1, 1, -0.05, 44.7, 37, [-0.371, 0.15, -0.095], bare, {
    ...silent,
    center: [229.47, 51.4, z + 1],
  })
  focus(b.rear, 180.94, 70.85, -30.83, 1, -0.08, 146, 136, [2.91, -0.15, 0.195], bare, {
    ...rear,
    center: [124, 68, -30],
  })
  for (const { p, x, y, w, h } of b.dram)
    focus(
      p,
      x,
      y,
      z + 1.126,
      1,
      0.15,
      h > w ? 27 : 30,
      25.2,
      [-0.21, 0.073, w > h ? -0.051 : y > 70 ? -1.57 : 1.57],
      bare,
      silent,
    )
  focus(chamber, 120.38, 69.95, z + 2.1, -1, 0.05, 362, 161, [2.71, -0.151, 0.087], [], {
    silent: true,
    isolate: 'vapor',
    center: [188, 69, coolerZ - 9],
  })
  focus(lights, 179, 1, coolerZ + 20, 1, 0.14, 382, 145, [1.181, -0.21, -0.054], [], {
    overview: true,
    center: [182, 8, coolerZ + 5],
  })
}
