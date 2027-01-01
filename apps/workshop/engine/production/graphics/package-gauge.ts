import type { Vector, XY } from '../../project-types.ts'
import type { GaugeReader, GaugeSpec, GaugePlan } from '../types.ts'
// Independent ray checks. The gauge reads re-imported stock geometry only.
import { need, requireValue } from '../../util.ts'
import { inspectStock } from './pcie-gauge.ts'
const references: Record<string, { size: Vector; n: number | null; pitch: number | null }> = {
  'choke-window-951-734': { size: [13, 7.34, 4.556], n: null, pitch: null },
  'gddr7-fbga266': { size: [14, 12, 1.1], n: 266, pitch: 0.73 },
  'lqfp48-7x7-p050': { size: [9, 9, 1.5], n: 48, pitch: 0.5 },
  'can-smd-d63-h71': { size: [6.3, 6.3, 7.1], n: null, pitch: null },
  'header-3p-p20-window': { size: [9.31, 4.355, 5.97], n: 3, pitch: 2 },
  'header-2x6-p20-keyed': { size: [15.48, 6.26, 5.97], n: 12, pitch: 2 },
}
export function packageGauge(io: GaugeReader, g: GaugeSpec, plan: GaugePlan) {
  const first = io.total(),
    p = plan.parts.find((a) => a.id === g.owner)
  const r = references[g.type]
  function check(q: unknown, why: string): asserts q {
    requireValue(q, g.type + ' · ' + why, 422, 'GAUGE')
  }
  check(p && r && p.side === 'front' && g.contacts === r.n && g.pitch === r.pitch, '型号或引脚契约不符')
  const angle = (Number(p.angle || 0) * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle)
  const h = r.size[2],
    Z = (p.z ?? 0) - h / 2
  const lift = ([x, y, z]: Vector): Vector => [p.x + c * x - s * y, p.y + s * x + c * y, Z + z]
  const cast = (a: Vector, b: Vector) => io.segment(lift(a), lift(b))
  const sense = (a: Vector, b: Vector, type: boolean, why: string) => {
    const hit = cast(a, b)
    check(hit?.id === p.id && hit.metal === type, why)
    return hit.depth
  }
  const top = (x: number, y: number, m: boolean, z: number, why: string) => {
    const depth = sense([x, y, h + 0.1], [x, y, -0.01], m, why)
    check(Math.abs(h + 0.1 - depth - z) < 0.021, why + ' 高度偏差 ' + (h + 0.1 - depth))
  }
  const gap = (a: Vector, b: Vector, why: string) => check(!cast(a, b), why)
  let checks = 0
  if (r.n === 266) {
    // Reference positions are independent of the generator. Cast inside each
    // toe, through every channel and from the side of all reflowed balls.
    for (let col = 0; col < 19; col++) {
      const x = -6.57 + col * 0.73
      gap([x, -0.755, 0.105], [x, 0.755, 0.105], '中央间隔受阻')
      for (let row = 0; row < 14; row++) {
        const y = row < 7 ? -5.5 + 0.75 * row : 1 + 0.75 * (row - 7)
        for (const off of [-0.102, 0, 0.102]) {
          const depth = sense([x + off, y, -0.054], [x + off, y, 0.158], true, '焊球偏位 ' + col + '/' + row)
          check(Math.abs(depth - 0.054) < 0.008, '球底不共面')
        }
        for (const d of [-1, 1]) {
          const side = sense([x + d * 0.27, y, 0.105], [x, y, 0.105], true, '缺少焊球弧面')
          check(Math.abs(side - 0.068) < 0.01, '焊球径向偏差')
        }
        gap([x + 0.292, y, -0.005], [x + 0.292, y, 0.19], '列间桥连')
        gap([x, y + 0.288, 0.19], [x, y + 0.288, 0.009], '行间桥连')
        checks++
      }
    }
    for (const d of [-1, 1]) {
      top(d * 6.81, 0, false, 1.1, '封装长边')
      top(0, d * 5.81, false, 1.1, '封装短边')
      top(d * 6.981, 0, false, 0.39, '露出的载板边缘')
    }
    top(0, 0, false, 1.1, '环氧模封表面')
    check(checks === 266, '阵列不完整')
  } else if (r.n === 48) {
    for (let j = 0; j < 4; j++) {
      const at = (a: number, b: number): XY =>
        j === 0 ? [a, b] : j === 1 ? [-a, b] : j === 2 ? [b, a] : [b, -a]
      top(...at(3.276, 0), false, 1.5, '塑封体边缘')
      gap([...at(3.51, 0), 1.5], [...at(3.51, 0), 0.91], '塑封宽度超过 7 mm')
      for (let i = 0; i < 12; i++) {
        const u = (i - 5.5) * 0.5,
          n = '第 ' + (i + 12 * j + 1) + ' 脚'
        for (const a of [4.16, 4.46])
          for (const d of [-0.094, 0, 0.094]) top(...at(a, u + d), true, 0.14, n + ' 趾宽或节距')
        for (const d of [-0.123, 0.123])
          gap([...at(4.34, u + d), 0.34], [...at(4.34, u + d), 0.003], n + ' 焊趾黏连')
        const foot = sense([...at(4.3, u), -0.063], [...at(4.3, u), 0.245], true, n + ' 离面')
        check(Math.abs(foot - 0.063) < 0.004, n + ' 不共面')
        sense([...at(3.766, u), 0.45], [...at(4.01, u), 0.45], true, n + ' 缺少成形折弯')
        top(...at(3.591, u), true, 0.87, n + ' 缺少肩部')
        checks++
      }
    }
    top(-2.77, 2.68, false, 1.401, '1 号定位盲孔')
    top(2.77, -2.68, false, 1.5, '方向错误')
  } else if (g.type === 'choke-window-951-734') {
    for (const side of [-1, 1]) {
      const xr = (d: number) => -0.325 + d * side,
        tip = side > 0 ? 6.825 : 6.175
      for (const y of [-1.486, 0, 1.486]) {
        top(xr(tip - 0.206), y, true, 0.303, '镀锡区')
        const seat = sense([xr(tip - 0.33), y, -0.049], [xr(tip - 0.33), y, 0.162], true, '端脚未落座')
        check(Math.abs(seat - 0.049) < 0.004, '端脚共面度')
        top(xr(4.87), y, true, 2.827, '弯折上肩')
        gap([xr(4.9), y, 0.49], [xr(4.9), y, 2.28], '折弯侧隙封闭')
        for (const height of [0.596, 1.191, 2.29]) {
          const d = sense([xr(5.94), y, height], [xr(4.95), y, height], true, '弯脚断开')
          check(Math.abs(d - 0.6045) < 0.011, '折弯外缘漂移')
        }
        checks++
      }
      for (const y of [-1.78, -1.694, 1.694, 1.78]) {
        const section = (d: number): [number, number, number] => [xr(tip - 0.294), y, d]
        if (Math.abs(y) > 1.73) gap(section(0.4), section(-0.1), '端片过宽')
        else top(xr(tip - 0.294), y, true, 0.261, '切边或端片宽度')
        checks++
      }
      top(xr(4.61), 0, false, 4.556, '本体宽度')
      top(xr(0), 3.53 * side, false, 4.556, '本体短边')
      gap([xr(4.8), 2.03, 4.66], [xr(4.8), 2.03, 0.06], '本体超过 9.51 mm')
      gap([xr(4.719), 3.626 * side, 4.66], [xr(4.719), 3.626 * side, 0.06], '模压角缺少圆角')
      checks += 4
    }
  } else if (r.n === null) {
    top(0, 0, true, 7.1, '盖高')
    for (let i = 0; i < 32; i++) {
      const arc = (a: number): [number, number] => [
        a * Math.cos((i * Math.PI) / 16),
        a * Math.sin((i * Math.PI) / 16),
      ]
      top(...arc(2.68), true, 7.1, '铝盖印刷平面不足')
      const edge = sense([...arc(3.381), 3.4], [...arc(2.8), 3.4], true, '罐体缺口')
      const fillet = sense([...arc(3.381), 1.5], [...arc(2.65), 1.5], true, '卷边缺失')
      check(Math.abs(3.381 - edge - 3.15) < 0.007 && fillet - edge > 0.22, '外径或滚槽不符')
      checks++
    }
    gap([-3.02, 3.02, 0.9], [-3.02, 3.02, 0.01], '极性侧未倒角')
    sense([3.02, 3.02, 0.91], [3.02, 3.02, 0.01], false, '底座缺失')
  } else {
    const three = r.n === 3,
      y0 = three ? 0.2275 : 0
    const pins = three
      ? [-2, 0, 2].map((x): XY => [x, y0])
      : Array.from({ length: 12 }, (_, i): [number, number] => [-5 + 2 * (i % 6), i < 6 ? -1 : 1])
    for (const [x, y] of pins) {
      top(x, y, true, 5.57, '针尖位置错误')
      for (const d of [-1, 1])
        for (const [u, v] of [
          [d, 0],
          [0, d],
        ] as const) {
          sense(
            [x + 0.216 * u, y + 0.216 * v, 5.57],
            [x + 0.216 * u, y + 0.216 * v, 4.88],
            true,
            '针体小于方形包络',
          )
          gap([x + 0.252 * u, y + 0.252 * v, 5.63], [x + 0.252 * u, y + 0.252 * v, 1.34], '端子过宽或短接')
        }
      top(x + 0.46, y, false, three ? 1.235 : 1.24, '插槽未清空')
      checks++
    }
    const wall = three ? -1.42 : -2.78
    top(0.185, wall, false, 5.97, '后墙方向')
    if (three) {
      gap([0, 2.31, 3.36], [0, 1.04, 3.36], '三针导入窗被挡')
      gap([2.71, 2.31, 3.36], [2.71, 1.04, 3.36], '侧窗被挡')
      sense([0, -2.26, 3.36], [0, -2.01, 3.36], false, '背扣短缺')
      top(2.66, 1.87, false, 5.97, '侧窗上梁')
    } else {
      for (const d of [-1, 1]) {
        gap([4.57 * d, 3.21, 3.51], [4.57 * d, 1.86, 3.51], '双排插接定位口被挡')
        top(6.2 * d, 2.87, false, 5.97, '定位口肩部')
      }
      top(0, 2.87, false, 5.97, '双排前墙')
    }
  }
  return {
    id: g.id,
    type: g.type,
    owner: g.owner,
    contacts: r.n,
    pitch: r.pitch,
    checks,
    thickness: h,
    rays: io.total() - first,
    ...(r.n === null ? { mechanical: true } : {}),
  }
}
export async function inspectPackage(id: string, bytes: Buffer) {
  const r = references[id]
  need(r, '未知量规 ' + id)
  const result = await inspectStock(bytes, r.size, { type: id, contacts: r.n, pitch: r.pitch })
  need(
    'checks' in result && typeof result.checks === 'number' && 'thickness' in result,
    'Missing package measurements',
  )
  return result
}
