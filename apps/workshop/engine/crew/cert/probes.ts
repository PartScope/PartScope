import type { Ledger } from './contract.ts'
import type { Vector, XY } from '../../project-types.ts'
import type { MeasuredAssembly } from '../../production/types.ts'
import { at as elementAt } from '../../coordinates.ts'
import { Box3, Ray, Vector3 } from 'three'
import { need, requireValue, hash, round, sha } from '../../util.ts'
import { subBounds } from '../../samples/clearance.ts'
import { policy } from '../../../rules/contract.ts'

// Work in the project's front photograph coordinates throughout. The
// model is in metres, centred at the middle of the physical envelope.
const V = (...args: [] | Vector) => new Vector3(...args)
type GeometryModel = Pick<MeasuredAssembly, 'size' | 'places'>
type StockList = { stock: Pick<Ledger['stock'][number], 'id' | 'owner' | 'instance'>[] }
type TriangleVisitor = (a: Vector3, b: Vector3, c: Vector3) => boolean | void
interface ProbeGroup {
  owner: string
  tag: string
  stock: string | null | undefined
  metal: number
  box: Box3
  triangles: (visitor: TriangleVisitor) => boolean
}
interface Hit extends Pick<ProbeGroup, 'owner' | 'tag' | 'stock' | 'metal'> {
  distance: number
  at: Vector
}
interface Anchor {
  id: string
  owner: string
  source?: string
  side?: string
  mm?: XY
  px?: XY
}
interface DetailRecord {
  anchors?: Anchor[]
  details: (Anchor & { at: Vector })[]
}
interface Candidate {
  q: Anchor
  kind: 'centre' | 'surface'
  tag?: string
}
export type ProbeScene = ReturnType<typeof probeScene>
function layout(model: GeometryModel, ledger: StockList) {
  const groups: ProbeGroup[] = [],
    [w, h] = model.size
  const names = new Map(ledger.stock.map((p) => [p.instance, p.id]))
  for (const g of model.places)
    for (const b of subBounds(g)) {
      const {
        position: P,
        index: I,
      }: Pick<import('../../production/types.ts').MeasuredFace, 'position' | 'index'> = b.primitive
      const box = new Box3(V(w / 2 + b.x, h / 2 - b.Y, b.z), V(w / 2 + b.X, h / 2 - b.y, b.Z))
      const read = (j: number, v: Vector3) =>
        v.set(
          w / 2 + elementAt(P, 3 * j) * 1000,
          h / 2 - elementAt(P, 3 * j + 1) * 1000,
          elementAt(P, 3 * j + 2) * 1000,
        )
      const a = V(),
        u = V(),
        c = V()
      const triangles = (fn: TriangleVisitor) => {
        for (let i = b.left; i < b.right; i += 3)
          if (fn(read(elementAt(I, i), a), read(elementAt(I, i + 1), u), read(elementAt(I, i + 2), c)))
            return true
        return false
      }
      groups.push({
        owner: g.id,
        tag: b.tag,
        stock: b.tag.startsWith('PSC/') ? names.get(elementAt(String(b.tag).split('/'), 1)) : null,
        metal: b.primitive.metal,
        box,
        triangles,
      })
    }
  return groups
}
export function probeScene(model: GeometryModel, ledger: StockList) {
  const groups = layout(model, ledger)
  const ray = new Ray(),
    v = V(),
    target = V()
  let rays = 0
  function cast(from: Vector, to: Vector, filter?: (group: ProbeGroup) => boolean): Hit | null {
    rays++
    ray.origin.set(...from)
    ray.direction.subVectors(target.set(...to), ray.origin)
    let distance = ray.direction.length(),
      hit: Hit | null = null
    need(distance > 0 && Number.isFinite(distance), '装配探针的方向无效')
    ray.direction.normalize()
    for (const g of groups) {
      if ((filter && !filter(g)) || !ray.intersectBox(g.box, v)) continue
      if (!g.box.containsPoint(ray.origin) && ray.origin.distanceTo(v) > distance + 0.00001) continue
      g.triangles((a, b, c) => {
        if (!ray.intersectTriangle(a, b, c, false, v)) return false
        const d = ray.origin.distanceTo(v)
        if (d > 0.00001 && d < distance) {
          distance = d
          hit = { owner: g.owner, stock: g.stock, metal: g.metal, tag: g.tag, distance, at: v.toArray() }
        }
        return false
      })
    }
    return hit
  }
  return {
    groups,
    cast,
    get rays() {
      return rays
    },
  }
}
// A large owner (e.g. a power bank) is not a measurement of every
// capacitor inside it. Project the ORIGINAL observation onto the actual
// locked instance, never the inverse projection of a guessed location.
function stockSites(
  scene: ProbeScene,
  ledger: StockList,
  record: DetailRecord,
  hits: Map<string, Candidate[]>,
) {
  const boxes = new Map<string, { owner: string; box: Box3 }>(),
    primary = new Map((record.anchors ?? []).map((q) => [q.owner, q]))
  const fingerprints = new Map<string, { kind: string; centre: Vector; owner: string }>()
  const links: {
    instance: string
    owner: string
    point: string
    source: string
    kind: Candidate['kind']
    tag?: string
  }[] = []
  const missing: { role: 'annotate'; part: string; instance: string; stock: string; issue: string }[] = []
  for (const piece of scene.groups)
    if (piece.tag.startsWith('PSC/')) {
      const instance = elementAt(String(piece.tag).split('/'), 1),
        current = boxes.get(instance)
      if (current) {
        need(current.owner === piece.owner, '同一实装件跨越多个实体 ' + instance)
        current.box.union(piece.box)
      } else boxes.set(instance, { owner: piece.owner, box: piece.box.clone() })
    }
  const matches = (q: Anchor | undefined, a: Vector) =>
    q?.mm && Math.hypot(q.mm[0] - a[0], q.mm[1] - a[1]) <= policy.maxCenterErrorMM
  for (const row of ledger.stock) {
    const { id, instance, owner } = row,
      orig = primary.get(owner),
      actual = boxes.get(instance)
    need(actual?.owner === owner, '实装件缺少可量测的独立表面 ' + owner + ' / ' + instance)
    const centre = actual.box.getCenter(V()).toArray(),
      aligned = matches(orig, centre)
    const candidates: Candidate[] = [...(hits.get(instance) || [])]
    if (aligned && orig) candidates.push({ q: orig, kind: 'centre' })
    let linked = false
    for (const { q, kind, tag } of candidates) {
      if (q.owner !== owner || !q.source || !q.px || !q.mm) continue
      const key = hash([q.source, q.px])
      const other = fingerprints.get(key)
      // A genuinely concentric set (for example hub and rotor) can share
      // its measured physical axis. Adjacent pieces need separate pixels.
      if (
        other &&
        !(
          kind === 'centre' &&
          other.kind === 'centre' &&
          owner === other.owner &&
          Math.hypot(centre[0] - other.centre[0], centre[1] - other.centre[1]) <= 0.0001
        )
      )
        continue
      fingerprints.set(key, { kind, centre, owner })
      links.push({ instance, owner, point: q.id, source: q.source, kind, ...(tag ? { tag } : {}) })
      linked = true
      break
    }
    if (!linked) {
      const face = orig?.side === 'front' ? '正面' : orig?.side === 'back' ? '背面' : '对应装配面'
      const context = orig ? '，组中心取自 ' + orig.source + ' / ' + orig.id : '，主体中心也需独立配准'
      missing.push({
        role: 'annotate',
        part: owner,
        instance,
        stock: id,
        issue:
          owner +
          ' / ' +
          id +
          ' #' +
          instance +
          ' 缺独立实拍定位。请在同版' +
          face +
          '已配准原图登记该件可见表面的独立像素测点' +
          context +
          '。若原图受遮挡，补拆解照后再配准。已有测点时核对 cert-map.json 的 details 归属与实测表面。',
      })
    }
  }
  return { bindings: links.length, links, missing }
}
interface DetailSummary {
  count: number
  locations: string
}
export function detailProbes(
  scene: ProbeScene,
  record: DetailRecord,
  ledger: StockList,
): DetailSummary & ReturnType<typeof stockSites>
export function detailProbes(scene: ProbeScene, record: DetailRecord): DetailSummary
export function detailProbes(scene: ProbeScene, record: DetailRecord, ledger?: StockList) {
  const checked: [string, string, string, number[]][] = [],
    hits = new Map<string, Candidate[]>()
  for (const q of record.details) {
    const [x, y, z] = q.at,
      s = q.side === 'back' ? -1 : 1
    const pad = 0.02
    const hit = scene.cast(
      [x, y, z + s * pad],
      [x, y, z - s * pad],
      (g) => g.owner === q.owner && !g.tag.startsWith('PSI/'),
    )
    need(hit, '实测标注没有落到实物表面，请检查 XYZ ' + q.id + ' → ' + q.owner)
    checked.push([q.id, hit.owner, hit.tag, hit.at.map((v) => round(v))])
    if (
      hit.tag.startsWith('PSC/') &&
      q.mm &&
      Math.hypot(q.mm[0] - x, q.mm[1] - y) <= policy.maxCenterErrorMM
    ) {
      const instance = elementAt(String(hit.tag).split('/'), 1),
        list = hits.get(instance) || []
      list.push({ q, kind: 'surface', tag: hit.tag })
      hits.set(instance, list)
    }
  }
  return {
    count: checked.length,
    locations: hash(checked),
    ...(ledger ? stockSites(scene, ledger, record, hits) : {}),
  }
}
export function apertureTests(scene: ProbeScene, ledger: Ledger) {
  const { cast } = scene,
    issues: string[] = [],
    traces: [string, string | undefined, string | null | undefined, number][] = []
  const pro = ledger.id === 'pro6000',
    start = scene.rays
  function check(name: string, hit: Hit | null, condition: boolean) {
    if (!condition)
      issues.push(
        name + ' → ' + (hit ? hit.owner + ' ' + hit.at.map((x) => round(x, 3)).join('/') : '没有实体'),
      )
    traces.push([name, hit?.owner, hit?.stock, round(hit?.distance || 0)])
  }
  const stock = (id: string) =>
    requireValue(
      ledger.stock.find((s) => s.id === id),
      '缺少插合量规的实装件 ' + id,
    )
  // Card-edge aperture and both sides. Stand-alone standards also verify
  // all PRSNT lengths, mask thickness, side-specific contacts and bevels.
  const edge = stock(pro ? 'pcie-x16' : 'pcie-x16-cem4')
  const [cx, cy, t] = edge.at,
    key = cx - 30,
    south = cy + 3.5
  need(!edge.flip && Math.abs(edge.angle) < 0.00001, '卡边方向与 PCB 不一致')
  for (const s of [-1, 1])
    for (let i = 1; i <= 82; i++) {
      const x = key + (i <= 11 ? i - 12.5 : i - 10.5),
        y = south - 4.11
      const hit = cast([x, y, t + s * 24], [x, y, t])
      check(
        'PCIe ' + (s > 0 ? 'B' : 'A') + i,
        hit,
        hit?.stock === edge.id && hit.metal > 0.5 && Math.abs(hit.at[2] - t - 0.785 * s) < 0.012,
      )
    }
  for (const d of [-0.71, 0, 0.71]) {
    const h = cast([key + d, south + 2, t], [key + d, south - 8.12, t])
    check('PCIe 键槽', h, !h)
  }
  const power = stock(pro ? 'power-12v2x6-fe' : 'power-12vhpwr')
  const [x, y, z] = power.at,
    S = Math.SQRT1_2
  need(!power.flip && Math.abs(power.angle - (pro ? 45 : 0)) < 0.0001, '供电插座的安装方向与工单不符')
  if (pro) {
    // Same 16 tip depths, 84 entrance rays and 252 J3 probes as the
    // workstation bench, now projected on the received assembly.
    const local = (a: number, b: number, v: number): Vector => [
      x + S * (a - b + 10.82),
      y + S * (a + b - 10.82),
      z - 8.225 + v,
    ]
    for (let n = 0; n < 16; n++) {
      const aux = n > 11,
        u = aux ? 3.225 : n < 6 ? 0.775 : -2.225,
        v = aux ? 6.425 + 2 * (n - 12) : 1.925 + 3 * (n % 6)
      const h = cast(local(u, -14, v), local(u, 4, v))
      check(
        '12V-2×6 ' + (n + 1),
        h,
        h?.stock === power.id && Math.abs(h.distance - (aux ? 15.7 : 16.15)) < 0.04,
      )
    }
    for (const u of [-5.61, -5.1, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5.1, 5.61])
      for (const v of [0.2, 1, 5, 9, 14, 17.8, 18.68]) {
        const h = cast(local(u, -16, v), local(u, -0.102, v))
        check('12V-2×6 接入净空', h, !h)
      }
    const main = stock('j3-main-4x30'),
      adapter = stock('j3-pcie-4x30')
    const [X, Y] = main.at,
      plane = adapter.at[2] - 0.865
    need(Math.hypot(X - adapter.at[0], Y - adapter.at[1]) < 0.02, 'J3 板间连接器未同心')
    for (const [q, dir, k, offsets, owner] of [
      [
        main,
        1,
        main.at[2] + 1.105,
        [
          [-10.62, -1.34],
          [10.59, -0.04],
        ],
        'base',
      ],
      [
        adapter,
        -1,
        plane,
        [
          [-10.75, 0.2],
          [10.45, 0.89],
        ],
        'pcie-adapter',
      ],
    ] as const) {
      for (const [a, b] of offsets)
        for (const dx of [-0.48, 0, 0.48]) {
          const h = cast(
            [X + a + dx, Y + b, k + dir * 1.87],
            [X + a + dx, Y + b, k + dir * 0.053],
            (g) => g.owner === owner || g.stock === q.id,
          )
          check('J3 定位销', h, dx ? !h : h?.stock === q.id && Math.abs(h.distance - 1.29) < 0.013)
        }
    }
    for (let j = 0; j < 30; j++)
      for (const sign of [-1, 1])
        for (const side of [-1, 1])
          for (const d of [-1, 1]) {
            const a = X + (j - 14.5) * 0.635,
              b = Y + sign * 1.2625,
              v = plane + 1.925
            const h = cast([a, b + side * 0.407, v], [a, b + side * (0.407 + 0.15 * d), v], (g) => !!g.stock)
            check('J3 配合 ' + j, h, h?.stock === (d > 0 ? adapter : main).id && h.distance < 0.018)
          }
  } else
    for (let n = 1; n <= 16; n++) {
      const sense = n > 12,
        px = x + (sense ? 3 - 2 * (n - 13) : 7.5 - 3 * ((n - 1) % 6)),
        pz = z - 4.035 + (sense ? 8.85 : n <= 6 ? 6.4 : 3.4)
      const h = cast([px, y - 7.895 - 14, pz], [px, y, pz])
      check(
        '12VHPWR ' + n,
        h,
        h?.stock === power.id && Math.abs(h.distance - 14 - (sense ? 0.45 : 2.4)) < 0.025,
      )
    }
  let pins = 0
  if (pro) {
    const ports = ledger.stock.filter((q) => q.id === 'dp20-receptacle').sort((a, b) => a.at[1] - b.at[1])
    need(ports.length === 4, 'DP 输出口未全部装配')
    for (const [j, r] of ports.entries()) {
      const [x, y, z] = r.at
      for (let n = 0; n < 20; n++) {
        const a = y + 4.29 - 0.5 * n,
          b = z + (n % 2 ? -1 : 1) * 0.432
        const h = cast([x - 13.3, a, b], [x - 3.3, a, b])
        check('DP ' + j + ' 触点 ' + n, h, h?.stock === r.id && Math.abs(h.distance - 8.725) < 0.036)
        pins++
      }
      for (const [a, b] of [
        [0, 2.01],
        [0, -2.01],
        [-7.52, 1.95],
        [-7.52, 0],
        [7.51, -1.73],
        [6.53, 0.86],
      ] as const) {
        const h = cast([x - 12.3, y + a, z + b], [x + 1.31, y + a, z + b])
        check('DP ' + j + ' 插合', h, !h)
      }
    }
  } else {
    // The 4080 has two vertically stacked HDMI connectors, not one
    // 2D footprint. Inspect the staggered 9+10 and 10+10 rows directly.
    const [a, b, c] = ledger.origin
    for (const [y, z, hdmi] of [
      [55.7, -31.88, 0],
      [76.9, -31.88, 0],
      [98.1, -31.88, 0],
      [119.6, -31.88, 1],
      [119.6, -11.6, 1],
    ] as const) {
      for (const side of [-1, 1]) {
        const count = hdmi && side < 0 ? 9 : 10,
          step = hdmi ? 1 : 1.06
        for (let j = 0; j < count; j++) {
          const u = y + b + (j - (count - 1) / 2) * step + (hdmi ? 0 : side * step * 0.25),
            v = z + c + side * 0.763
          const h = cast([a - 4, u, v], [a + 8, u, v])
          check(
            (hdmi ? 'HDMI' : 'DP') + ' 触点 ' + j,
            h,
            h?.owner === 'ports' &&
              h.metal > 0.5 &&
              Math.abs(h.distance - (4 - 0.24 + (hdmi ? 2.4 : 1.15) + 0.33)) < 0.08,
          )
          pins++
        }
        const gap = cast([a - 4, b + y, c + z + side * 1.93], [a + 8, b + y, c + z + side * 1.93])
        check('输出插合净空', gap, !gap)
      }
    }
  }
  need(!issues.length, '接口探针异常 ' + issues.length + ' 处 · ' + issues.slice(0, 8).join('、'))
  return {
    rays: scene.rays - start,
    record: hash(traces),
    contacts: pins + 164 + 16 + (pro ? 240 : 0),
    display: pins,
    edge: 164,
    supply: 16,
  }
}

// R-Z sweep in the same .02 mm radial and .04 mm axial cells used by
// the workstation. Clip before projecting, so a pitched blade cannot
// pass through a strut between a few sampled azimuths.
const dr = 0.02,
  dz = 0.04
function clip(list: Vector3[], h: number, s: number) {
  const out: Vector3[] = []
  for (let i = 0; i < list.length; i++) {
    const p = elementAt(list, i),
      q = elementAt(list, (i + 1) % list.length),
      inside = s * (p.z - h) >= 0
    if (inside) out.push(p)
    if (inside !== s * (q.z - h) >= 0) out.push(p.clone().lerp(q, (h - p.z) / (q.z - p.z)))
  }
  return out
}
export function sweepFan(scene: Pick<ProbeScene, 'groups'>, rotor: Ledger['rotors'][number]) {
  const [x, y] = rotor.at,
    own = scene.groups.filter((g) => g.owner === rotor.owner)
  need(own.length, '缺少旋转部件 ' + rotor.owner)
  const hull = own.reduce((u, g) => u.union(g.box), new Box3()),
    size = hull.getSize(V()),
    mid = hull.getCenter(V())
  need(
    size.x > 85 && size.y > 85 && size.z > 0.5 && size.z < 46 && Math.hypot(x - mid.x, y - mid.y) < 2,
    '扇叶尺寸或转轴不符 ' + rotor.owner,
  )
  const R = 70,
    n = Math.ceil(R / dr),
    k = Math.ceil(size.z / dz) + 1
  const mask = new Uint8Array(k * n),
    hits = new Set<string>(),
    offset = hull.min.z
  let triangles = 0,
    cells = 0
  const run = (g: ProbeGroup, active: boolean) => {
    if (
      g.box.max.z < hull.min.z ||
      g.box.min.z > hull.max.z ||
      g.box.max.x < x - R ||
      g.box.min.x > x + R ||
      g.box.max.y < y - R ||
      g.box.min.y > y + R
    )
      return
    g.triangles((a, b, c) => {
      if (Math.max(a.z, b.z, c.z) < hull.min.z || Math.min(a.z, b.z, c.z) > hull.max.z) return false
      triangles++
      const tri = [a, b, c],
        lo = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - offset) / dz)),
        hi = Math.min(k - 1, Math.floor((Math.max(a.z, b.z, c.z) - offset) / dz))
      for (let j = lo; j <= hi; j++) {
        const z = offset + j * dz,
          points =
            lo === hi && a.z >= z && b.z >= z && c.z >= z && a.z <= z + dz && b.z <= z + dz && c.z <= z + dz
              ? tri
              : clip(clip(tri, z, 1), z + dz, -1)
        if (!points.length) continue
        let min = Infinity,
          max = 0,
          left = false,
          right = false
        for (let d = 0; d < points.length; d++) {
          const p = elementAt(points, d),
            q = elementAt(points, (d + 1) % points.length),
            dx = q.x - p.x,
            dy = q.y - p.y,
            u = p.x - x,
            v = p.y - y
          const t = Math.min(1, Math.max(0, -(u * dx + v * dy) / (dx * dx + dy * dy || 1)))
          min = Math.min(min, (u + t * dx) ** 2 + (v + t * dy) ** 2)
          max = Math.max(max, u * u + v * v)
          const s = u * dy - v * dx
          left ||= s > 0
          right ||= s < 0
        }
        if (points.length > 2 && left !== right) min = 0
        const first = Math.floor(Math.sqrt(min) / dr),
          last = Math.floor(Math.sqrt(max) / dr)
        if (active) need(last < n, '旋转面超出测试半径')
        if (first >= n) continue
        const beg = j * n + first,
          end = j * n + Math.min(n, last + 1)
        if (active) {
          mask.fill(1, beg, end)
          cells += end - beg
        } else
          for (let i = beg; i < end; i++)
            if (mask[i]) {
              hits.add(g.owner + ' / ' + g.tag)
              return true
            }
      }
      return false
    })
  }
  for (const g of own) run(g, true)
  need(cells > 0, '未测到实体旋转面')
  for (const g of scene.groups) if (g.owner !== rotor.owner) run(g, false)
  need(!hits.size, rotor.owner + ' 全回转干涉 ' + [...hits].slice(0, 6).join('、'))
  return { owner: rotor.owner, triangles, cells, grid: [dr, dz], signature: sha(mask) }
}
