import { sample } from './mesh.ts'
import type { Vector } from '../project-types.ts'
import type { SurfaceStyle } from '../stock/shape.ts'
// Reusable board-side package profiles. XY from the manufacturer's package,
// Z includes an explicitly modelled seating allowance, never a usable gauge
// of clearance. No terminal positions are invented for a hidden BGA.
import type { Library } from '../library.ts'
import { solids } from './solids.ts'
import { importShape, preview, register, catalog, stored } from '../stock/registry.ts'
import { need } from '../util.ts'
const body: SurfaceStyle = [[0.039, 0.039, 0.041], 0.015, 0.59]
const substrate: SurfaceStyle = [[0.016, 0.023, 0.021], 0.02, 0.47]
const edge: SurfaceStyle = [[0.077, 0.061, 0.038], 0.15, 0.51]
const lead: SurfaceStyle = [[0.4, 0.395, 0.372], 0.91, 0.26]
const solder: SurfaceStyle = [[0.493, 0.492, 0.469], 0.85, 0.28]
const type = 'PartScope/appearance/1 '
export const definitions = {
  ps7101: {
    id: 'ps7101-fccsp77',
    version: '1.0.0',
    title: 'Phison PS7101 · FCCSP 77 · 8 × 5 mm',
    footprint: 'FCCSP-77-8x5-PS7101',
    mpn: ['PS7101-S1', 'PS7101'],
    aliases: ['PCIe 5.0 MUX DEMUX', 'Redriver'],
    note: '双通道线性再驱动器带复用。8 × 5 mm。外观件，含基板，焊后高度估值。未取得 77 球底图，不生成或声明可电测球位。',
    revision: type + 'PS7101 040725 p.2',
    url: 'https://www.phison.com/redriver-ic/',
    size: [8, 5, 0.86],
    roles: ['packageBase', 'fr4Cut', 'mould'],
    async make() {
      const s = solids()
      s.rect('organic', 0, 0, 0.083, 7.992, 4.992, 0.166, 0.028, substrate)
      s.rect('FR4', 0, 0, 0.065, 8, 5, 0.036, 0.008, edge)
      s.rect('resin', 0, 0, 0.513, 7.982, 4.982, 0.694, 0.061, body)
      return (await s.write()).bytes
    },
  },
  xeb24: {
    id: 'xeb24-2p5-035',
    version: '1.0.0',
    title: 'XEB24 · X1QFN · 2.5 × 2.5 mm',
    footprint: 'X1QFN-24-XEB-2.5x2.5-P0.35',
    mpn: ['PI2DBS32212XEBEX'],
    aliases: ['XEB24', 'PI2DBS32212', 'X1QFN24'],
    note: '图 8 的 24 端子，7+5+7+5，0.35 mm 节距，1.40 mm 散热焊盘带方向切角。以相片方向放置，长边 7 个端子竖向排列。0.45 mm 封装加可见锡脚。仅作外观参考。',
    revision: type + 'Diodes PD-2243 p.8',
    pins: 24,
    pitch: 0.35,
    url: 'https://www.diodes.com/datasheet/download/PI2DBS32212.pdf#page=8',
    size: [2.71, 2.71, 0.505],
    roles: ['mould', 'nickel', 'solder'],
    async make() {
      const s = solids(),
        z = 0.055
      s.rect('resin', 0, 0, z + 0.235, 2.5, 2.5, 0.43, 0.033, body)
      // Rotated package. Top index near bottom left in the reference macro.
      for (const side of [-1, 1])
        for (const vertical of [true, false]) {
          const d = vertical ? 3 : 2
          const rect = (
            name: string,
            b: number,
            v: number,
            depth: number,
            w: number,
            h: number,
            r: number,
            style: SurfaceStyle,
          ) =>
            s.rect(
              name,
              vertical ? b * side : y,
              vertical ? y : b * side,
              v,
              vertical ? w : h,
              vertical ? h : w,
              depth,
              r,
              style,
            )
          let y: number
          for (let i = -d; i <= d; i++) {
            y = i * 0.35
            rect('nickel', 1.125, z + 0.0635, 0.127, 0.25, 0.17, 0.021, lead)
            rect('tin', 1.174, 0.028, 0.056, 0.362, 0.174, 0.021, solder)
            rect('tin', 1.297, 0.075, 0.112, 0.116, 0.171, 0.049, solder)
          }
        }
      const base: [number, number][] = [
        [-0.7, 0.35],
        [-0.35, 0.7],
        [0.7, 0.7],
        [0.7, -0.7],
        [-0.7, -0.7],
      ]
      // Place the centre land underneath. The measured height does not imply
      // an electrical net assignment or certify the solder profile.
      const fill = base.map(([x, y]): Vector => [x, -y, z]),
        cap = fill.map(([x, y]): Vector => [x, y, z + 0.02])
      s.poly(
        'nickel',
        [...fill, ...cap],
        [
          [4, 3, 2, 1, 0],
          [5, 6, 7, 8, 9],
          ...[0, 1, 2, 3, 4].map((i) => [i, (i + 1) % 5, ((i + 1) % 5) + 5, i + 5]),
        ],
        lead,
      )
      return (await s.write()).bytes
    },
  },
}
export async function stagePackages(lib: Library, session: string) {
  const rows: {
    family: string
    sheet: Buffer
    model: string
    key: string
    ticket?: string
    roles: string[]
    dimensions: Vector
  }[] = []
  for (const [family, { make, size, roles, ...fields }] of Object.entries(definitions)) {
    const key = 'local.' + fields.id + '@' + fields.version
    const existing = catalog(lib).find((v) => v.key === key)
    const r = existing
      ? stored(lib, key)
      : await importShape(
          lib,
          session,
          {
            ...fields,
            group: 'semiconductor',
            mount: 'smd',
            license: 'author',
            credit: 'PartScope · 实物封装库',
            format: 'glb',
          },
          await make(),
        )
    need(
      r.license === 'author' &&
        r.revision === fields.revision &&
        r.size.every((v, i) => Math.abs(v - sample(size, i)) < 0.002),
      '封装尺寸或版本异常 ' + key + ' ' + r.size,
    )
    const ticket = 'ticket' in r && typeof r.ticket === 'string' ? r.ticket : undefined
    const sheet = await preview(lib, session, ticket || key)
    rows.push({ family, sheet: sheet.png, model: r.model, key, ticket, roles, dimensions: r.size })
  }
  return rows
}
export function confirmPackage(
  lib: Library,
  session: string,
  row: Pick<Awaited<ReturnType<typeof stagePackages>>[number], 'ticket' | 'key' | 'model'>,
  review: string,
) {
  return row.ticket
    ? register(lib, session, { ticket: row.ticket, expected: row.model, review })
    : stored(lib, row.key)
}
