import type { Library } from '../engine/library.ts'
interface Pinned {
  key: string
  model: string
  datum: number[]
  size: number[]
}
import type { StockPlacement } from '../engine/project-types.ts'
import { at } from './coordinates.ts'
import type { Body, Drawing, BoardDimensions } from './solids.ts'
// One factory instance per board. No project shares geometry, material atlases or stock placements.
import { stored } from '../engine/stock/registry.ts'
import { arrays } from '../engine/stock/shape.ts'
export async function stockAdapter(
  context: { lib: Library },
  dimensions: BoardDimensions,
  solids: Drawing,
  extraPins: string[] = [],
) {
  const { lib } = context
  const { L, T, zShift } = dimensions
  const { plane } = solids

  const pinned = [
    'kicad.c-0402',
    'kicad.c-0603',
    'kicad.c-0805',
    'kicad.r-0402',
    'kicad.r-0603',
    'kicad.ph-1x2-254',
    'kicad.ph-1x4-254',
    'ps.argb-3',
    'ps.usb2-9',
    'ps.front-9',
    'ps.tpm-11',
    'ps.dash-13',
    'ps.audio-9',
    'ps.fan-4',
    'ps.fan-4-gray',
    'ps.flow-3',
  ]
  const cache = new Map<string, Pinned & { groups: Awaited<ReturnType<typeof arrays>> }>()
  for (const pin of new Set([...pinned, ...extraPins])) {
    const [key, version = '1.0.0'] = pin.split('@')
    if (!key) throw Error('Missing stock key')
    const row: Pinned = stored(lib, key + '@' + version)
    if (cache.has(key) && cache.get(key)?.key !== row.key) throw Error('Conflicting versions for ' + key)
    cache.set(key, { ...row, groups: await arrays(lib.get(row.model)) })
  }
  const instances: StockPlacement[] = []
  const counts = new Map<string, number>()
  const lookup = (key: string) => cache.get(key)
  function place(
    p: Body,
    key: string,
    x: number,
    y: number,
    height: number,
    turn: number,
    note: string,
    finish: Record<string, string> = {},
  ) {
    const r = cache.get(key)
    if (!r) throw Error('Unpinned stock ' + key)
    // Part-local position references the seating centre. KiCad headers use
    // pin 1 as their native XY datum, so use the bbox centre for those axes.
    p.at(plane(x, y, height - at(r.datum, 2), turn), () => {
      if (!p.f) throw Error('Missing placement frame')
      const pt = p.f.p([0, 0, 0]),
        axis = p.f.n([1, 0, 0])
      const n = 1 + (counts.get(p.id) || 0)
      counts.set(p.id, n)
      const side = p.f.n([0, 0, 1])[2] < 0 ? 'back' : 'front'
      if (side !== p.base.side) throw Error('Assembly side does not match ' + p.id)
      instances.push({
        owner: p.id,
        instance: p.id + '#' + n,
        key: r.key,
        x: pt[0] + L,
        y: pt[1] + T,
        z: pt[2] + zShift,
        angle: (Math.atan2(axis[1], axis[0]) * 180) / Math.PI,
        side,
        note,
      })
      p.stock(r.key, r.groups, {
        polymer: 'nylon',
        white: 'white',
        charcoal: 'pale',
        dark: 'resin',
        pin: 'silver',
        gold: 'gold',
        nickel: 'nickel',
        body: 'ceramic',
        ...finish,
      })
    })
  }
  function passive(p: Body, id: string, x: number, y: number, turn: number, body: string, photo: string) {
    const key = 'kicad.' + id,
      r = lookup(key)
    if (!r) throw Error('Unpinned stock ' + key)
    const w = at(r.size, 0),
      d = at(r.size, 1),
      land = w * 0.28
    const start = p.drawn?.length || 0
    p.at(plane(x, y, 0.093, turn), () => {
      for (const s of [-1, 1]) {
        // Pads terminate just outside each end cap. Solder fillet stays within the
        // measured footprint. No SMD lands are placed on a drill centre.
        p.box('tin', s * (w * 0.5 - land * 0.43), 0, 0.003, land, d * 1.027, 0.052, 0.018)
        p.box('tin', s * (w * 0.5 + 0.01), 0, 0.047, 0.037, d * 0.94, d * 0.235, 0.018)
      }
    })
    const padEnd = p.drawn?.length || 0
    place(p, key, x, y, 0.148, turn, photo.toUpperCase() + ' 近照定位，按外形匹配封装。电气参数未测。', {
      body,
      white: 'ceramic',
    })
    if (p.drawn) {
      const stock = at(p.drawn, p.drawn.length - 1)
      for (let i = start; i < padEnd; i++) at(p.drawn, i).padFor = stock.n
    }
  }
  return { instances, lookup, place, passive }
}
