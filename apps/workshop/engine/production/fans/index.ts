import type { FabricationFamily, FanRequest } from '../types.ts'
import { z } from 'zod'
import { need } from '../../util.ts'
export const fansDesigns = [
  'fan-frame',
  'fan-impeller',
  'fan-brace',
  'fan-cushion',
  'fan-hub',
  'fan-center-mirror',
  'fan-frame-strips',
  'fan-side-mirrors',
  'fan-speed-switch',
  'fan-key-top',
  'fan-key-bottom',
]
export const fansGauges = ['fan-mechanical']
export const fansRequest = z
  .object({
    product: z.enum(['fan', 'p12-max', 'p12-max-dbb', 'sw4-pro', 't30', 'sl-inf']),
    part: z.enum([
      'frame',
      'impeller',
      'brace',
      'cushion',
      'hub',
      'center-mirror',
      'frame-strips',
      'side-mirrors',
      'speed-switch',
      'key-top',
      'key-bottom',
    ]),
  })
  .strict()
import { catalog, fromRequest } from './catalog.ts'
import { buildFan as legacyBuild } from './assembly.ts'
import { buildSW } from './sw.ts'
import { buildSL, buildSLFrameV1 } from './sl.ts'
import { slLegacyFrame } from './sl-catalog.ts'
export { opticalLayout } from './sl-catalog.ts'
import { validateFan } from './gauge.ts'
export { fanKits } from './catalog.ts'
export { fansGauge, validateFan } from './gauge.ts'
export const buildFan = (shape: string, role: string) =>
  shape === 'infinity' ? buildSL(role) : shape === 'wings' ? buildSW(role) : legacyBuild(shape, role)
export const standards = catalog.map((e) => ({
  ...e,
  make: e === slLegacyFrame ? buildSLFrameV1 : () => buildFan(e.shape, e.role),
  validate: (bytes: Buffer) => validateFan(bytes, e),
}))
export async function fansSolid({
  f,
  p,
}: {
  f: FabricationFamily
  p: { design: string; fans?: FanRequest }
}) {
  const current = fromRequest(p.fans)
  const legacy =
    current.shape === 'infinity' && current.role === 'frame' && f.footprint === slLegacyFrame.footprint
  const e = legacy ? slLegacyFrame : current
  need(
    f.scope === 'common' &&
      f.pins == null &&
      f.pitch == null &&
      f.footprint === e.footprint &&
      p.design === 'fan-' + e.role,
    '纯机械风扇公共件封装、工艺或针脚声明错误',
    422,
    'GAUGE',
  )
  return legacy ? buildSLFrameV1() : buildFan(e.shape, e.role)
}
