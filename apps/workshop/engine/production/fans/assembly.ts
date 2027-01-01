import {
  bodyMesh,
  attribute,
  positionData,
  sample,
  material,
  stockBuffer,
  checked,
  axisMap,
} from '../mesh.ts'
import type { SolidBody } from '../types.ts'
import type { RotorForm } from './types.ts'
import sharp from 'sharp'
import { readGLB, io } from '../../stock/shape.ts'
import { paint, dieTool } from './tooling.ts'
import { impeller } from './rotor.ts'
import { frame, cushion, brace, hub } from './cage.ts'
import { requireValue } from '../../util.ts'

const hw = 'https://www.hwcooling.net/'
const noctuaSources = [
  {
    title: 'Noctua · NF-A12x25 PWM engineering sheet, dimensions',
    url: 'https://cdn.noctua.at/media/72046e88/Noctua%20NF-A12x25%20PWM%20Specification.pdf?download=true',
    page: 2,
  },
  { title: 'Noctua · NF-A12x25 PWM', url: 'https://www.noctua.at/en/products/nf-a12x25-pwm/specifications' },
  {
    title: 'HWCooling · intake / exhaust and close-up of fins',
    url: hw + 'en/noctua-nf-a12x25-pwm-the-most-fine-tuned-fan-of-its-kind/',
  },
  {
    title: 'HWCooling · intake, figure 02',
    url: hw + 'wp-content/uploads/2022/08/noctua-nf-a12x25-pwm_02.jpg',
  },
  {
    title: 'HWCooling · exhaust, figure 03',
    url: hw + 'wp-content/uploads/2022/08/noctua-nf-a12x25-pwm_03.jpg',
  },
]
const arcticSources = [
  {
    title: 'ARCTIC · P12 Max, ACFAN00280A mechanical drawing',
    url: 'https://www.arctic.de/media/3d/1d/c2/1705490814/Spec_Sheet_P12_Max_EN.pdf',
    page: 2,
  },
  {
    title: 'HWCooling · ARCTIC P12 Max front and back',
    url: hw + 'en/arctic-p12-max-five-blades-pushed-to-the-limit-review/',
  },
  {
    title: 'HWCooling · intake, figure 02',
    url: hw + 'wp-content/uploads/2025/05/arctic-p12-max_02-scaled.jpg',
  },
  {
    title: 'HWCooling · exhaust, figure 03',
    url: hw + 'wp-content/uploads/2025/05/arctic-p12-max_03-scaled.jpg',
  },
]
const styles = {
  'frame PBT ABS GF30': paint('#e7c8a5', 0.416),
  'fan frame': paint('#25282c', 0.493),
  'Sterrox LCP GF30': paint('#763d35', 0.404),
  'Sterrox ribs': paint('#763d35', 0.41),
  'impeller PBT': paint('#222428', 0.484),
  'rotor collar': paint('#242428', 0.47),
  'brass insert': paint('#c09b55', 0.27, 0.88),
  steel: paint('#a7a6a1', 0.29, 0.87),
  'rotor label': paint('#202327', 0.488),
  'embossed ink': paint('#b7c1c5', 0.477, 0.13),
}
export const forms = {
  noctua: {
    name: 'NF-A12x25 PWM',
    mpn: 'NF-A12x25 PWM',
    slug: 'nf-a12x25',
    shape: 'noctua' as const,
    sources: noctuaSources,
    width: 120,
    depth: 25,
    total: 27,
    rim: 12.5,
    pitch: 105,
    bore: 4.3,
    count: 9,
    hub: 25.74,
    tip: 55.05,
    wall: 55.55,
    mouth: 58.29,
    section: [15.25, 16.86],
    frame: 'frame PBT ABS GF30',
    blade: 'Sterrox LCP GF30',
    pad: '#71382e',
    label: '#552321',
    rear: -12.38,
    wire: [
      [-1.2, -24.9, -11.55],
      [-8.6, -32, -11.6],
      [-17.4, -45, -11.6],
      [-21.3, -50, -11.8],
      [-26.5, -58, -13.05],
      [-26.5, -61, -13],
    ],
  },
  arctic: {
    name: 'P12 Max',
    mpn: 'ACFAN00280A',
    slug: 'p12-max',
    shape: 'arctic' as const,
    sources: arcticSources,
    width: 120,
    depth: 25,
    total: 25,
    rim: 12.218,
    pitch: 105,
    bore: 4.4,
    count: 5,
    hub: 21,
    tip: 56.21,
    wall: 57.28,
    mouth: 58.46,
    hoop: [55.06, 56.21],
    section: [15.57, 16.21],
    frame: 'fan frame',
    blade: 'impeller PBT',
    pad: '#525b5b',
    label: '#2a2b30',
    rear: -12.27,
    wire: [
      [20.7, -2.9, -11.6],
      [32, -11, -11.6],
      [45, -21.5, -11.6],
      [55, -29, -12.8],
      [60, -29.3, -12.8],
    ],
  },
}
export const buildParts = { frame, impeller, brace, cushion, hub }
export const roles = Object.keys(buildParts) as (keyof typeof buildParts)[]
export async function buildFan(shape: string, part: string) {
  const f = requireValue(Object.entries(forms).find(([key]) => key === shape)?.[1], '风扇外形未确认 ' + shape)
  const build = requireValue(
    Object.entries(buildParts).find(([key]) => key === part)?.[1],
    '风扇部件未确认 ' + part,
  )
  const d = dieTool({ ...styles, 'fan silicone': paint(f.pad, 0.672), 'fan label': paint(f.label, 0.492) })
  build(d, f)
  return faceAndPrint(await d.write(), { rear: !['frame', 'impeller'].includes(part), part, f })
}
export async function faceAndPrint(
  data: SolidBody,
  { rear, part, f }: { rear: boolean; part: string; f: RotorForm },
) {
  const print =
    part === 'hub' ||
    (part === 'impeller' && (f.shape === 'arctic' || f.shape === 'wings')) ||
    (part === 'frame' && f.shape === 'wings')
  if (!rear && !print) return data
  const { doc, scene } = await readGLB(data.bytes)
  const mesh = bodyMesh(scene)
  for (const p of mesh.listPrimitives()) {
    const m = material(p)
    // Stock back-side parts present their working face toward +Z before
    // the standard assembly transform. The photograph is mirrored in X.
    if (rear)
      for (const k of ['POSITION', 'NORMAL']) {
        const values = attribute(p, k)
        for (let i = 0; i < values.length; i++) if (i % 3) values[i] = -sample(values, i)
      }
    if (!print || !['fan label', 'rotor label', 'side label'].includes(m.getName())) continue
    const v = positionData(p),
      uv = new Float32Array((v.length / 3) * 2)
    const diameter = part === 'hub' ? data.size[0] : f.printDiameter || 37.74
    for (let i = 0; i < v.length; i += 3) {
      if (part === 'frame') {
        // The four recessed side plates are oriented radially in the mould.
        const x = sample(v, i) * 1000,
          y = sample(v, i + 1) * 1000
        uv[(i / 3) * 2] = 0.5 + (Math.abs(y) > Math.abs(x) ? -Math.sign(y) * x : Math.sign(x) * y) / 32.5
        uv[(i / 3) * 2 + 1] = 0.5 - (sample(v, i + 2) * 1000) / 7.16
        continue
      }
      uv[(i / 3) * 2] =
        0.5 + ((rear ? -1 : 1) * (sample(v, i) * 1000 - (f.shape === 'wings' ? data.datum[0] : 0))) / diameter
      uv[(i / 3) * 2 + 1] =
        0.5 +
        ((rear ? 1 : -1) * sample(v, i + 1) * 1000 + (f.shape === 'wings' ? data.datum[1] : 0)) / diameter
    }
    const map = doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(stockBuffer(doc))
    p.setAttribute('TEXCOORD_0', map)
    // The label's photographed cut edge is darker than its main stock.
    // Preserve the actual print substrate and its UVs through GLB pruning.
    const side = 256,
      base = parseInt((rear ? f.label : '#202327').slice(1), 16)
    const pixels = Buffer.alloc(side * side * 3)
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const r = Math.hypot(x + 0.5 - side / 2, y + 0.5 - side / 2) / (side / 2)
        const colour = r > 0.974 ? (f.shape === 'noctua' ? 0x3d201f : 0x1a1c20) : base
        pixels.writeUIntBE(colour, 3 * (side * y + x), 3)
      }
    const png = await sharp(pixels, { raw: { width: side, height: side, channels: 3 } })
      .png()
      .toBuffer()
    const ink = doc.createTexture('print surface').setImage(png).setMimeType('image/png')
    m.setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(ink)
    checked(m.getBaseColorTextureInfo()).setWrapS(33071).setWrapT(33071)
  }
  data.bytes = Buffer.from(await io().writeBinary(doc))
  if (rear) data.datum = axisMap((i) => (i ? -data.datum[i] : data.datum[i]))
  return data
}
