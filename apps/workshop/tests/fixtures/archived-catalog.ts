import type { RecipeProduct } from '../../engine/samples/source.ts'
import type { RecipeContext } from '@partscope/renderer/recipes/types'
import * as T from 'three'

// Synthetic records for the retired sample-reader format. Only the identifiers
// and relationships exercised by the tests are meaningful. Never install them.
function record(id: string, kind: 'ram' | 'ssd' | 'fan'): RecipeProduct {
  return {
    id,
    kind,
    name: 'Test ' + id,
    brand: 'Fixture',
    type: kind === 'ssd' ? 4 : kind === 'ram' ? 3 : 5,
    _bundle: { version: '1.0.0', source: 'fixture' },
    url: 'https://example.org/fixtures/' + id,
    parts: [['Test part', 'Archived sample', 'Synthetic assembly']],
    specs: [],
    tags: ['test'],
    recipe: { engine: 'partscope/recipe@1' },
  }
}
type Drive = NonNullable<RecipeProduct['drive']>
function drive(id: string, props: Partial<Drive> = {}, family?: string): RecipeProduct {
  const d: Drive = {
    form: 'M.2',
    key: 'M',
    sku: id,
    controller: id,
    maker: 'Lab',
    ctrlMark: '',
    flashMark: '',
    memory: 'Lab',
    nand: '',
    cell: 'TLC',
    cacheMark: '',
    packages: 2,
    ...props,
  }
  return { ...record(id, 'ssd'), brand: d.maker, drive: d, ctl: d.controller, family, size: [80, 22, 2.4] }
}
function dimm(id: string, ic: string, die: string, pmic?: string): RecipeProduct {
  return {
    ...record(id, 'ram'),
    generation: 'DDR5',
    memory: 'Lab',
    cell: '16Gb',
    die,
    module: { gen: 5, mark: '', ic, die, memory: 'Lab', pmic: 'PMIC', count: 8, bits: 16 },
    specs: pmic ? [['Components', [['电源管理', pmic]]]] : [],
  }
}
export function archiveCatalog() {
  const products = [
    drive('ssd', {
      maker: 'Samsung',
      controller: 'Pascal',
      ctrlMark: 'S4LV008',
      flashMark: 'K9DVGY8JRD-DCK0',
    }),
    drive('mx500-010', { controller: 'A', sku: 'MX500' }, 'mx500'),
    drive('mx500-033', { controller: 'B', sku: 'MX500', flashMark: 'group-1' }, 'mx500'),
    drive('kc600', { controller: 'B', flashMark: 'group-1' }),
    drive('h10', { hybrid: true, aux: 'cache' }),
    drive('lc9', { packages: 0 }),
    drive('p5520', { packages: 0 }),
    drive('p5800x', { controller: 'Optane', nand: '第二代 3D XPoint', cell: '3D XPoint' }),
    drive('p5801x', { controller: 'Optane', nand: '第二代 3D XPoint', cell: '3D XPoint' }),
    drive('tiplus7100-2t', {}, '7100'),
    drive('tiplus7100-1t', {}, '7100'),
    drive('9550-pro', { controller: '未知' }),
    drive('6600-ion', { controller: '未知' }),
    drive('860-m2', { controller: 'C' }),
    drive('860-pro-4t', { controller: 'C' }),
    drive('p5-plus', { nand: 'B47R' }),
    drive('firecuda-530', { nand: 'B47R' }),
    drive('renegade-g5', { nand: 'BiCS8' }),
    drive('same-tech-a', { nand: 'BiCS8' }),
    drive('same-tech-b', { nand: 'BiCS8' }),
    dimm('sam-udimm', 'K4RAH086VB', 'A'),
    dimm('z5-s36', 'K4RAH086VB', 'A', 'P-1'),
    dimm('z5-neo-48', 'IC-2', 'B', 'P-1'),
    dimm('lancer-8400', 'IC-3', 'B'),
    dimm('expert-64', 'IC-4', 'C'),
    drive('cache-a', { cacheMark: 'die-stamp' }),
    drive('cache-b', { cacheMark: 'die-stamp' }),
    drive('cache-c', { cacheMark: 'die-stamp' }),
    drive('hmb', { hmb: true, cacheMark: 'die-stamp' }),
    drive('controller-a', { controller: 'D' }),
    drive('controller-b', { controller: 'D' }),
    drive('uncertain', { controller: 'D', inferred: true }),
    ...Array.from({ length: 6 }, (_, i) => record('fan-' + i, 'fan')),
  ]
  for (const row of products) if (row.drive?.nand) row.flash = row.drive.nand
  return { root: 'fixture', revision: 41, products }
}

// A small physical coupon. Use real tessellation, placement, clearance,
// GLB export and preview rendering without depending on a private mesh.
export function archivedBoard({ id, part, pcb, settings, add }: RecipeContext) {
  if (id !== 'ssd') throw Error('Unexpected archive preview ' + id)
  const board = new T.Shape()
  board.moveTo(-40, -11)
  board.lineTo(40, -11)
  board.lineTo(40, 11)
  board.lineTo(-40, 11)
  board.closePath()
  const hole = new T.Path()
  hole.absarc(35, 0, 1.65, 0, 2 * Math.PI, true)
  board.holes.push(hole)
  settings.bores = [{ x: 75, y: 11, r: 1.65 }]
  add(
    pcb,
    new T.ExtrudeGeometry(board, { depth: 0.8, bevelEnabled: false, curveSegments: 32 }),
    new T.MeshStandardMaterial({ color: 0x143c38 }),
    40,
    11,
    -0.4,
  )
  const chip = (key: string, kind: string, i: number, x: number, y: number, w: number, h: number) => {
    const p = part(key, 4)
    const mesh = add(
      p,
      new T.BoxGeometry(w, h, 0.8),
      new T.MeshStandardMaterial({ color: 0x353635 }),
      x,
      y,
      0.84,
    )
    mesh.userData.samplePart = { kind, index: i }
    mesh.name = key + '-' + i
  }
  chip('controller', 'bga', 1, 12, 11, 10, 12)
  chip('nand', 'bga', 1, 32, 11, 13, 16)
  chip('nand', 'bga', 2, 54, 11, 13, 16)
  for (let i = 0; i < 4; i++) chip('power', 'mlcc', i + 1, 20, 5 + 4 * i, 1, 2)
  add(
    part('ssd-label', 8),
    new T.BoxGeometry(58, 18, 0.08),
    new T.MeshStandardMaterial({ color: 0xd8dddf }),
    34,
    11,
    1.32,
  )
}
