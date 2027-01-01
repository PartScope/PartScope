import type { FabricationFamily, GaugeReader, GaugeSpec, GaugePlan } from '../types.ts'
import { power12v2x6 } from './power.ts'
import { powerGauge } from './power-gauge.ts'
import { reverseHeaders, powerFootprint } from './power-profile.ts'
import { standards as powerStandards } from './power-standards.ts'
import { faces, faceIds, faceGauge } from './logic-face.ts'
import { packageStandards } from './package-standards.ts'
import { packageGauge } from './package-gauge.ts'
import { gddr7Id, gddr7Profile, makeGddr7 } from './gddr7.ts'
import { inspectPackage } from './package-gauge.ts'
import * as noctua from './noctua-standards.ts'
import * as pro6000 from './pro6000-standards.ts'
const packages = [
  ...noctua.noctuaStandards,
  ...pro6000.pro6000Standards,
  ...faces,
  ...packageStandards,
  { ...gddr7Profile, make: makeGddr7, validate: (bytes: Buffer) => inspectPackage(gddr7Id, bytes) },
]
const packageIds = packages.map((v) => v.id)
export const standards = [...powerStandards, ...packages]
export { headerPlacement, reverseHeaders, headerSize, headerCenter, powerFootprint } from './power-profile.ts'
export { powerGauge, validatePower12v2x6 } from './power-gauge.ts'
export { power12v2x6, reverseTerminals } from './power.ts'
import { pcieX16 } from './pcie.ts'
import { pcieX16Gauge } from './pcie-gauge.ts'
export { pcieX16, x16Pinout, x16Footprint, x16Envelope, x16Origin } from './pcie.ts'
export { pcieX16Gauge, validatePcieX16 } from './pcie-gauge.ts'
import { z } from 'zod'
import { need } from '../../util.ts'
export const graphicsDesigns = [
  'gpu-pcb',
  'pcie-x16',
  'power-12v2x6',
  'gpu-fcbga',
  'gpu-gddr7',
  'gpu-choke',
  'gpu-vrm',
  'gpu-port',
  ...packageIds,
]
export const graphicsGauges = [
  'pcie-x16',
  'power-12v2x6',
  'power-12v2x6-covered',
  'power-12v2x6-open',
  ...packageIds,
]
export const graphicsRequest = z
  .object({
    card: z.enum(['astral-5080', 'waterforce-5090']).optional(),
    version: z.string().min(1).max(120).optional(),
    orientation: z.enum(['normal', 'inverted']).optional(),
    type: z.enum(['dp', 'hdmi', 'hdmi-pair']).optional(),
  })
  .strict()
export async function graphicsSolid({
  f,
  p,
}: {
  f: FabricationFamily
  p: { design: string; graphics?: { version?: string; orientation?: string; card?: string } }
}) {
  const target =
    p.design === 'gpu-gddr7' ? gddr7Id : p.design === 'gpu-choke' ? 'choke-window-951-734' : p.design
  const pack = packages.find((v) => v.id === target)
  if (pack) {
    need(
      f.scope === 'common' &&
        f.footprint === pack.footprint &&
        (f.pins ?? null) === pack.pins &&
        (f.pitch ?? null) === pack.pitch,
      '公共封装、引脚或间距不对应 ' + p.design,
      422,
      'GAUGE',
    )
    return pack.make()
  }
  if (p.design === 'pcie-x16') {
    need(
      f.scope === 'common' && f.pins === 164 && f.pitch === 1,
      'CEM5 x16 需使用 164 针、1.00 mm 节距的公共件',
      422,
      'GAUGE',
    )
    return pcieX16()
  }
  if (p.design === 'power-12v2x6') {
    const header = Object.entries(reverseHeaders).find(([id]) => id === p.graphics?.card)?.[1]
    const version = p.graphics?.version || header?.version
    need(
      (version === 'covered' || version === 'open') && p.graphics?.orientation === 'inverted',
      '请选择反向插座和已核实的后盖版型',
      422,
      'GAUGE',
    )
    need(!p.graphics?.card || version === header?.version, '该产品使用的外壳与所选版型不符', 422, 'GAUGE')
    need(
      f.scope === 'common' && f.pins === 16 && f.pitch === 3 && f.footprint === powerFootprint(version),
      '请使用与后盖版本对应的 CEM 5.1 12V-2x6 反向公共件',
      422,
      'GAUGE',
    )
    return power12v2x6(version)
  }
  need(false, '显卡机械模型未完成验证 ' + p.design, 422, 'GAUGE')
}
export function graphicsGauge(io: GaugeReader, g: GaugeSpec, plan: GaugePlan, offset: number) {
  if (noctua.noctuaStandards.some((p) => p.id === g.type)) return noctua.noctuaGauge(io, g, plan, offset)
  if (pro6000.pro6000Standards.some((p) => p.id === g.type)) return pro6000.pro6000Gauge(io, g, plan)
  if (faceIds.includes(g.type)) return faceGauge(io, g, plan)
  if (packageIds.includes(g.type)) return packageGauge(io, g, plan)
  if (g.type === 'pcie-x16') return pcieX16Gauge(io, g, plan, offset)
  if (g.type.startsWith('power-12v2x6')) return powerGauge(io, g, plan, offset)
  need(false, '显卡量规未完成验证 ' + g.type, 422, 'GAUGE')
}
