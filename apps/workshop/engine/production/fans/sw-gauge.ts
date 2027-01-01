import type { FanProbe } from './types.ts'
import { sample } from '../mesh.ts'
// Independent mechanical checks. Probe the assembled surfaces in mm.
import { requireValue, round } from '../../util.ts'
function assert(ok: unknown, title: string): asserts ok {
  requireValue(ok, 'BL099 · ' + title, 422, 'GAUGE')
}
const close = (v: number | null, t: number, d: number, title: string) =>
  assert(v != null && Number.isFinite(v) && Math.abs(v - t) < d, title + ' ' + round(v ?? 0, 4))
const tau = Math.PI * 2
const theta = (a: number) => (a * tau) / 360
export function swGauge({ entry, g, bounds, checks, probe, scan, match, ox, oy, oz, io }: FanProbe) {
  const { role } = entry
  const height = (x: number, y: number, z0: number, z1: number) => {
    const p = probe(x, y, z0, z1)
    return p?.id === g.owner ? p.z - oz : null
  }
  if (role === 'frame') {
    close(bounds[0], 66.01, 0.019, '风道半径')
    for (let j = 0; j < 72; j++) {
      assert(!scan((j * tau) / 72, 65.76, 9, -8), '叶尖扫掠区域被占用')
      assert(scan((j * tau) / 72, 66.34, 12, 8), '导流环开口')
      assert(scan((j * tau) / 72, 68.09, -12.55, -9.6), '出风口收边缺失')
    }
    checks.duct = 66.01
  } else if (role === 'impeller') {
    close(bounds[1], 65.06, 0.021, '叶尖半径')
    assert(bounds[2] > -8 && bounds[3] < 11.86, '旋转包络异常')
    for (const [r, a, b] of [
      [31.6263, 63.932, 95.2568],
      [46.7053, 82.5867, 111.5833],
      [58.7684, 95.5884, 125.1003],
    ] as const) {
      const hit = Array.from({ length: 196 }, (_, j) => scan((j * tau) / 196, r, 12, -8))
      assert(hit.filter((x, j) => x && !hit[(j + 195) % 196]).length === 7, '叶片数量错误')
      for (let i = 0; i < 7; i++) {
        const at = (d: number) => theta(d) + (i * tau) / 7
        assert(
          scan(at(a + 0.6), r, 12, -8) &&
            !scan(at(a - 0.6), r, 12, -8) &&
            scan(at(b - 0.6), r, 12, -8) &&
            !scan(at(b + 0.6), r, 12, -8),
          '叶片轮廓或相位错误',
        )
        const h = (t: number) => {
          const v = at(a + (b - a) * t)
          return height(r * Math.cos(v), r * Math.sin(v), 12, -8)
        }
        const upper = h(0.87),
          lower = h(0.13)
        assert(upper != null && lower != null && upper - lower > 9.4, '叶片截面缺少真实起伏')
      }
    }
    // Measure the surface at an independent radial sample. A flat colour
    // texture with the same silhouette has no oscillating signed residual.
    const heights: number[] = []
    for (let i = 0; i < 61; i++) {
      const r = 32 + i * 0.45,
        x = (r - 47.5) / 15
      const a = theta(96.32 + 16.47 * x - 0.48 * x * x + 1.32 * x * x * x)
      const h = height(r * Math.cos(a), r * Math.sin(a), 12, -8)
      assert(h != null && Number.isFinite(h), '波纹采样越出叶缘')
      heights.push(h)
    }
    const detail = heights.slice(3, -3).map((v, i) => v - (sample(heights, i) + sample(heights, i + 6)) * 0.5)
    const turns = detail.filter((v, i) => i && v > 0 && sample(detail, i - 1) < 0).length
    assert(
      turns >= 6 && turns <= 10 && Math.max(...detail) > 0.106 && Math.min(...detail) < -0.106,
      '表面波纹缺失',
    )
    checks.rippleCycles = turns
    checks.blades = 7
    checks.tipClearance = round(66.01 - bounds[1], 3)
  } else if (role === 'brace') {
    close(bounds[1], 65.988, 0.018, '支臂与内壁接缝')
    assert(bounds[1] < 66.0 && bounds[3] < -8.12, '支臂与框体或转子干涉')
    for (const r of [32, 41, 52]) {
      const hit = Array.from({ length: 224 }, (_, i) => scan((tau * (i + 0.5)) / 224, r, -12.55, -8))
      const n = hit.filter((v, i) => v && !hit[(i + 223) % 224]).length
      assert(n === 4, '支臂数量不符 ' + n)
    }
    for (const x of [-9, 0, 9]) close(height(x, -16.67, -11.41, -11.1), -11.39, 0.025, '滑钮凹槽底面')
    for (const x of [-8, 0, 8]) close(height(x, -11.91, -12.56, -11.8), -11.942, 0.026, '后壳承面')
    checks.struts = 4
  } else if (role === 'cushion') {
    for (const x of [-62.25, 62.25])
      for (const y of [-62.25, 62.25]) {
        assert(!probe(x, y), '螺丝中心被覆盖')
        for (let i = 0; i < 16; i++) {
          const a = (i * tau) / 16
          const test = (r: number, m: number, n: number) =>
            match(x + r * Math.cos(a), y + r * Math.sin(a), m, n)
          assert(!probe(x + 2.23 * Math.cos(a), y + 2.23 * Math.sin(a)), '组装孔径不足')
          for (const s of [1, -1]) assert(test(2.61, s * 12.6, s * 11.96), '角件缺少环垫')
          const wall = io.segment(
            [ox + x, oy - y, oz],
            [ox + x + 2.61 * Math.cos(a), oy - y - 2.61 * Math.sin(a), oz],
          )
          assert(wall?.id === g.owner, '螺丝孔缺少衬套')
          close(wall.depth, 2.3, 0.027, '衬套内径')
        }
      }
    checks.screwPitch = 124.5
    checks.bore = 4.6
  } else if (role === 'hub') {
    for (const x of [-16, -8, 0, 8, 16]) {
      close(height(x, -11.1, -12.47, -11.935), -12.084, 0.012, '铭牌外侧方向')
      assert(!probe(x, -11.61, -12.49, -11.943), '铭牌未截短，可能盖住调速开关')
    }
    for (let n = 0; n <= 26; n++) {
      const a = (tau * n) / 52
      assert(scan(a, 23.51, -12.4, -11.94), '铭牌半径不符')
    }
    checks.truncated = true
  } else if (role === 'speed-switch') {
    for (const x of [-7.73, -5.31, 1.31, 3.73])
      close(height(x, -16.67, -12.56, -11.42), -12.347, 0.023, '拨钮防滑条')
    for (let i = -4; i <= 4; i++)
      for (const y of [-16.92, -16.42]) assert(match(-2 + i * 1.87, y, -12.51, -11.411), '滑钮面板缺失')
    close(height(-2, -16.67, -12.56, -11.42), -12.145, 0.02, '拨钮中心')
    checks.mode = 'UHS'
    checks.steps = 3
  } else assert(false, '未确认的机械结构')
}
