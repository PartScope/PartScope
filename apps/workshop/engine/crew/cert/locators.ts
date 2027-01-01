import { at as elementAt } from '../../coordinates.ts'
import type { checkFit } from '../../samples/clearance.ts'
import type { Ledger } from './contract.ts'
import type { ProbeScene } from './probes.ts'
import type { Zone, XY } from '../../project-types.ts'
import { need, round } from '../../util.ts'
import { Vector3, Box3, Triangle } from 'three'

export function checkMounted(report: ReturnType<typeof checkFit>, locators: Locator[]) {
  const occupied = new Map(locators.map((v) => [v.zone, v]))
  const passages = report.passages.map((q) => {
    const p = occupied.get(q.zone)
    if (!p) return q
    need(
      !q.shaft &&
        p.gap > 0.04 &&
        p.inserted > 0.5 &&
        q.failed.some(([owner, tag]) => owner === p.id && tag === p.shape),
      '定位柱未出现在对应的孔径内 ' + q.zone,
    )
    occupied.delete(q.zone)
    return { ...q, locator: p, failed: q.failed.filter(([owner, tag]) => owner !== p.id || tag !== p.shape) }
  })
  need(occupied.size === 0, '缺少定位孔的完整通规检查')
  return { ...report, passages }
}

// A pair of pins may have been batched into a single primitive. A bore
// cannot exempt the housing or the other pin. Check every exported triangle
// against its own cylinder, and re-read the wall where it enters the PCB.
export function positioningPins(reader: ProbeScene, ledger: Ledger) {
  if (ledger.id !== 'pro6000') return []
  const row = ledger.stock.find((r) => r.id === 'j3-main-4x30')
  need(
    row?.owner === 'mezzanine' && row.key === 'local.standard-j3-main-4x30@1.0.0',
    'J3 固定柱需要按已锁定的公库版本复验',
  )
  const tag = 'PSC/' + row.instance + '/1'
  const item = reader.groups.find((g) => g.owner === row.owner && g.tag === tag && g.stock === row.id)
  const holes = ledger.zones.filter((v) => v.kind === 'bore' && ['H13', 'H14'].includes(v.id))
  need(item && holes.length === 2 && holes[0]?.id !== holes[1]?.id, '缺少 J3 安装轴或定位柱实体')
  const samples = holes.map(() => ({ radius: 0, extent: new Box3(), faces: 0, sectors: new Set<number>() }))
  item.triangles((a, b, c) => {
    let axis = -1
    for (const p of [a, b, c]) {
      const n = holes.findIndex(({ at: [x, y] }) => Math.hypot(p.x - x, p.y - y) < 0.51)
      need(n !== -1 && (axis === -1 || n === axis), '定位柱表面越过孔壁或跨接两个轴')
      axis = n
      const [x, y] = elementAt(holes, n).at,
        r = Math.hypot(p.x - x, p.y - y),
        sample = elementAt(samples, n)
      if (r > 0.4) sample.sectors.add(Math.floor(8 + (Math.atan2(p.y - y, p.x - x) * 8) / Math.PI) % 16)
      sample.radius = Math.max(sample.radius, r)
      sample.extent.expandByPoint(p)
    }
    elementAt(samples, axis).faces++
  })
  return holes.map((q, n) => {
    const {
      extent: { min, max },
      radius: r,
      faces,
      sectors,
    } = elementAt(samples, n)
    const [x, y, z] = q.at,
      entry = z - q.d / 2,
      into = max.z - entry
    need(
      faces >= 32 &&
        sectors.size >= 15 &&
        r > 0.44 &&
        r < 0.47 &&
        min.z < entry &&
        into > 0.5 &&
        into < 0.6 &&
        max.z < z + q.d / 2,
      '定位柱截面或入板深度不符 ' + q.id,
    )
    need(Math.hypot((min.x + max.x) / 2 - x, (min.y + max.y) / 2 - y) < 0.008, '定位柱偏心 ' + q.id)
    let wall = Infinity
    for (const h of [entry + 0.03, max.z - 0.03])
      for (let i = 0; i < 32; i++) {
        const t = (i * Math.PI) / 16
        const hit = reader.cast(
          [x, y, h],
          [x + 0.8 * Math.cos(t), y + 0.8 * Math.sin(t), h],
          (g) => g.owner === 'base' && !g.tag.startsWith('PS'),
        )
        need(hit && hit.distance > r + 0.04, '孔壁与 J3 定位柱接触 ' + q.id)
        wall = Math.min(wall, hit.distance)
      }
    return {
      zone: q.id,
      id: row.owner,
      shape: tag,
      key: row.key,
      faces,
      radius: round(r, 6),
      wall: round(wall, 6),
      inserted: round(into, 6),
      gap: round(wall - r, 6),
      z: [round(min.z, 6), round(max.z, 6)] as XY,
    }
  })
}

// On re-reading a GLB, the old draw-range boundaries may no longer be
// available. Remove exactly the measured pin triangles from this bore's
// query only, and retain the rest of the same connector in the query.
export type Locator = ReturnType<typeof positioningPins>[number]
interface LocatorBody {
  owner: string
  idx: ArrayLike<number>
  box: Box3
  read: (i: number, target: Vector3) => Vector3
}
export function excludingLocator<T extends LocatorBody>(bodies: T[], zone: Zone, pin?: Locator) {
  if (!pin) return bodies
  need(
    pin.zone === zone.id && zone.kind === 'bore' && pin.gap > 0.04 && pin.radius < 0.47 && pin.inserted > 0.5,
    '定位柱读数异常',
  )
  const onPin = (p: Vector3) =>
    p.z >= pin.z[0] - 0.00002 &&
    p.z <= pin.z[1] + 0.00002 &&
    Math.hypot(p.x - zone.x, p.y - zone.y) <= pin.radius + 0.00002
  let removed = 0
  const v = new Vector3()
  const result = bodies.flatMap<T | (Omit<T, 'idx'> & { idx: number[] })>((q) => {
    if (q.owner !== pin.id) return [q]
    const idx: number[] = [],
      box = new Box3()
    for (let i = 0; i < q.idx.length; i += 3) {
      const a = elementAt(q.idx, i),
        b = elementAt(q.idx, i + 1),
        c = elementAt(q.idx, i + 2)
      if (onPin(q.read(a, v)) && onPin(q.read(b, v)) && onPin(q.read(c, v))) {
        removed++
        continue
      }
      idx.push(a, b, c)
      for (const j of [a, b, c]) box.expandByPoint(q.read(j, v))
    }
    return idx.length ? [{ ...q, idx, box }] : []
  })
  need(removed === pin.faces, '定位柱三角面数量与库件复查不一致 ' + zone.id)
  return result
}

// In front and rear cross-sections, trim and main rails must leave two
// independent curves. Use the fan axes as the photographed X datum.
export function waistTest(reader: ProbeScene, ledger: Ledger) {
  if (ledger.id !== 'pro6000') return
  const [left, right] = ledger.rotors.map((p) => p.at)
  need(left && right, 'Missing rotor centers')
  const x = (left[0] + right[0]) / 2,
    y = (left[1] + right[1]) / 2
  const z = ledger.origin[2]
  const plates = (g: { owner: string }) => ['core-frame', 'front-panels', 'rear-panels'].includes(g.owner)
  const results: { side: string; widths: number[]; under: string; depth: number }[] = []
  for (const sign of [1, -1]) {
    const box = new Box3(
      new Vector3(x - 4, y - 1, z + sign * 18.5 - 1.5),
      new Vector3(x + 4, y + 1, z + sign * 18.5 + 1.5),
    )
    const triangle = new Triangle()
    for (const g of reader.groups.filter(plates))
      if (g.box.intersectsBox(box)) {
        g.triangles((a, b, c) => {
          need(!box.intersectsTriangle(triangle.set(a, b, c)), 'X 框中央仍有跨接实体 ' + g.tag)
        })
      }
    function test(abscissa: number, delta: number) {
      return reader.cast([abscissa, y + delta, z + sign * 25], [abscissa, y + delta, z + sign * 17], plates)
    }
    const widths: number[] = []
    for (const dx of [-4, -2, 0, 2, 4]) {
      const edge = (dir: number) => {
        let lo = 0,
          hi = 4.8
        need(!test(x + dx, 0) && test(x + dx, dir * hi), '未找到分离的上下框沿')
        for (let j = 0; j < 14; j++) {
          const mid = (lo + hi) / 2
          if (test(x + dx, dir * mid)) hi = mid
          else lo = mid
        }
        return hi
      }
      widths.push(round(edge(1) + edge(-1), 4))
    }
    const hit = reader.cast([x, y, z + sign * 25], [x, y, z])
    const [leftWidth = NaN, , middleWidth = NaN, , rightWidth = NaN] = widths
    need(
      hit && !plates(hit) && middleWidth > 2 && leftWidth > middleWidth && rightWidth > middleWidth,
      '腰线间隙或下层结构异常',
    )
    results.push({ side: sign > 0 ? 'front' : 'back', widths, under: hit.owner, depth: round(hit.at[2], 4) })
  }
  return results
}
