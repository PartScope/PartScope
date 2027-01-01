import type { Radiator, Triple, RadiatorFan, Hose } from './types.ts'
// Datum of the legacy procedural drawing, shared with its geometry producer.
// Delivered packages provide their own rig.info.radiator. Never infer hole
// patterns from a size class, brand, envelope or nominal fan diameter.
export const liquidDrawing = (id: string) => id === 'waterforce'
export const fanCenters = [-25, 95, 215] as const
export const drawingY = -91.8,
  drawingZ = -75.8,
  tankX = 285.7
export function recipeLoop(): Radiator {
  const cx = 122.5,
    cy = 73
  const at: Triple = [fanCenters[1] - cx, cy - drawingY, drawingZ - 26.77]
  const fans = fanCenters.map((x, i): RadiatorFan => ({
    center: [x - cx, at[1], -62.78] as Triple,
    axis: [0, 0, 1],
    pitch: 105,
    frame: 'fan-frame-' + (i + 1),
    rotor: 'impeller-' + (i + 1),
  }))
  const holes = fans.flatMap((f) =>
    [-52.5, 52.5].flatMap((u) => [-52.5, 52.5].map((v): [number, number] => [f.center[0] - at[0] + u, v])),
  )
  // End caps stand 0.10 mm proud of the flange. A 3.10 mm cylinder
  // clears all twelve apertures to 3.23 mm in the recipe mesh.
  const mount = {
    version: 1,
    bore: 3.1,
    depth: 3.23,
    holes,
    fastener: { shaft: 2.9, major: 3, head: 7.36, height: 2.25, insert: 2.7, grade: 'inferred' },
  }
  const hoses = [0, 1].map((i): Hose => ({
    id: 'fep-' + (i + 1),
    mesh: 'FEP ' + (i + 1),
    fromOwner: 'card-port-' + i,
    toOwner: 'tank-port-' + i,
    from: [135.026, cy - 104.56 - 16 * i, 1.39],
    fromAxis: [1, 0, 0],
    to: [tankX - cx, at[1] - 34.31 + 68.62 * i, -57.412],
    toAxis: [0, 0, 1],
    radius: 6.235,
    nominal: 460,
    length: 460 - 12.796 - 11.478,
    collar: [
      { offset: 0, length: 11.59, radius: 7.3 },
      { offset: 11.575, length: 4.353, radius: 8.25 },
      { offset: 15.868, length: 2.57, radius: 9.42 },
    ],
    inletCollar: [
      { offset: 0, length: 5.46, radius: 6.81 },
      { offset: 5.48, length: 5.41, radius: 7.1 },
      { offset: 11.3, length: 18.979, radius: 7.06 },
    ],
  }))
  return {
    span: 360,
    at,
    into: [0, 0, 1],
    along: [1, 0, 0],
    center: [at[0] + 3.092, at[1], at[2] + 13.41],
    size: [396.29601, 120.00999, 26.82],
    stackDepth: 52.95289,
    parts: ['radiator', 'fan-frames', ...fans.map((f) => f.rotor)],
    fans,
    hoses,
    mount,
  }
}
