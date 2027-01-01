import type { PinnedStep } from './build-stock.ts'
import { at } from '../engine/coordinates.ts'
type Step = Omit<PinnedStep, 'sha256' | 'url' | 'credit'> &
  Partial<Pick<PinnedStep, 'sha256' | 'url' | 'credit'>> & { local?: undefined }
interface License {
  local: string
  path: string
  sha256?: string
  url?: string
  credit?: string
}
// Maintainer tool. No runs from the web player; use the pinned revision to reproduce.
import fs from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
const root = fileURLToPath(new URL('../parts/', import.meta.url))
const rev = '4a6e8abdfbf6755da658a166776997053f93cb63'
const origin = 'https://gitlab.com/kicad/libraries/kicad-packages3D'
const sha = (v: Buffer) => createHash('sha256').update(v).digest('hex')
const files: Step[] = []
const folder = resolve(root, 'kicad')
fs.mkdirSync(folder, { recursive: true })
function add(
  id: string,
  group: string,
  title: string,
  family: string,
  footprint: string,
  mount: string,
  pins: number,
  pitch: number | null,
  aliases: string[],
) {
  const path = family + '.3dshapes/' + footprint + '.step'
  files.push({
    id: 'kicad.' + id,
    version: '1.0.0',
    group,
    title,
    footprint,
    mount,
    pins,
    pitch,
    aliases: [footprint, family + ':' + footprint, ...aliases],
    path,
  })
}
const c = ['0201_0603', '0402_1005', '0603_1608', '0805_2012', '1206_3216', '1210_3225']
for (const [l, dir, cn, kind] of [
  ['R', 'Resistor_SMD', '贴片电阻', 'resistor'],
  ['C', 'Capacitor_SMD', '贴片电容', 'capacitor'],
  ['L', 'Inductor_SMD', '片式电感', 'inductor'],
  ['LED', 'LED_SMD', '贴片 LED', 'led'],
] as const) {
  for (const size of c.slice(0, l === 'LED' ? 4 : l === 'L' ? 5 : 6)) {
    const [a, b] = size.split('_')
    add(
      l.toLowerCase() + '-' + a,
      kind,
      cn + ' ' + a + ' / ' + b,
      dir,
      l + '_' + size + 'Metric',
      'smd',
      2,
      null,
      [l + a, l + '_' + a, l + '-' + a, l + b + 'M', l + '_' + b + 'Metric', l + '_' + a + '_' + b],
    )
  }
}
for (const count of [3, 5, 6, 8]) {
  const name = 'SOT-23-' + count
  add(
    name.toLowerCase(),
    'semiconductor',
    name,
    'Package_TO_SOT_SMD',
    name,
    'smd',
    count,
    count <= 3 ? 0.95 : count <= 6 ? 0.95 : 0.65,
    ['SOT23-' + count, ...(count === 3 ? ['SOT23', 'SOT-23'] : [])],
  )
}
for (const [r, ns] of [
  [1, [2, 3, 4, 5, 6, 8, 10]],
  [2, [2, 3, 4, 5, 6, 7, 8, 10]],
] as const) {
  for (const n of ns) {
    const dim = r + 'x' + String(n).padStart(2, '0'),
      id = r + 'x' + n
    const key = 'PinHeader_' + dim + '_P2.54mm_Vertical'
    add(
      'ph-' + id + '-254',
      'pinHeader',
      r + ' × ' + n + ' 直排针 · 2.54 mm',
      'Connector_PinHeader_2.54mm',
      key,
      'tht',
      r * n,
      2.54,
      ['HDR_' + id + '_P2.54', 'PH' + id + '_2.54', 'PinHeader_' + id + '_P2.54mm_Vertical'],
    )
  }
}
for (const [name, pins, pitch] of [
  ['SOIC-8_3.9x4.9mm_P1.27mm', 8, 1.27],
  ['SOIC-16_3.9x9.9mm_P1.27mm', 16, 1.27],
  ['TSSOP-16_4.4x5mm_P0.65mm', 16, 0.65],
  ['TSSOP-8_3x3mm_P0.65mm', 8, 0.65],
] as const) {
  add(
    at(name.split('_'), 0).toLowerCase(),
    'semiconductor',
    name.replaceAll('_', ' '),
    'Package_SO',
    name,
    'smd',
    pins,
    pitch,
    [],
  )
}
async function retrieve(file: Step | License) {
  const target = resolve(folder, file.local ?? file.footprint + '.step')
  const url = origin + '/-/raw/' + rev + '/' + file.path
  if (!fs.existsSync(target)) {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(20000) })
        if (r.status === 404) {
          console.log('missing', file.path)
          return
        }
        if (!r.ok) throw Error('HTTP ' + r.status)
        const bytes = Buffer.from(await r.arrayBuffer())
        if (
          file.local
            ? !bytes.toString().match(/KiCad Libraries License/)
            : !bytes.toString('ascii', 0, 30).includes('ISO-10303-21')
        )
          throw Error('unexpected file type')
        fs.writeFileSync(target, bytes)
        break
      } catch (e) {
        if (i === 2) throw e
        await new Promise((ok) => setTimeout(ok, 800 * (i + 1)))
      }
    }
  }
  const bytes = fs.readFileSync(target)
  file.sha256 = sha(bytes)
  file.url = url
  file.credit = bytes
    .toString('utf8', 0, 1300)
    .split('\n')
    .find((l) => l.includes('Copyright'))
    ?.replace(/^[\s*]+/, '')
    .trim()
  return file
}
await retrieve({ path: 'LICENSE.md', local: 'LICENSE.md' })
let k = 0
await Promise.all(
  Array.from({ length: 3 }, async () => {
    while (k < files.length) await retrieve(at(files, k++))
  }),
)
const lock = files.filter((f) => f.sha256)
fs.writeFileSync(
  resolve(root, 'kicad.lock.json'),
  JSON.stringify({ origin, rev, files: lock }, null, 2) + '\n',
)
console.log(lock.length, 'STEP files from', origin, rev)
