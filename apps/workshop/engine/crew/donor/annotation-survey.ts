import { at } from '../../coordinates.ts'
type Basis = MapBasis & { proof: string; zones: Keepout[] }
export type Specimen = Awaited<ReturnType<typeof survey>>
export type MeasuredPart = MappedPart & { optical: ReturnType<typeof evidence> }
import type { Board, MapBasis, PixelBox, Keepout } from './annotation-frame.ts'
import type { XY } from '../../project-types.ts'
import type { MappedPart } from './annotation-geometry.ts'
import sharp from 'sharp'
import { need, round, sha, hash } from '../../util.ts'
import { locate, interference } from './annotation-frame.ts'
import { categories } from './annotation-geometry.ts'

const inside = (f: Board, x: number, y: number, margin = 0) =>
  x > f.left + margin && x < f.right - margin && y > f.top + margin && y < f.bottom - margin
const intensity = (data: Buffer, n: number) =>
  Math.round((at(data, n) + at(data, n + 1) * 2 + at(data, n + 2)) / 4)
const idFor = (n: number) => 'R' + String(n + 1).padStart(3, '0')
// Isolated high-contrast islands are *review prompts*, not physical parts.
// One package can produce several islands and two pads can merge. Workers
// read the pixels and can retain a gap explicitly; no mirroring or tiling.
function islands({ basis, Y }: { basis: Basis; Y: Uint8Array }) {
  const { width: W, height: H } = basis.source
  const { fit, frame: f } = basis
  const board = new Uint8Array(Y.length)
  const queue = new Int32Array(Y.length)
  for (let i = 0; i < Y.length; i++) {
    if (at(Y, i) < 154) continue
    const [x, y] = locate(f, fit, [i % W, Math.floor(i / W)])
    if (inside(f, x, y, 0.55) && y < f.bottom - 3.48 && x > f.left + 1.1 && x < f.right - 1.1) board[i] = 1
  }
  const objects: { box: PixelBox; center: XY; area: number }[] = []
  for (let i = 0; i < board.length; i++) {
    if (!board[i]) continue
    let start = 0,
      end = 1,
      x = W,
      y = H,
      r = 0,
      b = 0,
      sumX = 0,
      sumY = 0,
      max = 0
    queue[0] = i
    board[i] = 0
    while (start < end) {
      const idx = at(queue, start++),
        px = idx % W,
        py = Math.floor(idx / W)
      x = Math.min(x, px)
      y = Math.min(y, py)
      r = Math.max(r, px)
      b = Math.max(b, py)
      max = Math.max(max, at(Y, idx))
      sumX += px
      sumY += py
      for (let v = -1; v <= 1; v++)
        for (let u = -1; u <= 1; u++) {
          const j = idx + v * W + u
          if (px + u >= 0 && px + u < W && board[j]) {
            board[j] = 0
            queue[end++] = j
          }
        }
    }
    const w = r - x + 1,
      h = b - y + 1
    if (end < 6 || Math.min(w, h) < 2 || max < 175) continue
    objects.push({ box: [x, y, w, h], center: [round(sumX / end, 2), round(sumY / end, 2)], area: end })
  }
  return objects
    .sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0])
    .map((r, i) => ({ id: idFor(i), ...r }))
}
export async function survey(basis: Basis, bytes: Buffer) {
  need(sha(bytes) === basis.source.hash, '原始照片哈希已变')
  const { data, info } = await sharp(bytes, { limitInputPixels: 6e6, failOn: 'error' })
    .autoOrient()
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width: W, height: H } = basis.source
  need(info.width === W && info.height === H && info.channels === 3, '原片像素或朝向已改变')
  const Y = new Uint8Array(W * H)
  for (let i = 0; i < Y.length; i++) Y[i] = intensity(data, i * 3)
  const specimen = { basis, Y }
  const regions = islands(specimen)
  return { ...specimen, regions, digest: hash([basis.proof, regions]) }
}
function outside(p: MappedPart, x: number, y: number) {
  const a = (p.angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    dx = x - p.x,
    dy = y - p.y
  return Math.max(Math.abs(dx * c + dy * s) - p.w / 2, Math.abs(-dx * s + dy * c) - p.h / 2)
}
export function evidence(specimen: Specimen, p: MappedPart) {
  const { basis, Y } = specimen,
    {
      frame: f,
      fit,
      source: { width: W, height: H },
    } = basis
  const [l, t, w, h] = p.sourceBox
  let min = 255,
    max = 0,
    dark = 0,
    light = 0,
    n = 0,
    sum = 0,
    ns = 0,
    outer = 0,
    core = 0,
    coreSum = 0
  let edges = 0,
    seams = 0
  const border = Math.max(2, Math.min(7, Math.round(Math.min(w, h) * 0.2)))
  for (let y = Math.max(0, Math.floor(t) - border); y < Math.min(H, t + h + border); y++)
    for (let x = Math.max(0, Math.floor(l) - border); x < Math.min(W, l + w + border); x++) {
      const v = at(Y, y * W + x)
      const point = locate(f, fit, [x + 0.5, y + 0.5])
      const margin = outside(p, ...point)
      if (Math.abs(margin) < 0.49 && x > 0 && y > 0 && x + 1 < W && y + 1 < H) {
        const i = y * W + x
        edges++
        if (Math.max(Math.abs(at(Y, i - 1) - at(Y, i + 1)), Math.abs(at(Y, i - W) - at(Y, i + W))) >= 15)
          seams++
      }
      if (margin > 0) {
        if (margin <= border * 0.115) {
          outer += v
          ns++
        }
        continue
      }
      min = Math.min(v, min)
      max = Math.max(v, max)
      n++
      sum += v
      if (v < 94) dark++
      if (v >= 150) light++
      if (margin < -0.2 * Math.min(p.w, p.h)) {
        core++
        coreSum += v
      }
    }
  need(n > 0, '原片像素不足 ' + p.id)
  return {
    pixels: n,
    range: max - min,
    mean: round(sum / n, 1),
    core: round(core ? coreSum / core : sum / n, 1),
    contrast: round(ns ? outer / ns - sum / n : 0, 1),
    dark: round(dark / n, 3),
    bright: round(light / n, 3),
    seam: round(edges ? seams / edges : 0, 3),
  }
}
export function problems(p: MappedPart, ev: ReturnType<typeof evidence>) {
  const v: string[] = [],
    k = p.category
  const add = (s: string) => v.push(p.id + ' ' + s)
  if (Math.max(ev.range, Math.abs(ev.contrast)) < 18) add('测框内外无足够光学反差，请核对是否为空板')
  if (['pmic', 'ic', 'dram'].includes(k)) {
    if (ev.core > 102 || ev.bright > 0.2 || ev.dark < 0.12) add('深色封装缺乏可见本体依据')
    // Black resin and solder resist can have the same median luma, and the
    // cast shadow is often darker than the resin. Require an actual seam.
    if (k === 'dram' && (ev.dark < 0.7 || ev.seam < 0.064))
      add('请依原片外廓复测大封装，避免只圈一部分或并入周围 PCB')
  }
  if (k === 'led' && (ev.bright < 0.24 || ev.mean < 104)) add('未见白色透镜本体，核实是否只是未装焊盘')
  if (k === 'inductor' && ev.mean < 95) add('电源区灰色模压体证据不足')
  if (['pad', 'testpoint'].includes(k) && ev.bright < 0.14) add('金属面反射证据不足')
  return v
}
export function unclaimed(specimen: Specimen, parts: MappedPart[]) {
  const {
    basis: { fit, frame },
  } = specimen
  return specimen.regions.filter((r) => {
    const [x, y] = locate(frame, fit, r.center)
    return !parts.some((p) => outside(p, x, y) <= 0.15)
  })
}
export function audit(specimen: Specimen, parts: MeasuredPart[], unknown: { region: string }[]) {
  const { frame: f, zones } = specimen.basis
  const affected = interference(parts, zones)
  const invalid = parts.flatMap((p) => problems(p, p.optical))
  const issues = [...affected, ...invalid]
  const counts = Object.fromEntries(categories.map((k) => [k, parts.filter((p) => p.category === k).length]))
  const by = (k: string) => parts.filter((p) => p.category === k)
  const center = (p: MappedPart) => Math.abs(p.x - f.edgeX) <= 15
  const chips = by('dram')
  const side = chips.filter((p) => p.x < f.edgeX).length
  if (
    chips.length !== 8 ||
    side !== 4 ||
    chips.some((p) => center(p) || p.y < f.bottom - 17 || p.y > f.bottom - 6) ||
    Math.max(...chips.map((p) => p.y)) - Math.min(...chips.map((p) => p.y)) > 2.3
  )
    issues.push('复测两侧各四个大封装，须逐个实测，对齐及避让由实拍决定')
  if (!parts.some((p) => center(p) && ['pmic', 'ic'].includes(p.category) && Math.min(p.w, p.h) > 2.5))
    issues.push('电源区方形封装待量，无法核实功能时选 ic')
  if (!by('ic').some((p) => center(p) && Math.min(p.w, p.h) <= 3.2 && p.y < f.bottom - 18))
    issues.push('请单独复测上部小封装，SPD 身份未核实，勿杜撰丝印')
  if (!by('inductor').some(center)) issues.push('中央电源区灰色模压方块待量')
  const led = by('led')
  if (!led.some((p) => p.y < f.bottom - 18) || !led.some((p) => p.y >= f.bottom - 18 && center(p)))
    issues.push('上下两处可辨透镜封装均待核，亮焊盘不能作为灯珠')
  if (!led.some((p) => Math.abs(p.angle) > 20 && Math.abs(p.angle) < 70))
    issues.push('请用四角实测旋转安装的发光封装')
  if (!counts.pad) issues.push('待记录空焊盘，请勿把未装位当作实装件')
  if (!counts.testpoint) issues.push('请核实圆形金属面，避免与贯穿孔混淆')
  const small = parts.filter((p) => ['passive', 'capacitor', 'resistor'].includes(p.category))
  if (!small.some(center) || !small.some((p) => p.x < f.edgeX - 15) || !small.some((p) => p.x > f.edgeX + 15))
    issues.push('请逐个检查两侧大封装周边和中央电源区的双端贴片')
  const uncovered = unclaimed(specimen, parts)
  const byId = new Map(uncovered.map((r) => [r.id, r]))
  const explained = new Set<string>()
  for (const u of unknown) {
    const r = byId.get(u.region)
    if (!r) {
      issues.push(u.region + ' 已有实测实物或当前原片不存在该观测点，请移除旧疑点')
      continue
    }
    if (explained.has(u.region)) issues.push(u.region + ' 重复列为待核')
    explained.add(u.region)
    if (r.area > 100) issues.push(u.region + ' 大块可见结构仍未解决，请核对是否遗漏主要元件')
  }
  const pending = uncovered.filter((r) => r.area >= 14 && !explained.has(r.id))
  if (pending.length)
    issues.push('仍有 ' + pending.length + ' 处强反差区域待量或逐一说明，查看 donor_annotation_regions')
  const inventory = {
    counts,
    parts: parts.length,
    zones: zones.length,
    reviewed: explained.size,
    residual: uncovered.length,
    required: pending.length,
    regions: specimen.regions.length,
    overlaps: affected.length,
    optical: invalid.length,
    spd: '未核实器件身份，仅保留可见外形',
    height: '封装和焊点高度未由单视图测得',
  }
  return { issues, inventory, pending, uncovered }
}
