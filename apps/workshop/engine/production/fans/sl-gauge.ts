import type { Vector } from '../../project-types.ts'
import type { FanProbe } from './types.ts'
// Cold, unlit geometry only. These tests make no claim about wiring or
// the physical coordinates/numbering of the LED packages.
import { requireValue, round } from '../../util.ts'
function assert(v: unknown, label: string): asserts v {
  requireValue(v, 'SL-INF · ' + label, 422, 'GAUGE')
}
const close = (x: number | undefined, t: number, e: number, m: string) =>
  assert(x != null && Number.isFinite(x) && Math.abs(x - t) < e, m + ' 测得 ' + round(x ?? 0, 4))
const tau = Math.PI * 2
export function slGauge({ entry, io, g, bounds, checks, probe, match, scan, ox, oy, oz }: FanProbe) {
  const { role } = entry
  const at = (x: number, y: number, z: number): Vector => [ox + x, oy - y, oz + z]
  const line = (a: Vector, b: Vector) => io.segment(at(...a), at(...b))
  const test = (x: number, y: number, a: number, b: number, z: number, label: string) => {
    const p = probe(x, y, a, b)
    assert(p?.id === g.owner, label)
    close(p.z - oz, z, 0.041, label)
  }
  if (role === 'frame' || role === 'cushion') {
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        for (const c of [52.5, 53.175, 53.84])
          for (let i = 0; i < 12; i++) {
            const u = c + 2.008 * Math.cos((i * tau) / 12),
              v = 52.5 + 2.008 * Math.sin((i * tau) / 12)
            assert(!probe(x * u, y * v), '圆角长孔被遮挡，检查 105 mm 螺丝位置')
          }
        for (const side of [-1, 1])
          for (const [u, v] of [
            [50.15, 52.5],
            [56.23, 52.5],
            [53.175, 54.84],
            [53.175, 50.16],
          ] as const) {
            if (role === 'cushion') assert(match(x * u, y * v, side * 12.6, side * 10.44), '减振座孔圈缺失')
            else assert(match(x * u, y * v, side * 10.45, side * 8.15), '滑孔支承不足')
          }
      }
    checks.mount = {
      shape: 'slot',
      nominalScrewSpacing: 105,
      measuredSlotWidth: 5.53,
      measuredSlotHeight: 4.18,
    }
    if (role === 'frame') {
      close(bounds[0], 50.97, 0.018, '风道半径')
      for (let i = 0; i < 36; i++)
        assert(!scan((i * tau) / 36, 50.79, 8, -8) && scan((i * tau) / 36, 51.17, 12, 8), '风道连续性')
      for (let i = 0; i < 6; i++) {
        const z = (i - 2.5) * 2.54
        for (const y of [-0.72, 4.05, 8.81]) {
          const p = line([-60.25, y, z], [-59.55, y, z])
          assert(p?.id === g.owner && p.gold, '侧接触条缺失或材料错误')
        }
        if (i < 5) assert(!line([-60.25, 4.05, z + 1.27], [-59.55, 4.05, z + 1.27])?.gold, '外露镀层相连')
      }
      checks.visualGoldLands = 6
      if (entry.version === '1.0.0') return
      for (let i = 0; i < 6; i++) {
        const z = (i - 2.5) * 2.54
        const p = line([60.5, 0, z], [59.6, 0, z])
        assert(p?.id === g.owner && p.gold, '正 X 供电侧缺少弹针')
        close(p.depth, 0.42, 0.006, '压合时的弹针顶面')
        if (i < 5) assert(!line([60.5, 0, z + 1.27], [59.6, 0, z + 1.27])?.gold, '相邻针头镀层相接')
      }
      // Clear the entry, slide the neck, retain the shoulder in the recess.
      for (const [y, w, z, h] of [
        [49.3, 3.26, 4.67, 7.4],
        [-51.3, 3.26, 4.67, 7.4],
        [11.4, 1.6, 2.2, 3.25],
        [-7.7, 1.6, 2.55, 3.6],
      ] as const) {
        for (const sign of [-1, 1]) {
          const u = h * sign
          assert(!line([60.1, y - 7.5, u], [57.18, y - 7.5, u]), '锁口无法插入')
          assert(line([60.1, y, u], [58.9, y, u])?.id === g.owner, '锁口没有压边')
          for (let j = 0; j <= 6; j++)
            for (const edge of [-1, 1]) {
              const v = y - 7.5 + j * 1.25 + w * edge
              assert(!line([60.1, v, z * sign], [57.18, v, z * sign]), '滑口喉部阻挡')
              assert(!line([58.51, v, u], [57.18, v, u]), '锁舌深槽阻挡')
            }
        }
      }
      checks.sprungTips = 6
      checks.slideStrokeEstimate = 7.5
      checks.openings = { frame: 2, powerModule: 2 }
    }
  } else if (role === 'key-top' || role === 'key-bottom') {
    const y = entry.at[1]
    const stud = line([-59.2, y + 2.52, 0], [-59.2, y, 0])
    assert(stud?.id === g.owner, '可卸插键缺少旋座')
    close(stud.depth, 0.15, 0.015, '插键旋座半径')
    for (const [z, x] of [
      [4, -60.04],
      [6.7, -61.58],
    ] as const)
      for (const sign of [-1, 1]) {
        const hit = line([-60.01, y, z * sign], [-63, y, z * sign])
        assert(hit?.id === g.owner, '可卸插键缺少旋座、颈部或锁肩')
        close(hit.depth, -60.01 - x, 0.015, '插键侧面轮廓')
      }
    const cap = line([-63, y, 0], [-62, y, 0])
    close(cap?.depth, 0.2, 0.01, '可卸插键外缘')
    checks.projection = 2.8
  } else if (role === 'impeller') {
    close(bounds[1], 50.31, 0.021, '转子外半径')
    assert(bounds[2] > -7.69 && bounds[3] < 11.75, '叶轮与后架干涉')
    for (const [r, a, b] of [
      [25.7, 33.74, 69.97],
      [34.2, 45.14, 81.01],
      [45.2, 58.16, 94.19],
    ] as const) {
      const count = 216
      const states = Array.from({ length: count }, (_, i) => scan((tau * (i + 0.08)) / count, r, 11.9, -8))
      assert(states.filter((v, i) => v && !states[(i + count - 1) % count]).length === 9, '反叶数量错误')
      for (let i = 0; i < 9; i++) {
        const theta = (d: number) => (tau * (d + 40 * i)) / 360
        assert(
          scan(theta(a + 0.68), r, 11.9, -8) &&
            !scan(theta(a - 0.68), r, 11.9, -8) &&
            scan(theta(b - 0.68), r, 11.9, -8) &&
            !scan(theta(b + 0.68), r, 11.9, -8),
          '反叶轮廓错误',
        )
        const height = (t: number) => {
          const q = theta(a + t * (b - a))
          return probe(r * Math.cos(q), r * Math.sin(q), 11.9, -8)?.z
        }
        const upper = height(0.16),
          lower = height(0.84)
        assert(upper != null && lower != null && upper - lower > 8, '反叶截面方向错误')
      }
    }
    test(0, 0, 8.09, 7.9, 8.03, '中心镜片需有独立座面')
    checks.blades = 9
    checks.airflow = 'positive-Z'
    checks.tipClearance = round(50.97 - bounds[1], 3)
  } else if (role === 'brace') {
    assert(bounds[3] < -8 && bounds[1] < 50.92, '支架避让不足')
    for (const r of [27, 37, 46]) {
      const N = 200,
        hits = Array.from({ length: N }, (_, i) => scan((i * tau) / N, r, -13, -8))
      const count = hits.filter((h, i) => h && !hits[(i + N - 1) % N]).length
      assert(count === 4, '弧形支臂数量或间隙错误 ' + r + ' ' + count)
    }
    checks.curvedBraces = 4
  } else if (role === 'hub') {
    close(bounds[1], 16.31, 0.02, '铝盖外径')
    for (let i = 0; i < 24; i++) {
      const p = probe(15.6 * Math.cos((i * tau) / 24), 15.6 * Math.sin((i * tau) / 24), -12.5, -11.79)
      assert(p?.id === g.owner && p.metal, '铝盖材质')
      close(p.z - oz, -12.242, 0.012, '铝盖轴向位置')
    }
    checks.surface = 'metal'
  } else if (role === 'center-mirror') {
    for (let i = 0; i < 24; i++) {
      const x = Math.cos((i * tau) / 24),
        y = Math.sin((i * tau) / 24)
      test(15.41 * x, 15.41 * y, 12.41, 10.99, 11.99, '轮毂半透镜片')
      test(16.22 * x, 16.22 * y, 11.095, 9.74, 11.06, '环形导光件')
      const p = probe(12 * x, 12 * y, 9.1, 8.079)
      assert(p?.id === g.owner && p.metal, '底部反射层缺失')
      assert(!probe(12 * x, 12 * y, 11.08, 8.52), '镜腔被实心填充')
    }
    checks.opticalLayers = 3
  } else if (role === 'frame-strips') {
    for (const face of [-1, 1])
      for (const y of [-1, 1]) {
        const ref = face === 1 ? 11.995 : -11.895
        for (const x of [-31, -19, -3, 9, 21, 31])
          test(x, 57.38 * y, face * 12.4, face * 10.47, ref, '中段导光条')
        for (const x of [-1, 1])
          for (const k of [33, 41, 48, 56])
            test(x * k, y * (89.12 - k), face * 12.4, face * 10.47, ref, '折角导光条')
      }
    checks.lightGuides = 4
  } else if (role === 'side-mirrors') {
    for (const s of [-1, 1])
      for (const [x, z] of [
        [0, 0],
        [27, 6.88],
        [-27, -6.88],
        [51, 3.81],
        [-51, -3.81],
      ] as const) {
        const L = (a: number, b: number) => line([x, s * a, z - 0.143], [x, s * b, z - 0.143])
        const lens = L(61.3, 60.25)
        assert(lens?.id === g.owner && !lens.metal, '双侧半透外镜缺失')
        close(lens.depth, 0.518, 0.02, '外镜平面')
        const mirror = L(59.46, 58.75)
        assert(mirror?.id === g.owner && mirror.metal, '反射底板缺失')
        assert(!L(60.28, 59.146), '镜腔被填平')
      }
    checks.facing = ['positive-Y', 'negative-Y']
  } else assert(false, '未注册的实际零件')
}
