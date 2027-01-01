import type { Triple } from '@partscope/fit/types'
import type { RecipeKit } from './types.ts'
import { waterBoard, socket, topZ as z } from './water-pcb.ts'
import { waterCase } from './water-case.ts'
import { waterBlock } from './water-block.ts'
import { loop, radiatorCentre } from './water-loop.ts'

export function waterGpu(k: RecipeKit) {
  const { focus, settings } = k
  const b = waterBoard(k)
  const { shell, back, lit } = waterCase(k)
  const cooler = waterBlock(k, b)
  const { rad, fans, rotors, hoses } = loop(k, lit)
  const rot = [fans, ...rotors].map((g) => g.name),
    top = [rad.name, ...rot],
    bare = [...top, 'shroud', 'carrier', 'view-port', 'backplate', 'cold-plate', 'hoses']
  const silent = { silent: true, internal: true }
  settings.homePivot = [150, -8, -31]
  settings.sceneRadius = 422
  settings.uncover = bare
  settings.insidePivot = [124, 74, z]
  settings.insideFit = [285, 186]
  settings.explodedPivot = [157, -14, 52]
  settings.openPitch = 1.314
  settings.reverseX = true
  focus(shell, 116.36, 63.5, 17, -1, -0.133, 291, 177, [0.362, 0.479, 0.165], top, { center: [127, 73, -1] })
  focus(rad, 145.14, radiatorCentre[1], -75.5, -1, -0.151, 429, 173, [0.265, 0.177, 0.078], rot, {
    isolate: rad.name,
    center: [95, -91.8, -81],
  })
  focus(b.edge, 98.61, 142.23, z, -1, 0.131, 114, 43, [-0.351, 0.131, -0.085], bare, { internal: true })
  focus(b.gpu, ...socket, z + 2.04, -1, -0.116, 83, 68, [-0.289, 0.193, -0.1], bare, { internal: true })
  focus(
    b.memory[13]!.p,
    b.memory[13]!.x,
    b.memory[13]!.y,
    z + 1.136,
    1,
    -0.119,
    125,
    100,
    [-0.195, -0.116, -0.055],
    bare,
    {
      internal: true,
      center: [116.7, 73, z + 1],
    },
  )
  focus(b.power, 217.42, 8.63, z + 5.24, 1, -0.156, 34.1, 22.6, [-1.453, 0.09, Math.PI + 0.021], bare, {
    internal: true,
    center: [217.42, 8.94, z + 5.19],
  })
  focus(b.io, 6.32, 92.7, -5.2, -1, 0.04, 89, 148, [0.038, 1.427, 0.035], top, {
    silent: true,
    center: [6.81, 92, 0.37],
  })
  focus(
    rotors[1]!,
    radiatorCentre[0],
    radiatorCentre[1],
    -51,
    1,
    -0.106,
    158,
    141,
    [0.286, 0.14, 0.069],
    [],
    {
      silent: true,
      isolate: top,
    },
  )
  focus(back, ...socket, -17.31, -1, 0.076, 271, 166, [2.997, -0.217, 0.086], top, {
    rear: true,
    center: [124, 72, -6],
  })
  focus(b.vrm, 51.4, 65.76, z + 4.71, -1, 0.132, 232, 151, [-0.206, 0.153, -0.038], bare, {
    internal: true,
    center: [128.2, 73.6, z + 3.21],
  })
  focus(b.ctrl, 22.64, 25.11, z + 1.17, -1, 0.142, 28.91, 22.6, [-0.311, 0.086, -0.099], bare, silent)
  focus(b.led, 215.53, 78.46, z + 1.51, 1, 0.146, 26, 21.24, [-0.288, -0.156, -0.085], bare, silent)
  focus(b.spare, 230.26, 111.4, z + 0.16, 1, 0.12, 38.54, 31.21, [-0.223, -0.123, -0.124], bare, silent)
  focus(b.pwm, 222.76, 96.54, z + 5.84, 1, 0.12, 51.54, 48.13, [-0.469, -0.311, -0.156], bare, {
    ...silent,
    center: [227, 111, z + 2.84],
  })
  focus(cooler, ...socket, z + 2.16, -1, 0.12, 221, 151, [2.838, -0.142, 0.116], [], {
    silent: true,
    isolate: 'cold-plate',
    center: [125, 72, -4],
  })
  focus(hoses, 307, 103, 1.62, 1, 0.13, 282, 358, [0.074, 0.041, -0.031], [], {
    silent: true,
    center: [317, -21, -3],
  })
  for (const { p, x, y, w, h } of b.memory)
    focus(
      p,
      x,
      y,
      z + 1.15,
      1,
      0.128,
      h > w ? 29 : 32.76,
      26.71,
      [-0.177, 0.097, h > w ? 1.57 : x < 100 ? Math.PI - 0.04 : -0.04],
      bare,
      silent,
    )
  // The five banks have distinct nodes so a ray on the right bank stays
  // there. All views remove the plate together with its thermal compound.
  // Side banks are narrow, tall rows; the last two below the GPU are best
  // read with a quarter turn matching their physical 270° print rotation.
  const views: [number, number, number, number, number, number, Triple][] = [
    [51.4, 65.76, 51.8, 70.32, 58, 121, [-0.209, 0.243, -0.027]],
    [181.6, 90.57, 181.6, 73.77, 57, 130, [-0.201, -0.185, 0.029]],
    [102.25, 24.79, 116.6, 28.19, 100, 39, [-0.238, 0.096, -0.021]],
    [76.83, 113.45, 116.9, 113.5, 41, 105, [-0.221, 0.067, -Math.PI / 2]],
    [211.98, 34.47, 211.98, 38.67, 31, 30, [-0.263, -0.196, 0.001]],
  ]
  for (const [i, [x, y, mx, my, w, h, angles]] of views.entries()) {
    focus(b.inductorParts[i]!, x, y, z + 4.63, i === 0 ? -1 : 1, 0.128, w, h, angles, bare, {
      ...silent,
      center: [mx, my, z + 4.56],
    })
  }
  if (lit) settings.light!(true, 0.001)
}
