import { map3 } from './axes.ts'
import type { MemoryInfo, Bounds } from './hardware.ts'
import type {
  BoardInfo,
  BuildConfig,
  FitState,
  Evaluation,
  FitContext,
  HardwareProduct,
  MemorySeats,
  BoardFrame,
  MemoryBridge,
  Pose,
  Triple,
  AssemblyAsset,
  IssueLevel,
} from './types.ts'
import { Box3, Matrix4, Quaternion, Vector3 } from 'three'

type Anchor = { center: Vector3; rot: Quaternion; estimated?: boolean }
type Bridge = NonNullable<MemoryInfo['bridge']>
type Kit = MemoryInfo & { modules: [{ edge: Triple; ids: string[] }, { edge: Triple; ids: string[] }] }
type Obstacle = Bounds & { label?: string; id?: string }
const xyz = (a?: number[]): a is Triple => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const ids = (a: string[]) =>
  Array.isArray(a) && a.length > 0 && a.every((id) => typeof id === 'string' && id.length)
const mm = (n: number) => Math.round(n * 1000) / 1000
const within = (range: number[], pitch: number) =>
  Array.isArray(range) &&
  range.length === 2 &&
  range.every(Number.isFinite) &&
  pitch >= range[0]! - 1e-6 &&
  pitch <= range[1]! + 1e-6
const up = new Vector3(0, 0, 1)
const flip = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI)

// The connector direction is measured along +X. A kit built from the other
// face reverses both its length and its front, never its insertion axis.
export function memoryRotation(rot: Quaternion, info: MemoryInfo, measuredTurn?: number) {
  return (info.edgeTurn ?? measuredTurn) === 2 ? rot.clone().multiply(flip) : rot
}

function kitValid(info?: MemoryInfo): info is Kit {
  if (
    !info ||
    !Array.isArray(info.modules) ||
    info.modules.length !== 2 ||
    !info.modules.every((m) => ids(m?.ids) && xyz(m.edge)) ||
    ![0, 2].includes(info.edgeTurn ?? 0) ||
    (info.fitHidden != null && !Array.isArray(info.fitHidden))
  )
    return false
  const b = info.bridge
  const fasteners = b?.fasteners ?? []
  if (
    b &&
    (!ids(b.ids) ||
      !xyz(b.center) ||
      !xyz(b.size) ||
      !b.size.every((n) => n > 0) ||
      !Number.isFinite(b.top) ||
      b.top < info.height ||
      !Array.isArray(fasteners) ||
      !fasteners.every((f) => [0, 1].includes(f?.module) && ids(f.ids)))
  )
    return false
  const members = [...info.modules, ...fasteners, ...(b ? [b] : [])].flatMap((q) =>
    q.ids.map((id) => id.toLowerCase()),
  )
  return new Set(members).size === members.length
}

// Coordinates relative to the upper-left PCB corner, in the same right-handed
// frame as cooler zones. Older boards have a slot mesh but no keyed seat.
function sockets(
  board: BoardInfo,
  slots: string[],
  frame: BoardFrame | undefined,
  measurements?: MemorySeats,
): (Anchor | undefined)[] {
  const seats = board.rules?.frame?.seats
  const turn = new Quaternion().setFromAxisAngle(up, ((board.rules?.frame?.turns || 0) * Math.PI) / 2)
  const origin = new Vector3(board.w / 2, -board.h / 2, 0)
  return slots.map((name) => {
    const seat = seats?.[name]
    if (seat && xyz(seat.at) && xyz(seat.axis) && !seat.axis[2] && Math.hypot(...seat.axis) > 0) {
      const [x, y, z] = seat.at
      const a = new Vector3(seat.axis[0], -seat.axis[1], 0).normalize().applyQuaternion(turn)
      const rot = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(a, up, a.clone().cross(up)))
      return { center: new Vector3(x, -y, z).sub(origin).applyQuaternion(turn).add(origin), rot }
    }
    const measured = measurements?.[name]
    const slot =
      frame?.memory(name) ||
      (measured && {
        center: new Vector3(...measured.center),
        rot: new Quaternion(...measured.rot),
      })
    if (slot?.center) return { ...slot, center: slot.center.clone().add(origin), estimated: true }
  })
}

export function chooseMemoryPair(
  board: BoardInfo,
  config: BuildConfig,
  fit: FitState,
  mem: (level: IssueLevel, title: string, detail: string) => void,
) {
  if (fit.count !== 2 || !board.two || !board.four) return
  const pairs = [board.two]
  const same = (a: string[], b: string[]) => a.length === 2 && b.every((id) => a.includes(id))
  for (const [i, a] of board.four.entries())
    for (const b of board.four.slice(i + 1)) {
      if (!same(board.two, [a, b])) pairs.push([a, b])
    }
  fit.pairSlots = pairs
  const chosen = Array.isArray(config.dimmPair) && pairs.find((p) => same(config.dimmPair!, p))
  if (!chosen || chosen === board.two) return
  fit.dimm = chosen
  fit.otherSlot = !board.pairOptions?.some((p) => same(chosen, p))
  if (fit.otherSlot)
    mem(
      'warn',
      '仅作机械试装 · ' + chosen.join(' + '),
      '主板推荐双条安装在 ' +
        board.two.join(' + ') +
        '。当前插法只用于核对尺寸和固定孔，不能据此判断可启动。',
    )
}

function boxAt(seat: Anchor, size: Triple, top: number, label = '') {
  const center = seat.center.clone().addScaledVector(up, top - size[1] / 2)
  const box = new Box3()
    .setFromCenterAndSize(new Vector3(), new Vector3(...size))
    .applyMatrix4(new Matrix4().makeRotationFromQuaternion(seat.rot).setPosition(center))
  return { label, min: box.min.toArray(), max: box.max.toArray() }
}

function moduleBoxes(anchors: Anchor[], info: MemoryInfo, slots: string[]) {
  const size: Triple = [info.length || 133.35, info.height, info.thickness || 7]
  return anchors.map((m, i) => boxAt(m, size, info.height, slots[i]))
}

function signedGap(a: Bounds, b: Bounds) {
  return Math.max(...a.min.map((n, i) => Math.max(n - b.max[i]!, b.min[i]! - a.max[i]!)))
}

function boardObstacles(
  product: HardwareProduct | undefined,
  frame: BoardFrame | undefined,
  board: BoardInfo,
  fit: FitState,
  slots: string[],
  sill: number,
) {
  const { profile, data } = product || {}
  const components = data?.components || []
  const kinds = new Map(components.map((c) => [c.id, c.kind]))
  // A board-supplied DIMM fan is removable only when its whole guard/rotor
  // group is explicitly taken off in each selected socket's assembly view.
  const cover = profile?.parts?.find?.(
    (p) =>
      Array.isArray(p.members) &&
      p.members.some((key) => kinds.get(key) === 'rotor') &&
      p.members.some((key) => kinds.get(key) === 'guard') &&
      p.members.every(
        (key) =>
          ['guard', 'rotor'].includes(kinds.get(key) ?? '') &&
          slots.every((name) => profile.shots?.[name]?.main?.hidden?.includes(key)),
      ),
  )
  const card = new Set(board.extension?.members || [])
  const keep = (id: string) => !cover?.members?.includes(id) && !(fit.extension?.omitted && card.has(id))
  const obstacles: (Bounds & { label?: string })[] = []
  if (frame?.valid) {
    const origin = new Vector3(board.w / 2, -board.h / 2, 0)
    for (const part of components) {
      if (!xyz(part.center) || !xyz(part.size) || part.side === 'back' || part.fitHidden || !keep(part.id))
        continue
      const center = frame.point(part.center).add(origin)
      if (center.z + part.size[2] / 2 < sill) continue
      obstacles.push(boxAt({ center, rot: frame.q }, part.size, part.size[1] / 2, part.label || part.id))
    }
  }
  for (const part of board.mount?.outliers || []) {
    if (!kinds.has(part.id) && xyz(part.max) && xyz(part.min) && part.max[2] >= sill && keep(part.id))
      obstacles.push({ ...part, label: card.has(part.id) ? fit.extension?.name : part.label })
  }
  return { cover, obstacles }
}

// When slot dimensions are known, test every screw against its actual
// rounded slot. The broad pitch range alone would admit unsupported gaps.
function boreMargin(
  bridge: Bridge,
  option: NonNullable<Bridge['options']>[number],
  delta: Vector3,
  order: number[],
) {
  const { holes, slotSize, shaft, center } = bridge
  if (!Array.isArray(holes) || !holes.length || !Array.isArray(slotSize) || !shaft || !option.slots) return
  if (
    !holes.every(xyz) ||
    !Array.isArray(option.slots) ||
    !option.slots.every(Number.isInteger) ||
    option.slots.length !== 2 ||
    option.slots[0] === option.slots[1] ||
    slotSize.length !== 2 ||
    !slotSize.every(Number.isFinite)
  )
    return -Infinity
  const [width, length] = slotSize
  const radius = (width - shaft) / 2
  const straight = (length - width) / 2
  let min = Infinity
  for (const x of new Set(holes.map((h) => h[0]))) {
    const row = holes.filter((h) => h[0] === x).sort((a, b) => a[2] - b[2])
    for (const [i, module] of order.entries()) {
      const hole = row[option.slots[module]! - 1]
      if (!hole) return -Infinity
      const dz = (i - 0.5) * delta.z - option.offset - (hole[2] - center[2])
      min = Math.min(min, radius - Math.hypot(delta.x / 2, Math.max(0, Math.abs(dz) - straight)))
    }
  }
  return min
}

function solve(
  info: Kit,
  anchors: Anchor[],
  choice: BuildConfig['memoryBridge'],
  obstacles: Obstacle[] = [],
  cpu?: Vector3 | null,
): MemoryBridge {
  const b = info.bridge
  const state: MemoryBridge = { active: false, options: [], height: info.height }
  if (!b || anchors.length !== 2) {
    if (b) state.reason = '目前仅支持双条装架，当前只安装条体。'
    return state
  }
  const a = anchors[0]!,
    c = anchors[1]!
  const rot = memoryRotation(a.rot, info)
  const delta = c.center.clone().sub(a.center).applyQuaternion(rot.clone().invert())
  const order = delta.z * (info.modules[1].edge[2] - info.modules[0].edge[2]) >= 0 ? [0, 1] : [1, 0]
  state.order = order
  state.pitch = mm(Math.abs(delta.z))
  const lateral = (b.slotSize?.[0] - b.shaft) / 2
  if (
    a.rot.angleTo(c.rot) > 1e-4 ||
    Math.abs(delta.y) > 0.05 ||
    Math.abs(delta.x) > (Number.isFinite(lateral) ? 2 * lateral + 1e-6 : 0.05)
  ) {
    state.reason = '两槽方向、插入深度或端部不齐，无法共用跨架。'
    return state
  }
  const midpoint = a.center.clone().lerp(c.center, 0.5)
  const options: NonNullable<Bridge['options']> = b.options ?? [{ pitch: b.pitch, offset: 0 }]
  for (const [index, option] of (Array.isArray(options) ? options.slice(0, 32) : []).entries()) {
    if (
      !Number.isFinite(option?.offset) ||
      (option.slots && !Array.isArray(option.slots)) ||
      !within(option.pitch, Math.abs(delta.z)) ||
      (b.pitch && !within(b.pitch, Math.abs(delta.z)))
    )
      continue
    const margin = boreMargin(b, option, delta, order)
    if (margin !== undefined && !(margin >= -1e-6)) continue
    const center = new Vector3(0, 0, option.offset).applyQuaternion(rot).add(midpoint)
    const box = boxAt({ center, rot }, b.size, b.top, '内存散热架')
    const gaps = obstacles.map((o) => ({ label: o.label || o.id || 'Unknown', gap: signedGap(box, o) }))
    state.options.push({
      index,
      offset: option.offset,
      slots: option.slots,
      margin: margin == null ? undefined : mm(margin),
      box,
      hits: [...new Set(gaps.filter((g) => g.gap < -0.01).map((g) => g.label))],
      gap: gaps.length ? mm(Math.min(...gaps.map((g) => g.gap))) : 0,
      distance: cpu ? mm(center.distanceTo(cpu)) : 0,
    })
  }
  if (choice === 'off') {
    state.reason = '已拆下散热架和固定螺钉。'
    return state
  }
  const best = state.options
    .slice()
    .sort((a, b) => a.hits.length - b.hits.length || b.gap - a.gap || b.distance - a.distance)[0]
  const selected = choice == null ? best : state.options.find((o) => o.index === choice)
  if (!selected) {
    state.reason =
      '槽距 ' +
      state.pitch +
      ' mm，' +
      (best ? '所选孔位与当前插法不符。请改用自动选孔。' : '没有可用的跨架孔位，保留两条内存。')
    return state
  }
  return { ...state, active: true, selected, height: b.top }
}

// Return just the missing geometric references from a lazy-loaded board.
// Stable scalar data avoids a render/evaluation loop across the worker.
export function memoryMeasurements(result: Evaluation, frame: BoardFrame | null) {
  const { board, memory } = result.v
  if (!board || !memory?.bridge || !frame?.valid || result.rows.board?.product?.data) return
  const slots = board.eight || board.six || board.four || board.two || board.one || []
  const measured: MemorySeats = {}
  for (const name of slots) {
    if (board.rules?.frame?.seats?.[name]) continue
    const m = frame.memory(name)
    if (m) measured[name] = { center: m.center.toArray(), rot: m.rot.toArray() }
  }
  if (Object.keys(measured).length) return JSON.stringify(measured)
}

export function assessMemoryKit(
  {
    v,
    rows,
    fit,
    config,
    unplaced,
    add,
  }: Pick<FitContext, 'v' | 'rows' | 'fit' | 'config' | 'unplaced' | 'add'>,
  frame: BoardFrame | undefined,
  zones?: Obstacle[],
  measurements?: MemorySeats,
) {
  const { board, memory: info } = v
  const issue = (level: IssueLevel, label: string, text: string | undefined, keys = ['memory', 'board']) =>
    add(level, keys, label, text ?? label, info?.spec || rows.memory?.url, 'memory')
  if (!kitValid(info)) {
    issue('check', '内存套装基准不完整', '模块、插入边或跨架分件缺失或重复，暂不装入。')
    unplaced.add('memory')
    return
  }
  const slots = fit.dimm
  if (!board || !slots || slots.length !== fit.count || unplaced.has('memory')) return
  const anchors = sockets(board, slots, frame, measurements)
  if (!anchors.every((m) => m != null)) {
    // Some legacy board packages load their components with the GLB. Resolve
    // against those meshes at placement time, with conservative height here.
    const pending = !!info.bridge && fit.count === 2 && config.memoryBridge !== 'off'
    fit.memoryBridge = {
      active: false,
      pending,
      height: pending && info.bridge ? info.bridge.top : info.height,
      options: [],
      reason: pending ? '需载入主板模型核对槽距，先按装架高度估算。' : '仅安装条体。',
    }
    if (pending) issue('check', '内存跨架待配准', fit.memoryBridge.reason)
    return
  }
  const base = board.mount?.cpu
  const cpu = base
    ? new Vector3(...base.min).lerp(new Vector3(...base.max), 0.5)
    : frame?.socketCenter?.clone().add(new Vector3(board.w / 2, -board.h / 2, 0))
  const sill =
    Math.min(...anchors.map((a) => a.center.z)) +
    (info.bridge ? info.bridge.top - info.bridge.size[1] : info.height)
  const { cover, obstacles } = boardObstacles(rows.board?.product, frame, board, fit, slots, sill)
  const state = (fit.memoryBridge = solve(
    info,
    anchors,
    config.memoryBridge,
    [...(zones || []), ...obstacles],
    cpu,
  ))
  state.estimated = anchors.some((m) => m.estimated)
  state.boxes = moduleBoxes(anchors, info, slots)
  if (state.active && state.selected) state.boxes.push(state.selected.box)
  const mask = board.rules?.frame?.coolerHoles?.maskOffset
  if (mask != null && Number.isFinite(mask))
    fit.dimmHeight = mm(Math.max(...state.boxes.map((b) => b.max[2])) - mask)
  // Treat the heatspreader width as an envelope, never as a verified mesh hit.
  for (const [i, m] of anchors.entries())
    for (const [j, n] of anchors.entries()) {
      if (i >= j || m.rot.angleTo(n.rot) > 1e-4 || !info.thickness) continue
      const delta = n.center.clone().sub(m.center).applyQuaternion(m.rot.clone().invert())
      if (Math.abs(delta.z) + 0.001 < info.thickness && Math.abs(delta.x) < (info.length || 133.35))
        issue(
          'warn',
          '内存马甲外廓重叠约 ' + mm(info.thickness - Math.abs(delta.z)) + ' mm',
          slots[i] +
            ' 与 ' +
            slots[j] +
            ' 之间约 ' +
            mm(Math.abs(delta.z)) +
            ' mm，单条厚 ' +
            info.thickness +
            ' mm。请核对实物或更换插槽。',
        )
    }
  if (!info.bridge) return
  if (!state.active || !state.selected) {
    issue(
      fit.count === 2 && config.memoryBridge !== 'off' ? 'warn' : 'note',
      '内存散热架未装入',
      state.reason,
    )
    return
  }
  const o = state.selected
  if (cover) {
    state.removed = cover.members
    issue('note', '取下主板原装内存风扇', '安装跨架时一并取下 ' + cover.label + '。拆架后恢复主板原装风扇。')
  }
  issue(
    'note',
    '内存散热架 · ' + state.height + ' mm',
    (state.estimated ? '按插槽模型估算，' : '') +
      '槽距 ' +
      state.pitch +
      ' mm，' +
      (o.slots ? '使用 ' + o.slots.join(' / ') + ' 号孔，' : '') +
      (o.offset ? '沿局部 Z 偏移 ' + o.offset + ' mm。' : '居中安装。') +
      '拆架后单条高 ' +
      info.height +
      ' mm。孔位按模型核对，供电和公差需另查。',
  )
  if (o.hits.length)
    issue(
      'warn',
      '复核内存散热架净空',
      '跨架外廓与' +
        o.hits.join('、') +
        '重叠。' +
        (o.hits.includes(fit.extension?.name ?? '')
          ? '可在主板选项中取下竖卡后复核。'
          : state.options.length > 1
            ? '可换孔或拆下跨架。'
            : '可拆下跨架。') +
        '实体间距需另查。',
      ['memory', ...(zones?.some((q) => o.hits.includes(q.label ?? '')) ? ['cooler'] : ['board'])],
    )
}

export function checkMemoryCase({
  v,
  fit,
  rows,
  unplaced,
  add,
}: Pick<FitContext, 'v' | 'fit' | 'rows' | 'unplaced' | 'add'>) {
  const c = fit.case
  const box = fit.memoryBridge?.selected?.box
  if (!box || !c || unplaced.has('memory') || unplaced.has('chassis')) return
  const at = { min: map3(box.min, (n, i) => n + c.origin[i]), max: map3(box.max, (n, i) => n + c.origin[i]) }
  const side = v.chassis?.sideInnerZ?.positive
  const hits: string[] = []
  if (side != null && Number.isFinite(side) && at.max[2] > side + 0.01) hits.push('侧板')
  if (!unplaced.has('psu') && c.psu?.box && signedGap(at, c.psu.box) < -0.01) hits.push('电源')
  if (!unplaced.has('fan'))
    for (const fan of c.fans) if (fan.box && signedGap(at, fan.box) < -0.01) hits.push(fan.label)
  for (const [key, mount] of [
    ['cooler', c.loop],
    ['gpu', c.gpuLoop],
  ] as const)
    if (!unplaced.has(key))
      for (const q of mount?.solids || []) if (signedGap(at, q) < -0.01) hits.push(q.label)
  if (hits.length)
    add(
      'warn',
      ['memory', 'chassis'],
      '复核内存散热架与机箱净空',
      '跨架外廓与' + [...new Set(hits)].join('、') + '重叠。可改用其他孔位或拆下跨架。',
      rows.chassis?.url,
      'memory',
    )
}

// Datum and center are distinct. The former is an edge in the source GLB,
// the latter a seat in the destination assembly. Never move the entire SKU
// once per DIMM or adapt the frame width by scaling its fan blades.
export function mountMemoryKit({
  info,
  anchors,
  asset,
  fit,
  config,
  pos,
  standby,
  frame,
}: {
  info: MemoryInfo
  anchors: Anchor[]
  asset: AssemblyAsset
  fit: FitState
  config: BuildConfig
  pos: (a: Vector3) => Vector3
  standby: string[]
  frame: BoardFrame
}) {
  if (!kitValid(info)) return
  const state = solve(
    info,
    anchors,
    fit.memoryBridge?.selected?.index ?? config.memoryBridge,
    [],
    frame.socketCenter,
  )
  if (fit.memoryBridge?.pending || (fit.memoryBridge?.active && !state.active))
    standby.push(
      state.active
        ? '内存散热架按模型槽距 ' + state.pitch + ' mm 安装'
        : (state.reason ?? 'Memory mount unavailable'),
    )
  const bridge = info.bridge
  const hidden = new Set(info.fitHidden || [])
  const places: (Anchor & Pose & { memoryIds: string[] })[] = anchors.map((seat, i) => {
    const module = state.order?.[i] ?? i % info.modules.length
    const { edge, ids } = info.modules[module]!
    const screws =
      state.active && bridge
        ? (bridge.fasteners || []).filter((f) => f.module === module).flatMap((f) => f.ids)
        : []
    return {
      center: pos(seat.center),
      rot: memoryRotation(seat.rot, info),
      datum: new Vector3(...edge),
      shift: new Vector3(0, 0, 87 + 30 * i),
      slot: fit.dimm?.[i],
      module,
      memoryIds: [...ids, ...screws].filter((id) => !hidden.has(id)),
    }
  })
  if (state.active && bridge && state.selected && places[0] && places[1]) {
    const rot = places[0].rot
    const center = new Vector3(0, 0, state.selected.offset)
      .applyQuaternion(rot)
      .add(places[0].center.clone().lerp(places[1].center, 0.5))
    places.push({
      center,
      rot,
      datum: new Vector3(...bridge.center),
      shift: new Vector3(0, 0, 180),
      memoryIds: bridge.ids.filter((id) => !hidden.has(id)),
      memoryBridge: true,
      box: boxAt({ center, rot }, bridge.size, bridge.top, '内存散热架'),
    })
  }
  if (
    places.some(
      (p) =>
        !p.memoryIds.length || (asset.parts && p.memoryIds.some((id) => !asset.parts?.has(id.toLowerCase()))),
    )
  ) {
    standby.push('内存装配分件缺失，暂不装入')
    return
  }
  return places
}
