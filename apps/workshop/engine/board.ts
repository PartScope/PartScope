import type { BoardPart, BoardMap, XY } from './project-types.ts'
import { at } from './coordinates.ts'
import { parse as csv } from 'csv-parse/sync'
import { need, Problem, round } from './util.ts'
import { policy } from '../rules/contract.ts'

export const readerVersion = 'pcb/1.2.0'
const split = (s: string) =>
  (s.match(/"(?:[^"\\]|\\.)*"|[^\s]+/g) || []).map((v) =>
    v[0] === '"' ? v.slice(1, -1).replaceAll('\\"', '"') : v,
  )
const n = (x?: string | number) => {
  const v = Number(x)
  need(x !== '' && x != null && Number.isFinite(v) && Math.abs(v) < 1e9, '点位坐标不完整或超出数值范围')
  return v
}
const side = (v = '') =>
  /^(?:bottom|bot|back|b|b\.cu|背面|反面)$/i.test(v)
    ? 'back'
    : /^(?:top|front|f|f\.cu|正面|元件面)$/i.test(v)
      ? 'front'
      : 'unknown'
const cleanNet = (v = '') =>
  /^(?:n\/?c|no[_ ]?net|unconnected|not[_ ]?connected|\?|-)?$/i.test((v ?? '').trim()) ? '' : v.trim()
interface Point {
  x: number
  y: number
  w?: number
  h?: number
}
type InputPart = Omit<BoardPart, 'x' | 'y' | 'w' | 'h'> & Partial<Point>
interface BoardInput extends Partial<
  Pick<BoardMap, 'routes' | 'outline' | 'vias' | 'warnings' | 'sourceNote' | 'unit'>
> {
  format: string
  parts: InputPart[]
  rawEntries?: number
}
function pointBounds(points: Point[]) {
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity
  for (const p of points) {
    const w = Math.max(0, p.w || 0) / 2,
      h = Math.max(0, p.h || 0) / 2
    l = Math.min(l, p.x - w)
    r = Math.max(r, p.x + w)
    t = Math.min(t, p.y - h)
    b = Math.max(b, p.y + h)
  }
  return {
    left: l,
    top: t,
    right: r,
    bottom: b,
    x: round((l + r) / 2),
    y: round((t + b) / 2),
    w: round(r - l),
    h: round(b - t),
  }
}
function finish({
  format,
  parts: input,
  routes = [],
  vias = [],
  outline = [],
  warnings = [],
  unit = 'mm',
  rawEntries,
  sourceNote = '',
}: BoardInput): BoardMap {
  const parts: BoardPart[] = []
  need(
    input.length && input.length <= policy.maxParts,
    '未能识别有效器件，或位号数超过上限。请检查文件类型。',
  )
  const nets = new Map<string, number>(),
    unique = new Set<string>()
  let pads = 0,
    linked = 0,
    empty = 0,
    back = 0,
    unplaced = 0,
    conflicting = 0
  const extent: Point[] = []
  for (const p of input) {
    need(p.ref && !unique.has(p.ref), '重复或空位号 ' + p.ref + '，请检查板面和来源')
    unique.add(p.ref)
    if (p.side === 'back') back++
    if (p.side === 'unknown') unplaced++
    const ids = new Map<string, string>()
    for (const a of p.pins) {
      pads++
      need(pads <= policy.maxPins, '焊盘数超过上限')
      a.net = cleanNet(a.net)
      a.x = round(n(a.x))
      a.y = round(n(a.y))
      if (a.net) {
        if (ids.has(a.num) && a.net !== ids.get(a.num)) conflicting++
        ids.set(a.num, a.net)
        linked++
        nets.set(a.net, (nets.get(a.net) || 0) + 1)
      }
    }
    if (!p.value) empty++
    const pb = p.pins.length ? pointBounds(p.pins) : null
    if (pb) {
      p.x ??= pb.x
      p.y ??= pb.y
      p.w = pb.w
      p.h = pb.h
      for (const a of p.pins) extent.push(a)
    }
    p.x = round(n(p.x))
    p.y = round(n(p.y))
    const part = { ...p, x: p.x, y: p.y, w: p.w ?? 0, h: p.h ?? 0 }
    if (!pb) extent.push(part)
    parts.push(part)
  }
  if (unplaced) warnings.push(unplaced + ' 个位号面别未知，不能作为正面实装依据')
  if (conflicting) warnings.push(conflicting + ' 个引脚有冲突网络，需复核原件')
  if (empty) warnings.push(empty + ' 个位号没有型号或值，不自动填补')
  if (pads > linked) warnings.push(pads - linked + ' 个焊盘没有具名网络，不合并为同网')
  if (!routes.length) warnings.push('没有铜线段。高亮仅表示同网端点，不表示走线或层叠。')
  else warnings.push('仅显示文件列出的铜线段。未展开的覆铜、区域和缺层不能推定为已连通。')
  if (!outline.length) warnings.push('没有板框。当前范围取焊盘外包框，不能用作实测板长。')
  const all = extent.concat(outline.flatMap((r) => r.points.map(([x, y]) => ({ x, y }))))
  const bounds = pointBounds(all)
  const counts = {
    references: parts.length,
    pads,
    nets: nets.size,
    connectedPads: linked,
    front: parts.length - back - unplaced,
    back,
    unknown: unplaced,
    unlabelled: empty,
    conflicting,
    segments: routes.length,
    vias: vias.length,
    rawEntries: rawEntries ?? parts.length,
  }
  return {
    version: readerVersion,
    format,
    unit,
    bounds,
    parts,
    nets: [...nets].map(([name, pins]) => ({ name, pins })),
    routes,
    outline,
    vias,
    warnings,
    sourceNote,
    counts,
    level: routes.length ? 'copper' : nets.size ? 'netlist' : 'placement',
  }
}
interface ShapePin {
  num: string
  stack: string
  x: number
  y: number
  side: string
}
interface Component {
  ref: string
  side: string
  device: string
  shape: string
  angle: number
  mirror?: boolean
  x?: number
  y?: number
}
function readGenCAD(src: string) {
  const shapes = new Map<string, ShapePin[]>(),
    devices = new Map<string, string>(),
    parts = new Map<string, Component>(),
    map = new Map<string, string>(),
    pads = new Map<string, [number, number, string]>(),
    stacks = new Map<string, undefined | string>()
  const rawRoutes: { net: string; layer: string; width: number; points: XY[] }[] = [],
    rawVias: { x: number; y: number; net: string }[] = [],
    rawOutline: { points: XY[] }[] = [],
    warnings: string[] = []
  let section = '',
    shape: ShapePin[] | undefined,
    device: undefined | string,
    current: Component | undefined,
    net = '',
    layer = '',
    unit = '',
    boolRepeated = 0,
    different = 0,
    rawEntries = 0,
    pad: undefined | string,
    stack: undefined | string,
    width = 0
  let shapePins = 0,
    dupes = 0,
    curRoute = '',
    missing = 0,
    arcs = 0
  for (const line of src.split(/\r?\n/)) {
    const s = line.trim()
    if (!s || s.startsWith(';')) continue
    if (s.startsWith('$')) {
      section = s.startsWith('$END') ? '' : s.slice(1).trim().toUpperCase()
      continue
    }
    const [cmd = '', ...a] = split(s),
      op = cmd.toUpperCase()
    const rest = a.join(' ')
    if (section === 'HEADER' && op === 'UNITS') unit = rest.toUpperCase()
    if (section === 'PADS') {
      if (op === 'PAD') pad = a[0]
      if (op === 'RECTANGLE' && pad) pads.set(pad, [Math.abs(n(a[2])), Math.abs(n(a[3])), 'rect'])
      if (op === 'CIRCLE' && pad) pads.set(pad, [2 * Math.abs(n(a[2])), 2 * Math.abs(n(a[2])), 'circle'])
    } else if (section === 'PADSTACKS') {
      if (op === 'PADSTACK') stack = a[0]
      if (op === 'PAD' && stack && !stacks.has(stack)) stacks.set(stack, a[0])
    } else if (section === 'SHAPES') {
      if (op === 'SHAPE') {
        shape = []
        shapes.set(at(a, 0), shape)
      }
      if (op === 'PIN' && shape) {
        need(++shapePins <= policy.maxPins, '焊盘数量超过上限')
        shape.push({ num: at(a, 0), stack: at(a, 1), x: n(a[2]), y: n(a[3]), side: side(a[4]) })
      }
    } else if (section === 'COMPONENTS') {
      if (op === 'COMPONENT') {
        rawEntries++
        const ref = at(a, 0)
        if (parts.has(ref)) {
          current = parts.get(ref)
          boolRepeated++
        } else {
          current = { ref, side: 'unknown', device: '', shape: '', angle: 0 }
          parts.set(ref, current)
        }
      }
      if (!current) continue
      if (op === 'PLACE') {
        const x = n(a[0]),
          y = n(a[1])
        if (
          current.x != null &&
          current.y != null &&
          (Math.abs(x - current.x) > 0.00001 || Math.abs(y - current.y) > 0.00001)
        )
          different++
        current.x = x
        current.y = y
      }
      if (op === 'LAYER') current.side = side(a[0])
      if (op === 'ROTATION') current.angle = n(a[0])
      if (op === 'DEVICE' && !current.device) current.device = at(a, 0)
      if (op === 'SHAPE') {
        current.shape = at(a, 0)
        current.mirror = a.slice(1).some((q) => q === 'MIRRORX' || q === 'FLIPX')
      }
    } else if (section === 'DEVICES') {
      if (op === 'DEVICE') device = a[0]
      if (op === 'PART' && device) devices.set(device, rest)
    } else if (section === 'SIGNALS') {
      if (op === 'SIGNAL') net = cleanNet(rest)
      if (op === 'NODE') {
        const key = a[0] + '\t' + a[1]
        if (map.has(key) && net !== map.get(key)) {
          dupes++
          map.set(key, '')
        } else map.set(key, net)
      }
    } else if (section === 'BOARD' || section === 'ROUTES') {
      if (op === 'ROUTE') curRoute = cleanNet(rest)
      if (op === 'LAYER') layer = rest
      if (op === 'WIDTH' && Number.isFinite(Number(a[0]))) width = Number(a[0])
      if (op === 'LINE' && a.length >= 4) {
        const r: { points: XY[] } = {
          points: [
            [n(a[0]), n(a[1])],
            [n(a[2]), n(a[3])],
          ],
        }
        if (section === 'BOARD') rawOutline.push(r)
        else if (curRoute) rawRoutes.push({ ...r, net: curRoute, layer, width })
      }
      if (op === 'VIA' && a.length >= 3 && Number.isFinite(Number(a[1])) && Number.isFinite(Number(a[2])))
        rawVias.push({ x: n(a[1]), y: n(a[2]), net: curRoute })
      if (op === 'ARC') arcs++
    }
  }
  need(!different, '重复位号的放置坐标不一致，需拆分板面或修订')
  const factor = { MM: 1, INCH: 25.4, INCHES: 25.4, MILS: 0.0254, MIL: 0.0254, THOU: 0.0254 }[unit]
  // Certain repair exports repeat COMPONENT per pad and encode absolute
  // pin positions. Adding PLACE again would mislocate every component.
  const absolute =
    boolRepeated > 0 &&
    shapePins === rawEntries &&
    !unit &&
    /TESTCAD\s+[\d.]+\s+IMPACT/i.test(src.slice(0, 600))
  const f = absolute || !factor ? 1 : factor
  if (absolute)
    warnings.push('识别为逐焊盘重复位号的 IMPACT 文件，按原始 PIN 位置合并。未声明单位，须另做尺度配准。')
  else if (!factor) warnings.push('未声明可识别的绝对单位，保留文件坐标')
  if (dupes) warnings.push(dupes + ' 个引脚在不同网络中重复，已取消对应连接')
  if (arcs) warnings.push(arcs + ' 段圆弧未展开，不代表完整铜线')
  const items: InputPart[] = []
  let matched = 0
  for (const p of parts.values()) {
    const shape = shapes.get(p.shape) || []
    if (!shape.length) missing++
    const t = (p.angle * Math.PI) / 180,
      c = Math.cos(t),
      s = Math.sin(t)
    const pins = shape.map((a) => {
      const [w, h, geometry] = pads.get(stacks.get(a.stack) || a.stack) || [0, 0, 'point']
      const x = p.mirror ? -a.x : a.x,
        y = a.y,
        key = p.ref + '\t' + a.num
      if (map.has(key)) matched++
      return {
        num: a.num,
        net: map.get(key) || '',
        x: f * (absolute ? a.x : (p.x ?? 0) + c * x - s * y),
        y: -f * (absolute ? a.y : (p.y ?? 0) + s * x + c * y),
        w: round(f * w),
        h: round(f * h),
        shape: geometry,
      }
    })
    const item: InputPart = {
      ref: p.ref,
      side: p.side,
      angle: -p.angle,
      footprint: p.shape,
      value: devices.get(p.device) || '',
      pins,
    }
    if (!absolute || !pins.length) {
      item.x = n(p.x) * f
      item.y = -n(p.y) * f
    }
    items.push(item)
  }
  if (missing) warnings.push(missing + ' 个封装没有焊盘几何')
  if (map.size > matched) warnings.push(map.size - matched + ' 条网表节点未匹配焊盘')
  const line = <T extends { width?: number; points: XY[] }>(r: T) => ({
    ...r,
    width: (r.width || 0) * f,
    points: r.points.map(([x, y]): [number, number] => [round(x * f), round(-y * f)]),
  })
  const out = finish({
    format: 'GenCAD' + (absolute ? ' · IMPACT' : ''),
    parts: items,
    rawEntries,
    warnings,
    unit: absolute || !factor ? 'raw' : 'mm',
    routes: rawRoutes.map(line),
    outline: rawOutline.map(line),
    vias: rawVias.map((v) => ({ ...v, x: v.x * f, y: -v.y * f })),
    sourceNote: absolute
      ? '重复位号按面别后缀保留。中心取焊盘外包框，不推断实装、尺寸或方向。'
      : '按封装局部坐标加旋转与放置变换。背面请用实物锚点再次核对。',
  })
  out.counts.conflicting += dupes
  return out
}

// Read S-expressions as data. Never eval library or user-defined fields.
type Expression = (string | Expression)[]
const atom = (v: Expression, i: number) => {
  const value = v[i]
  need(value == null || typeof value === 'string', 'Unexpected KiCad list')
  return value
}
function sexpr(text: string) {
  const root: Expression = []
  const stack: Expression[] = [root]
  let tokens = 0
  for (const m of text.matchAll(/"(?:[^"\\]|\\.)*"|\(|\)|[^\s()"]+/g)) {
    need(++tokens < 4e6 && stack.length <= 100, 'KiCad 数据过大或嵌套异常')
    const s = m[0]
    if (s === '(') {
      const a: Expression = []
      at(stack, stack.length - 1).push(a)
      stack.push(a)
    } else if (s === ')') {
      need(stack.length > 1, 'KiCad 括号不匹配')
      stack.pop()
    } else at(stack, stack.length - 1).push(s[0] === '"' ? s.slice(1, -1).replaceAll('\\"', '"') : s)
  }
  const pcb = root[0]
  need(stack.length === 1 && Array.isArray(pcb) && pcb[0] === 'kicad_pcb', '未识别 KiCad 根节点')
  return pcb
}
function readKiCad(text: string) {
  const root = sexpr(text)
  const many = (a: Expression, key: string) =>
    a.filter((v): v is Expression => Array.isArray(v) && v[0] === key)
  const get = (a: Expression, key: string): Expression =>
    a.find((v): v is Expression => Array.isArray(v) && v[0] === key) ?? []
  const dict = new Map(many(root, 'net').map((v) => [atom(v, 1), atom(v, 2) ?? atom(v, 1)]))
  const net = (a: Expression) => {
    const v = get(a, 'net'),
      id = atom(v, 1),
      label = atom(v, 2)
    return id === '0' && !label ? '' : cleanNet(label ?? dict.get(id) ?? (/^\d+$/.test(id ?? '') ? '' : id))
  }
  const pos = (a: Expression, k: string): XY => {
    const v = get(a, k)
    return [n(atom(v, 1)), n(atom(v, 2))]
  }
  const parts: InputPart[] = [],
    routes: BoardMap['routes'] = [],
    vias: BoardMap['vias'] = [],
    outline: BoardMap['outline'] = [],
    warnings: string[] = []
  let anon = 0,
    arc = 0,
    curves = 0,
    curvePoints = 0
  function curve(v: Expression): XY[] | null {
    if (!get(v, 'mid').length) return null
    const a = pos(v, 'start'),
      b = pos(v, 'mid'),
      c = pos(v, 'end')
    const u = b[0] - a[0],
      w = b[1] - a[1],
      i = c[0] - a[0],
      j = c[1] - a[1]
    const det = 2 * (u * j - w * i)
    if (Math.abs(det) < 1e-10) return null
    const ab = u * u + w * w,
      ac = i * i + j * j
    const x = a[0] + (ab * j - ac * w) / det,
      y = a[1] + (ac * u - ab * i) / det,
      r = Math.hypot(a[0] - x, a[1] - y)
    const tau = Math.PI * 2,
      theta = (p: [number, number]) => Math.atan2(p[1] - y, p[0] - x),
      begin = theta(a)
    const through = (theta(b) - begin + tau) % tau,
      end = (theta(c) - begin + tau) % tau
    const angle = through < end ? end : end - tau
    const steps = Math.max(
      4,
      Math.ceil(Math.abs(angle) / Math.min(0.16, 2 * Math.acos(Math.max(-1, 1 - 0.008 / r)))),
    )
    need(steps <= 10000 && (curvePoints += steps + 1) <= 2000000, '点位文件圆弧精度或数量超出处理范围')
    curves++
    return Array.from({ length: steps + 1 }, (_, k): XY =>
      k === 0
        ? a
        : k === steps
          ? c
          : [x + r * Math.cos(begin + (angle * k) / steps), y + r * Math.sin(begin + (angle * k) / steps)],
    )
  }
  for (const v of root) {
    if (!Array.isArray(v)) continue
    const op = atom(v, 0) ?? ''
    if (op === 'footprint' || op === 'module') {
      const prop = (key: string) => {
        const property = many(v, 'property').find((t) => t[1] === key)
        const text = many(v, 'fp_text').find((t) => atom(t, 1)?.toLowerCase() === key.toLowerCase())
        return (property && atom(property, 2)) || (text && atom(text, 2)) || ''
      }
      const ref = prop('Reference') || 'unassigned-' + ++anon
      const [x, y] = pos(v, 'at'),
        angle = -n(atom(get(v, 'at'), 3) || 0)
      const c = Math.cos((angle * Math.PI) / 180),
        s = Math.sin((angle * Math.PI) / 180)
      const pins = many(v, 'pad').map((a) => {
        const [u, w] = pos(a, 'at'),
          size = pos(a, 'size')
        const turn = -n(atom(get(a, 'at'), 3) || 0),
          rot = (turn * Math.PI) / 180,
          cx = Math.abs(Math.cos(rot)),
          sy = Math.abs(Math.sin(rot))
        return {
          num: String(a[1]),
          x: x + c * u - s * w,
          y: y + s * u + c * w,
          w: round(size[0] * cx + size[1] * sy),
          h: round(size[0] * sy + size[1] * cx),
          native: size,
          turn,
          net: net(a),
          kind: atom(a, 2),
          shape: atom(a, 3),
        }
      })
      const dnp = get(v, 'attr').includes('dnp')
      parts.push({
        ref,
        side: side(atom(get(v, 'layer'), 1)),
        x,
        y,
        angle,
        value: prop('Value'),
        footprint: atom(v, 1) ?? '',
        dnp,
        pins,
      })
    } else if (op === 'segment') {
      const name = net(v)
      if (name)
        routes.push({
          points: [pos(v, 'start'), pos(v, 'end')],
          net: name,
          layer: atom(get(v, 'layer'), 1) ?? '',
          width: n(atom(get(v, 'width'), 1)),
        })
    } else if (op === 'via') {
      const [x, y] = pos(v, 'at')
      vias.push({
        x,
        y,
        net: net(v),
        diameter: n(atom(get(v, 'size'), 1)),
        layers: get(v, 'layers')
          .slice(1)
          .filter((layer) => typeof layer === 'string'),
      })
    } else if (op === 'arc') {
      const name = net(v),
        points = curve(v)
      if (name && points)
        routes.push({
          points,
          net: name,
          layer: atom(get(v, 'layer'), 1) ?? '',
          width: n(atom(get(v, 'width'), 1)),
          arc: true,
        })
      else arc++
    } else if (op.startsWith('gr_') && atom(get(v, 'layer'), 1) === 'Edge.Cuts') {
      if (op === 'gr_line') outline.push({ points: [pos(v, 'start'), pos(v, 'end')] })
      else if (op === 'gr_rect') {
        const [x, y] = pos(v, 'start'),
          [u, w] = pos(v, 'end')
        outline.push({
          points: [
            [x, y],
            [u, y],
            [u, w],
            [x, w],
            [x, y],
          ],
        })
      } else if (op === 'gr_poly') {
        const points = many(get(v, 'pts'), 'xy').map((q): XY => [n(atom(q, 1)), n(atom(q, 2))])
        if (points.length >= 3) outline.push({ points: [...points, at(points, 0)] })
      } else if (op === 'gr_arc') {
        const points = curve(v)
        if (points) outline.push({ points, arc: true })
        else arc++
      } else if (op === 'gr_circle') {
        const [x, y] = pos(v, 'center'),
          [u, w] = pos(v, 'end'),
          r = Math.hypot(u - x, w - y)
        outline.push({
          points: Array.from({ length: 65 }, (_, i): [number, number] => [
            x + r * Math.cos((i * Math.PI) / 32),
            y + r * Math.sin((i * Math.PI) / 32),
          ]),
        })
      } else arc++
    }
  }
  if (anon) warnings.push(anon + ' 个封装没有位号，使用临时编号')
  if (arc) warnings.push(arc + ' 个圆弧或特殊边界未展开')
  return finish({
    format: 'KiCad PCB',
    parts,
    routes,
    vias,
    outline,
    warnings,
    sourceNote:
      '读取文件中的毫米坐标、封装、焊盘、过孔和直线段。' +
      (curves ? curves + ' 段三点圆弧按最大弦高 0.008 mm 采样。' : '') +
      '未将覆铜计算为路径。',
  })
}
export function csvTable(text: string) {
  const header = text.split(/\r?\n/, 1)[0] ?? ''
  const sep = header.includes('\t') ? '\t' : header.includes(';') ? ';' : ','
  try {
    return csv<Record<string, string>>(text, {
      bom: true,
      trim: true,
      columns: true,
      delimiter: sep,
      skip_empty_lines: true,
      max_record_size: 32768,
    })
  } catch {
    throw new Problem('表格列数或引号不正确，请按 CSV 模板填写')
  }
}
function readTable(src: string) {
  const rows = csvTable(src),
    map = new Map<string, InputPart>()
  for (const [i, v] of rows.entries()) {
    const o = Object.fromEntries(
      Object.entries(v).map(([key, val]) => [key.toLowerCase().replace(/[\s_.()-]/g, ''), val]),
    )
    const ref = (o.ref || o.reference || o.designator || o.位号 || '').trim()
    need(ref, '点位表第 ' + (i + 2) + ' 行缺少 Ref 位号')
    const face = side(o.side || o.layer || o.面别)
    const x = n(o.xmm ?? o.posx ?? o.x ?? o.横坐标),
      y = n(o.ymm ?? o.posy ?? o.y ?? o.纵坐标)
    const pin = o.pin || o.pad || o.焊盘,
      net = cleanNet(o.net || o.网络)
    const value = o.value || o.mpn || o.型号 || o.val || o.值 || ''
    const footprint = o.footprint || o.package || o.封装 || '',
      turn = o.angle || o.rot || o.rotation || o.角度
    if (!map.has(ref)) map.set(ref, { ref, side: face, value, footprint, angle: n(turn || 0), pins: [] })
    const p = map.get(ref)
    need(p, 'Missing reference')
    need(
      p.side === face &&
        (!p.value || !value || p.value === value) &&
        (!footprint || !p.footprint || p.footprint === footprint) &&
        (!turn || n(turn) === p.angle),
      ref + ' 面别、型号、封装或角度冲突，请核对表格',
    )
    p.value ||= value
    p.footprint ||= footprint
    if (/^(?:true|1|dnp|yes|未装|空焊)$/i.test(o.dnp || o.未装 || '')) p.dnp = true
    if (pin) p.pins.push({ num: pin, x, y, net, w: n(o.padw || 0), h: n(o.padh || 0) })
    else {
      need(p.x === undefined && !net, '每个无焊盘位号只能有一行，有网络时必须填写 Pin')
      p.x = x
      p.y = y
    }
  }
  return finish({
    format: 'XY / CSV',
    parts: [...map.values()],
    rawEntries: rows.length,
    sourceNote: '按列读取 X、Y，输入单位为毫米。同一位号可有多行焊盘。',
  })
}
export function readBoard(bytes: Buffer) {
  const src = bytes
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trim()
  need(
    !src.slice(0, 3000).includes('\0'),
    '该文件为二进制或封装格式，请从阅读器另存为明文 GenCAD、KiCad PCB 或导出 CSV。原件不作猜测。',
  )
  if (/^\$HEADER\b/im.test(src) && /\$COMPONENTS\b/im.test(src)) return readGenCAD(src)
  if (src.startsWith('(kicad_pcb')) return readKiCad(src)
  if (/(?:Ref|designator|位号)/i.test(src.slice(0, 230)) && /[,;\t]/.test(src.slice(0, 230)))
    return readTable(src)
  throw new Problem('未识别点位格式。支持明文 GenCAD、KiCad PCB 和 XY/焊盘 CSV，其他格式请从原阅读器导出。')
}
