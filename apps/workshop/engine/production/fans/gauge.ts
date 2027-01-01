import type { FanStock, FanChecks } from './types.ts'
import type { Vector } from '../../project-types.ts'
import { bodyMesh, attribute, positionData, sample, surface, axisMap } from '../mesh.ts'
import type { GaugeReader, GaugeSpec, GaugePlan } from '../types.ts'
import { getBounds } from '@gltf-transform/core'
import { readGLB, mm, span, centered } from '../../stock/shape.ts'
import { requireValue, round } from '../../util.ts'
import { swGauge } from './sw-gauge.ts'
import { slGauge } from './sl-gauge.ts'
import { catalog } from './catalog.ts'

function assert(ok: unknown, why: string): asserts ok {
  requireValue(ok, '风扇机械量规 · ' + why, 422, 'GAUGE')
}
const close = (x: number | undefined, y: number, t: number, m: string) =>
  assert(x != null && Number.isFinite(x) && Math.abs(x - y) < t, m + ' · ' + round(x ?? 0, 4) + ' / ' + y)
const polar = (a: number, r: number): [number, number] => [r * Math.cos(a), r * Math.sin(a)]
const tau = 2 * Math.PI
const lookup = (part: GaugePlan['parts'][number], plan: GaugePlan) =>
  catalog.find((x) => x.footprint === plan.families.find((f) => f.id === part.family)?.footprint)
const target = {
  noctua: {
    bore: 4.3,
    pitch: 105,
    wall: 55.55,
    tip: 55.05,
    count: 9,
    hub: 25.74,
    rim: 12.5,
    h: 13.5,
    sticker: 20.84,
    back: -12.38,
  },
  arctic: {
    bore: 4.4,
    pitch: 105,
    wall: 57.28,
    tip: 56.21,
    count: 5,
    hub: 21,
    rim: 12.218,
    h: 12.5,
    sticker: 19.08,
    back: -12.27,
  },
}
export function fansGauge(io: GaugeReader, g: GaugeSpec, plan: GaugePlan, offset = 0) {
  const start = io.total(),
    part = plan.parts.find((v) => v.id === g.owner)
  assert(g.contacts === null && g.pitch === null, '机械件必须明确声明空针位、空触点间距')
  assert(part && String(part.angle ?? 0) === '0', '前面朝进气侧，Y 向上，局部角度为 0')
  const entry = lookup(part, plan)
  assert(entry && entry.side === part.side, '未匹配风扇公共件封装或安装面')
  const heaps = io.heaps.filter((h) => h.owner === g.owner)
  assert(heaps.length, '待检 GLB 网格为空')
  const [w, h] = plan.size,
    { role, shape, size, at } = entry
  const n = shape === 'noctua',
    f = n ? target.noctua : target.arctic
  const low = axisMap((i) => Math.min(...heaps.map((h) => h.box.min.getComponent(i))))
  const high = axisMap((i) => Math.max(...heaps.map((h) => h.box.max.getComponent(i))))
  const mid = axisMap((i) => (low[i] + high[i]) * 0.5)
  for (const i of [0, 1, 2] as const) close(high[i] - low[i], size[i], 0.011, '实体包围盒 ' + i)
  close(mid[0], part.x, 0.014, 'X 安装中心')
  close(mid[1], part.y, 0.014, 'Y 安装中心')
  const ox = mid[0] - at[0],
    oy = mid[1] + at[1],
    oz = mid[2] - at[2]
  const probe = (x: number, y: number, a = 21, b = -21) =>
    io.segment([ox + x, oy - y, oz + a], [ox + x, oy - y, oz + b])
  const match = (x: number, y: number, a: number, b: number) => probe(x, y, a, b)?.id === g.owner
  const scan = (a: number, r: number, z0: number, z1: number) => match(...polar(a, r), z0, z1)
  const bounds: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity]
  // Probe all actual vertices in the swept axial interval. This catches
  // stray lugs on rotating parts that lie between angular test rays.
  for (const { position: p } of heaps)
    for (let i = 0; i < p.length; i += 3) {
      const r = Math.hypot(sample(p, i) * 1000 + w / 2 - ox, sample(p, i + 1) * 1000 - h / 2 + oy)
      const z = sample(p, i + 2) * 1000 + offset - oz
      bounds[0] = Math.min(r, bounds[0])
      bounds[1] = Math.max(r, bounds[1])
      bounds[2] = Math.min(z, bounds[2])
      bounds[3] = Math.max(z, bounds[3])
    }
  const checks: FanChecks = {
    radialMm: bounds.slice(0, 2).map((v) => round(v, 4)),
    axialMm: bounds.slice(2).map((v) => round(v, 4)),
  }
  if (shape === 'wings') swGauge({ entry, io, g, bounds, checks, probe, match, scan, ox, oy, oz })
  else if (shape === 'infinity') slGauge({ entry, io, g, bounds, checks, probe, match, scan, ox, oy, oz })
  else if (role === 'frame' || role === 'cushion') {
    const bolt = f.pitch / 2
    for (const x of [-bolt, bolt])
      for (const y of [-bolt, bolt]) {
        assert(!probe(x, y), '螺丝通道被遮挡')
        for (let i = 0; i < 12; i++) {
          const [u, v] = polar((i * tau) / 12 + 0.03, 1)
          assert(
            !probe(x + u * (f.bore / 2 - 0.035), y + v * (f.bore / 2 - 0.035)),
            '孔径、孔位或螺丝避让错误',
          )
          for (const face of [-1, 1]) {
            const r = role === 'frame' ? f.bore / 2 + 0.044 : n ? 5.37 : 4.66
            const p =
              role === 'frame'
                ? probe(x + u * r, y + v * r, face * (f.rim + 0.008), face * 8.9)
                : probe(x + u * r, y + v * r, face * (f.h + 0.008), face * (f.h - 0.65))
            if (role === 'frame') assert(p?.id === g.owner, '定位孔过大或只留单面法兰')
            else if (i % 3 === 0) assert(p?.id === g.owner, '四角减振垫缺失')
          }
        }
      }
    checks.bolts = { pitch: f.pitch, minimumBore: f.bore - 0.07, flanges: 8 }
    if (role === 'frame') {
      close(bounds[0], f.wall, 0.016, '风道内半径')
      for (let i = 0; i < 32; i++) {
        const a = (tau * i) / 32 + 0.019
        assert(!probe(...polar(a, f.wall - 0.072), 8.1, -8.1), '旋转净空遭到遮挡')
        assert(scan(a, f.wall + 0.08, 13.5, 8), '导流框中断')
      }
      checks.tipClearance = round(bounds[0] - f.tip, 3)
    }
  } else if (role === 'impeller') {
    close(bounds[1], f.tip, 0.014, '旋转半径')
    assert(bounds[2] >= -7.84 && bounds[3] < 11.9, '转子不在允许的轴向空间内')
    for (const r of [f.hub + 3.61, 39.11, 51.04]) {
      const N = f.count * 18
      const hits = Array.from({ length: N }, (_, i) => scan(((i + 0.15) * tau) / N, r, 11.91, -8))
      const count = hits.filter((q, i) => q && !hits[(i + N - 1) % N]).length
      assert(count === f.count, '叶片截面计数 ' + r + ' mm 得 ' + count)
      checks[`blades@${round(r, 2)}`] = count
    }
    // Hold-out optical landmarks in degrees at three radii. A mirrored
    // rotor or an arbitrary flat pinwheel can have the right blade count.
    const sections: Vector[] = n
      ? [
          [29, 25.85, 55.8],
          [39, 42.57, 71.24],
          [50.4, 58.85, 88.36],
        ]
      : [
          [24.5, 36.78, 93.92],
          [34.5, 60.21, 113.74],
          [46, 82.64, 134.51],
        ]
    for (const [r, lo, hi] of sections)
      for (let i = 0; i < f.count; i++) {
        const a = (deg: number) => tau * (deg / 360 + i / f.count)
        for (const [edge, sign] of [
          [lo, 1],
          [hi, -1],
        ] as const) {
          assert(
            scan(a(edge + 0.64 * sign), r, 11.91, -8) && !scan(a(edge - 0.64 * sign), r, 11.91, -8),
            '叶片轮廓、方向或角相位错误 ' + r + ' mm',
          )
        }
        const z = (u: number) => probe(...polar(a(lo + (hi - lo) * u), r), 11.91, -8)
        const low = z(0.15),
          high = z(0.85)
        assert(
          low?.id === g.owner && high?.id === g.owner && high.z - low.z > 8 && high.z - low.z < 14,
          '叶片缺少实测进出风方向的倾角',
        )
      }
    checks.sweepReferenceRadii = sections.map((q) => q[0])
    let hoop = 0
    for (let i = 0; i < 41; i++) if (scan(((i + 0.41) * tau) / 41, 55.63, 11, -8)) hoop++
    assert(hoop === (n ? 0 : 41), '扇叶封环与型号不符')
    checks.closedHoop = !!hoop
    const centre = probe(0, 0, 12.3, 8)
    assert(centre?.id === g.owner && centre.metal === n, '中心外露轴芯或铭牌与实拍不符')
    if (n) assert(probe(3.58, 0, 12.3, 8)?.gold, '轴承黄铜环缺失')
    checks.tipClearance = round(f.wall - bounds[1], 3)
  } else if (role === 'brace') {
    assert(bounds[3] < -8, '后架侵入转子')
    for (const r of [31.11, 46.21]) {
      const N = 140
      const hits = Array.from({ length: N }, (_, i) => scan(((i + 0.027) * tau) / N, r, -13, -8))
      const count = hits.filter((q, i) => q && !hits[(i + N - 1) % N]).length
      assert(count === 4, '后支臂数量或线槽开口异常 ' + count)
      checks[`struts@${r}`] = count
    }
    assert(match(0, 0, -11, -8), '缺少背面电机座')
  } else if (role === 'hub') {
    close(bounds[1], f.sticker, 0.015, '铭牌外半径')
    for (let i = 0; i < 32; i++) {
      const p = probe(...polar((i * tau) / 32, f.sticker * 0.947), -13.49, -11.7)
      assert(p?.id === g.owner && !p.metal, '背面铭牌遮挡或材质异常')
      close(p.z - oz, f.back, 0.01, '背面标记方向')
    }
    checks.outerFace = 'exhaust'
  }
  return {
    id: g.id,
    type: g.type,
    owner: g.owner,
    mechanical: true,
    contacts: null,
    pitch: null,
    rays: io.total() - start,
    checks,
  }
}
export async function stockModel(bytes: Buffer, e: FanStock) {
  const { scene } = await readGLB(bytes),
    box = getBounds(scene)
  mm(span(box)).forEach((v, i) => close(v, sample(e.size, i), 0.005, '标准件包围盒 ' + i))
  mm(centered(box)).forEach((v, i) => close(v, 0, 0.005, '标准件中心 ' + i))
  const nodes = scene.listChildren(),
    body = nodes[0]
  assert(
    nodes.length === 1 &&
      body &&
      body.getMesh() &&
      !body.listChildren().length &&
      body.getWorldMatrix().every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-7),
    '公共模型应为应用变换后的独立零件',
  )
  const primitives = bodyMesh(scene).listPrimitives()
  if (
    e.role === 'hub' ||
    (e.role === 'impeller' && e.shape === 'arctic') ||
    (e.shape === 'wings' && ['frame', 'impeller'].includes(e.role))
  ) {
    const printable = primitives.filter((p) => p.getMaterial()?.getBaseColorTexture())
    assert(
      printable.length === 1 &&
        printable[0] &&
        printable[0].getAttribute('TEXCOORD_0') &&
        (printable[0].getMaterial()?.getBaseColorTexture()?.getImage()?.length ?? 0) > 64,
      '待印面缺少可复核底纹或 UV',
    )
    const p = printable[0],
      uv = attribute(p, 'TEXCOORD_0'),
      v = positionData(p)
    const side = e.side === 'back' ? -1 : 1,
      d = e.role === 'hub' ? e.size[0] : e.shape === 'wings' ? 42.85 : 37.74
    for (let i = 0; i < v.length / 3; i++) {
      const add: Vector = e.shape === 'wings' ? e.at : [0, 0, 0]
      const x = sample(v, i * 3) * 1000 + add[0],
        y = sample(v, i * 3 + 1) * 1000 * side + add[1]
      if (e.role === 'frame') {
        const h = Math.abs(y) > Math.abs(x) ? -Math.sign(y) * x : Math.sign(x) * y
        close(uv[i * 2], 0.5 + h / 32.5, 0.0001, '侧边铭牌水平方向')
        close(uv[i * 2 + 1], 0.5 - (sample(v, i * 3 + 2) * 1000) / 7.16, 0.0001, '侧边铭牌垂直方向')
      } else {
        close(uv[i * 2], 0.5 + (side * x) / d, 0.0001, '铭牌水平方向')
        close(uv[i * 2 + 1], 0.5 - y / d, 0.0001, '铭牌垂直方向')
      }
    }
  }
  return primitives.map((p) => {
    const m = p.getMaterial()
    assert(
      m && p.getIndices() && p.getAttribute('POSITION') && p.getAttribute('NORMAL'),
      '没有完整的材质、索引或法线',
    )
    return surface(p)
  })
}
export async function validateFan(bytes: Buffer, e: FanStock) {
  const primitives = await stockModel(bytes, e)
  if (e.side === 'back')
    for (const q of primitives) q.position = Float32Array.from(q.position, (v, i) => (i % 3 ? -v : v))
  const { verifyInterfaces } = await import('../gauges.ts')
  const size = e.size
  const plan = {
    size,
    base: 'unit',
    parts: [{ id: 'unit', family: e.id, x: size[0] / 2, y: size[1] / 2, z: 0, side: e.side, angle: '0' }],
    families: [{ id: e.id, footprint: e.footprint }],
    gauges: [{ type: 'fan-mechanical', id: 'check-' + e.role, owner: 'unit', contacts: null, pitch: null }],
  }
  const report = verifyInterfaces({ size, places: [{ id: 'unit', primitives }] }, plan, 0)[0]
  assert(
    report && 'checks' in report && typeof report.checks === 'object' && 'radialMm' in report.checks,
    'Missing mechanical checks',
  )
  return report
}
