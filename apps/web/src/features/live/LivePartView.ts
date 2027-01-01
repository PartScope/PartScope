import type { Part, PartModel } from './types.ts'
import type { StagePlan } from '@partscope/renderer/studio/types'
import type { Triple } from '@partscope/fit/types'
import { drawingMotion } from '@partscope/renderer/studio/motion-space'
// A studio frame can change motion, camera, lighting and ownership while
// reusing the GLB. Keep that revision separate from the asset/cache key.
interface Snapshot {
  hash?: string
  components: { id: string }[]
}
type ViewTarget = {
  arrange: (p: StagePlan) => void
  act?: (action: 'select' | 'view', value: string) => void
}
interface ViewOptions {
  tight?: boolean
  instant?: boolean
}
type DetailPlan = StagePlan & { frame: string | string[]; direction: Triple }
type Revision = { hash?: string; edition?: string; skill?: object }
export function liveEdition<T extends Revision>(model: T, sequence: number): T & { edition?: string } {
  if (!model?.skill || !Number.isInteger(sequence) || sequence <= 0) return model
  return { ...model, edition: (model.edition || model.hash) + '@frame-' + sequence }
}
// Live views are non-persistent camera / assembly plans. Only release
// vectors supplied by the particular frame are allowed to move a part.
export const hasDonor = (p: Part | null | undefined) =>
  p?.source?.kind === 'donor' || p?.source?.kind === 'donor-overlay' || (p?.id || '').startsWith('DNR_')
export const exteriorPart = (p: Part) => p?.role?.startsWith('exterior-') === true
// Keep the edge, keyed substrate and the entire authorized sample when
// uncovering a DIMM. Some separately built optical parts are trim or lights.
export function bareParts(model: PartModel) {
  if (model.skill?.hide?.length) return new Set(model.skill.hide)
  return new Set(
    model.components
      .filter(
        (p) =>
          !hasDonor(p) &&
          ((exteriorPart(p) && (p.kind !== 'trim' || travels(p))) ||
            ['guard', 'spreader', 'label'].includes(p.kind ?? '')),
      )
      .map((p) => p.id),
  )
}
export function backAssembly(model: PartModel) {
  return coverAssembly(model, 'back')
}
export function coverAssembly(model: PartModel, side: string | undefined) {
  if (!model?.components.some(exteriorPart) || !side || !['front', 'back'].includes(side)) return
  const shells = model.components.filter((p) => !hasDonor(p) && p.kind === 'spreader' && p.side === side)
  if (shells?.length !== 1) return
  const root = shells[0]
  if (!root) return
  const attached = model.components.filter(
    (p) =>
      p !== root &&
      !hasDonor(p) &&
      p.side === root.side &&
      (p.parent === root.id ||
        (exteriorPart(p) &&
          !p.parent &&
          ((p.kind === 'trim' && travels(p) && p.explode.every((v, i) => v === root.explode?.[i])) ||
            (p.kind === 'label' &&
              vector(p.center) &&
              vector(root.center) &&
              vector(root.size) &&
              (p.center[2] - root.center[2]) * (side === 'back' ? -1 : 1) > 0 &&
              within(p.center, root.center, root.size))))),
  )
  return { root, ids: [root.id, ...attached.map((p) => p.id)] }
}
export const overlayPart = (p: Part) => p?.source?.kind === 'donor-overlay'
export const shield = (p: Part) =>
  p?.id === 'IO_SHIELD' || p?.role === 'io-shield' || /^(?:io[-_]?panel|rear[-_]io[-_]shield)$/i.test(p?.id)
const within = (a: Triple, b: Triple, box: Triple) =>
  Math.abs(a[0] - b[0]) <= box[0] / 2 && Math.abs(a[1] - b[1]) <= box[1] / 2
const vector = (a: number[] | undefined): a is Triple =>
  Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
export const travels = (p: Part | undefined): p is Part & { explode: Triple } =>
  !!p && vector(p.explode) && p.explode.some((x) => Math.abs(x) > 0.001)
const keys = new Set([
  'detail',
  'solo',
  'pull',
  'remove',
  'inside',
  'front',
  'back',
  'explode',
  'covered',
  'lift',
  'uncover',
  'reverseCard',
  'outside',
])
const normalize = (v: string) =>
  v
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[-_/.·\s]+/g, '')
export function partLink(
  id: string,
  part: string,
  view = 'detail',
  seq?: number | null,
  frame?: string,
  saved = false,
) {
  const params = new URLSearchParams({ view: keys.has(view) ? view : 'detail' })
  if (saved) {
    params.set('source', 'saved')
    if (frame && /^[a-f0-9]{64}$/.test(frame)) params.set('frame', frame)
  } else if (seq != null && Number.isSafeInteger(seq) && seq > 0) {
    params.set('step', String(seq))
    if (frame && /^[a-f0-9]{64}$/.test(frame)) params.set('frame', frame)
  }
  return '#live/' + encodeURIComponent(id) + '/part/' + encodeURIComponent(part) + '?' + params.toString()
}
export function readPartLink(hash: string) {
  const [fragment = '', query] = String(hash).split('?')
  const [area = '', name, entry, raw, extra] = fragment.split('/')
  if (!['#live', '#progress'].includes(area) || !name || entry !== 'part' || !raw || extra) return null
  try {
    const args = new URLSearchParams(query),
      id = decodeURIComponent(name),
      part = decodeURIComponent(raw)
    const view = args.get('view') || 'detail',
      step = args.get('step'),
      frame = args.get('frame')
    if (
      !/^[A-Za-z0-9_.-]{1,120}$/.test(id) ||
      part.length > 120 ||
      // oxlint-disable-next-line no-control-regex -- Reject control characters in asset path components.
      /[/\\\u0000-\u001f]/.test(part) ||
      !keys.has(view) ||
      (step !== null && !/^[1-9]\d{0,7}$/.test(step)) ||
      (frame !== null && !/^[a-f0-9]{64}$/.test(frame))
    )
      return null
    const saved = args.get('source') === 'saved'
    if (saved && step) return null
    return { id, part, view, seq: step ? Number(step) : null, frame, ...(saved ? { saved: true } : {}) }
  } catch {
    return null
  }
}
// An assembly worker can publish e.g. an I/O-only frame and then a
// chipset-only one. Resolve to an actual snapshot, never blend the two.
export function resolvePart<T extends { seq: number; hash: string }>(
  s: {
    id: string
    model?: Snapshot | null
    saved?: Snapshot | null
    steps?: T[]
    partFrames?: Record<string, number>
  },
  r: { id: string; part: string; seq?: number | null; frame?: string | null; saved?: boolean } | null,
) {
  if (!s || !r || (r.id !== s.id && r.id !== 'current')) return
  const contains = (m: Snapshot | null | undefined) => m?.components?.some((p) => p.id === r.part)
  if (r.saved)
    return contains(s.saved) && (!r.frame || s.saved?.hash === r.frame) ? { saved: true } : { stale: true }
  if (r.seq) {
    const step = s.steps?.find((t) => t.seq === r.seq)
    return step && (!r.frame || r.frame === step.hash) ? { step } : { stale: true }
  }
  if (contains(s.model)) return
  if (r.frame) return { stale: true }
  const step = s.steps?.find((t) => t.seq === s.partFrames?.[r.part])
  if (step) return { step }
  if (contains(s.saved)) return { saved: true }
}
export function candidates(model: PartModel, query: string, group = 'all') {
  const q = normalize(query || '')
  const rank = (p: Part) => (normalize(p.id) === q ? 0 : shield(p) ? 1 : p.hotspot ? 2 : 3)
  return (model?.components || [])
    .filter((p) => {
      if (
        (group === 'relative' && !hasDonor(p)) ||
        (group === 'target' && hasDonor(p)) ||
        (group === 'movable' && !travels(p))
      )
        return false
      return (
        !q ||
        normalize(
          [p.id, p.label, p.marking, p.role, p.source?.stockKey]
            .filter((v) => typeof v === 'string')
            .join(' '),
        ).includes(q)
      )
    })
    .sort((a, b) => rank(a) - rank(b))
}
export function origins(stream: { name?: string; label?: string }, model: PartModel | null | undefined) {
  const all = model?.components || [],
    sample = all.filter(hasDonor)
  if (!sample.length) return null
  const overlay = sample.filter(overlayPart).length
  const layout = sample.filter((p) => !overlayPart(p) && p.kind !== 'base')
  const example = sample.find((p) => p.source?.origin) || sample[0]
  const raw = example?.source?.origin
  const origin = typeof raw === 'object' ? raw : undefined
  const valid = (v: unknown) => (typeof v === 'string' && v.trim() ? v.slice(0, 120) : '')
  // A family name alone cannot establish the finish of either unit.
  const gold = /金色|金款|\bgold\b/i.test(stream?.name || '')
  const silver =
    /银色样板|银色参照|\bsilver\b/i.test(stream?.label || '') ||
    sample.some((p) => /银色样板|银色参照|\bsilver\b/i.test(p.source?.detail || ''))
  return {
    total: sample.length,
    layout: layout.length,
    overlay,
    remaining: all.length - sample.length,
    target: valid(origin?.target) || valid(origin?.targetLabel) || (gold ? '金色实物外观' : '目标实物外观'),
    donor:
      valid(origin?.label) ||
      valid(origin?.sourceLabel) ||
      valid(raw) ||
      (silver ? '银色样板内构' : '样板内部布局'),
    stock: new Set(layout.map((p) => p.source?.stockKey).filter(Boolean)).size,
  }
}
function facade(model: PartModel, p: Part) {
  const s = model.components.find(shield)
  if (!s || !vector(s.center) || !vector(s.size)) return
  // The normal follows the measured thin axis and the nearest board edge.
  // The card can sit on either side. No SKU-specific model coordinates.
  const xAxis = s.size[0] < s.size[1],
    axis = xAxis ? 0 : 1,
    cross = xAxis ? 1 : 0
  if (!model.dimensions) return
  const { center, size } = s
  const range = xAxis ? model.dimensions.width : model.dimensions.height
  const side = center[axis] < range / 2 ? -1 : 1
  const covers = (member: Part) =>
    member &&
    member.side !== 'back' &&
    vector(member.center) &&
    vector(member.size) &&
    ['socket', 'other'].includes(member.kind ?? '') &&
    member.size[cross] < size[cross] * 0.65 &&
    member.id !== s.id &&
    Math.abs(member.center[cross] - center[cross]) < size[cross] * 0.52 &&
    Math.abs(member.center[axis] - center[axis]) < member.size[axis] * 0.5 + size[axis] + 2
  if (!shield(p) && !covers(p)) return
  const ports = model.components.filter(covers).map((q) => q.id)
  const outward: Triple = xAxis ? [side, 0, 0] : [0, -side, 0]
  return { outward, ports, axis }
}
// Only link a separately registered, co-located package and heat spreader
// in this frame. A board can have several chipsets or no package mesh yet.
const aligned = (a: Triple, b: Triple, c: Triple, d: Triple) =>
  ([0, 1] as const).every((k) => Math.abs(c[k] - a[k]) < Math.min(b[k], d[k]) * 0.35)
const covered = (a: Triple, b: Triple, c: Triple, d: Triple) =>
  ([0, 1] as const).every((k) => Math.abs(c[k] - a[k]) + b[k] * 0.5 <= d[k] * 0.5)
export function coverFor(model: PartModel, p: Part | undefined) {
  if (!p || !['ic', 'chip', 'chipset'].includes(p.kind ?? '') || !vector(p.center) || !vector(p.size)) return
  // A registered TIM under a heatsink links both entities even with opaque ids.
  // A cooler that merely overlaps a nearby IC in projection isn't sufficient.
  const { center, size } = p
  const contact = model?.components?.filter(
    (q) =>
      q.parent &&
      q.side === p.side &&
      vector(q.center) &&
      vector(q.size) &&
      /^(tim[-_]|thermal[-_])|导热接触层|导热垫/i.test(q.id + ' ' + q.label) &&
      aligned(center, size, q.center, q.size) &&
      Math.abs((q.center[2] - center[2]) * (p.side === 'back' ? -1 : 1) - (q.size[2] + size[2]) * 0.5) < 0.35,
  )
  return model?.components?.find(
    (q) =>
      q.kind === 'spreader' &&
      ((p.id.endsWith('_PCH') && q.id === p.id.slice(0, -4) && q.parent === p.parent) ||
        contact.some((c) => c.parent === q.id)) &&
      q.side === p.side &&
      vector(q.center) &&
      vector(q.size) &&
      (q.center[2] - center[2]) * (p.side === 'back' ? -1 : 1) > 0 &&
      covered(center, size, q.center, q.size),
  )
}
export function packagedChip(model: PartModel, cover: Part | undefined) {
  if (!cover || cover.kind !== 'spreader') return
  return model.components.find((p) => coverFor(model, p) === cover)
}
// A studio layout sets each owner's world position and visibility independently,
// even for nested GLB nodes. Carry only explicitly registered descendants.
function assemblyIds(all: Part[], root: Part, include?: (part: Part) => boolean) {
  const children = new Map<string, string[]>()
  for (const p of all) {
    if (!p.parent || (include && !include(p))) continue
    if (!children.has(p.parent)) children.set(p.parent, [])
    children.get(p.parent)?.push(p.id)
  }
  const ids = new Set([root.id])
  // Set iteration visits newly appended descendants and terminates on cycles.
  for (const id of ids) for (const child of children.get(id) || []) ids.add(child)
  return ids
}
// A cartridge and its attached hardware move as a rigid assembly when
// unplugging. Keep the fixed socket in place, even when it was picked.
export function plugInCard(model: PartModel) {
  const all = model?.components || []
  const root = all.find((p) => p.id === 'DIMM2_CARD' && p.parent === 'DIMM2')
  const socket = root && all.find((p) => p.id === root.parent)
  if (
    !root ||
    !socket ||
    !vector(root.center) ||
    !vector(socket.center) ||
    !vector(root.size) ||
    Math.abs(root.center[0] - socket.center[0]) > 0.5 ||
    root.size[0] >= root.size[2]
  )
    return
  const ids = assemblyIds(all, root, (p) => p !== socket && p.id !== 'PCB')
  const members = all.filter((p) => ids.has(p.id))
  return { root, socket, members, ids }
}
function releaseVector(p: Part) {
  if (!travels(p)) throw Error('本帧没有登记该件的分离向量')
  return p.explode
}
export function partPlan(
  model: PartModel,
  p: Part,
  view = 'detail',
  { tight = false, instant = false } = {},
): StagePlan {
  if (!p || !model?.components?.includes(p) || !keys.has(view)) throw Error('本帧未找到指定部件')
  const id = p.id,
    solo = view === 'solo',
    pull = view === 'pull',
    remove = view === 'remove'
  const planForSocket = model.skill?.boardPoses?.sockets?.[id]?.[view === 'explode' ? 'lift' : view]
  if (planForSocket)
    return {
      ...planForSocket,
      lit: new Set<string>(),
      hidden: new Set(planForSocket.hidden || []),
      instant,
      resetMuted: true,
    }
  const plug = plugInCard(model)
  if (plug && (p === plug.root || p === plug.socket)) {
    const { root, socket, ids, members } = plug
    const shown = [...ids],
      up: Triple = tight ? [0, 1, 0] : [0, 0, 1]
    const plan: DetailPlan & { hidden: Set<string> } = {
      view: 'detail',
      target: id,
      resetMuted: true,
      instant,
      duration: 440,
      up,
      frame: [socket.id, ...shown],
      direction: tight ? [1, -0.36, 0.82] : [1, -0.32, 0.58],
      fit: tight ? 1.24 : 1.13,
      fitY: tight ? 1.43 : 1.24,
      hidden: new Set(),
    }
    if (view === 'detail') {
      // On the inboard side the edge cover does not occlude the seating
      // interface. Show the cartridge above the four adjacent DIMM slots.
      plan.direction = tight ? [-1, -0.28, 0.78] : [-1, -0.49, 0.62]
      plan.yaw = -125
      plan.fitY = tight ? 1.46 : 1.19
      plan.fitX = tight ? 1.15 : 1.22
    } else if (pull) {
      if (!travels(root) || root.explode[2] <= 0 || root.explode[0] || root.explode[1])
        throw Error('本帧未登记竖直拔出方向')
      plan.offset = Object.fromEntries(shown.map((k) => [k, drawingMotion(model, root.explode)]))
      plan.direction = tight ? [1, -0.26, 0.54] : [1, -0.3, 0.34]
    } else if (solo) {
      plan.frame = p === socket ? [socket.id] : shown
      plan.hidden = new Set(model.components.filter((q) => !plan.frame.includes(q.id)).map((q) => q.id))
      plan.direction = p === socket ? [1, -0.3, 1.35] : [1, -0.23, 0.29]
    } else if (remove) {
      plan.frame = socket.id
      plan.hidden = ids
      plan.direction = tight ? [0.36, -0.21, 1] : [0.78, -0.12, 1.7]
    } else if (view === 'uncover' || view === 'reverseCard') {
      // The two sockets face opposite ways. Lift the same rigid group clear
      // of the edge shroud before changing camera side. Never mirror a PCB.
      const inside = view === 'reverseCard'
      plan.hidden = new Set(
        members.filter((q) => q.kind === 'spreader' || q.id === 'DIMM2_HINGE').map((q) => q.id),
      )
      plan.frame = shown.filter((id) => !plan.hidden.has(id))
      if (travels(root) && root.explode[2] > 0 && !root.explode[0] && !root.explode[1])
        plan.offset = Object.fromEntries(shown.map((k) => [k, drawingMotion(model, root.explode)]))
      else for (const q of model.components) if (!ids.has(q.id)) plan.hidden.add(q.id)
      plan.direction = [inside ? -1 : 1, inside ? 0.1 : -0.1, 0.16]
      if (inside) plan.yaw = -125
      plan.fitY = tight ? 1.45 : 1.15
    }
    return plan
  }
  if (view === 'uncover' || view === 'reverseCard' || view === 'outside')
    throw Error('本帧未包含已装配的扩展卡')
  const pullVector = pull ? releaseVector(p) : undefined
  const front = facade(model, p),
    io = shield(p) && front
  const back = p.side === 'back' ? -1 : 1
  const direction: Triple = front ? [...front.outward] : [0.14, -0.26, back]
  const up: Triple = front ? [0, 0, 1] : [0, 1, 0]
  if (front) {
    if (pull) {
      direction[2] = 0.98
      direction[1 - front.axis] = -0.17
    } else if (solo) {
      direction[2] = 0.11
      direction[1 - front.axis] = -0.12
    } else if (remove) direction[2] = 0.23
    else direction[2] = 0.018
  }
  const plan: DetailPlan = {
    view: 'detail',
    frame: id,
    target: id,
    resetMuted: true,
    direction,
    up,
    instant,
    duration: 430,
    fit: tight ? 1.14 : io ? 1.21 : 1.49,
    fitY: io ? (pull ? 1.17 : 1.38) : undefined,
    yaw: back < 0 ? 170 : 0,
  }
  // A bare component must remain reachable when detached. Only a cover
  // itself or a rear-panel operation should reassemble the outside shell.
  const layers = model.skill?.hide
  const uncovered = layers?.length && !layers.includes(id) && !front ? new Set(layers) : new Set<string>()
  if (front || p.kind === 'guard' || p.kind === 'spreader' || p.kind === 'label') plan.hidden = new Set()
  const plate = coverAssembly(model, p.side)
  if (plate?.root === p && (pull || remove || solo)) {
    // A fitted label stays on the plate. Selecting the label itself still
    // permits an independent close-up and its own longer release vector.
    const base = model.components.find((q) => hasDonor(q) && q.kind === 'base' && q.id === 'DNR_PCB')
    if (solo) {
      plan.frame = plate.ids.filter((k) => model.components.find((m) => m.id === k)?.kind !== 'label')
      plan.hidden = new Set(model.components.filter((q) => !plan.frame.includes(q.id)).map((q) => q.id))
    } else if (pullVector) {
      plan.offset = Object.fromEntries(plate.ids.map((k) => [k, drawingMotion(model, pullVector)]))
      plan.direction = tight ? [0.16, -0.76, 0.82 * back] : [0.22, -0.91, 0.82 * back]
      plan.up = [0, 1, 0]
      plan.frame = base ? [...plate.ids, base.id] : plate.ids
      plan.fit = tight ? 1.07 : 1.26
    } else {
      plan.hidden = new Set(plate.ids)
      plan.frame = base?.id || id
      plan.direction = [0.04, -0.12, back]
      plan.fit = tight ? 1.09 : 1.28
    }
    return plan
  }
  const cover = coverFor(model, p)
  if (view === 'covered' || view === 'lift' || (cover && view === 'detail')) {
    if (!cover) throw Error('本帧缺少与封装对应的散热装甲')
    const retainers = model.components.filter(
      (q) =>
        (q.parent === cover.id && q.id !== p.id) ||
        (q.kind === 'fastener' && q.id === cover.id + '_RETAINERS' && q.parent === p.parent),
    )
    plan.hidden = new Set()
    if (view === 'detail') plan.hidden = new Set([cover.id, ...retainers.map((q) => q.id)])
    if (view === 'covered') {
      plan.frame = cover.id
      plan.fit = tight ? 1.1 : 1.23
      plan.direction = [0.17, -0.42, back]
    }
    if (view === 'lift') {
      if (!travels(cover)) throw Error('本帧未登记散热装甲的分离方向')
      plan.offset = { [cover.id]: drawingMotion(model, cover.explode) }
      for (const q of retainers)
        plan.offset[q.id] = drawingMotion(model, travels(q) ? q.explode : cover.explode)
      plan.frame = [cover.id, id]
      plan.direction = [0.24, -1, 0.35 * back]
      plan.up = [0, 0, back]
      plan.fit = tight ? 1.05 : 1.14
    }
    return plan
  }
  const ids = assemblyIds(model.components, p)
  // Taking a complete assembly out is a single rigid motion. Child release
  // vectors still apply when inspecting the child or exploding the entire model.
  for (const key of ids) uncovered.delete(key)
  if (solo) {
    if (ids.size > 1) plan.frame = [...ids]
    plan.hidden = new Set(model.components.filter((q) => !ids.has(q.id)).map((q) => q.id))
  } else if (pullVector) {
    plan.offset = Object.fromEntries([...ids].map((key) => [key, drawingMotion(model, pullVector)]))
    plan.hidden = uncovered
    // Use a visible context around the original opening, plus the moved
    // shield. The rest of the rear-panel connectors remain assembled.
    if (io && front.ports.length) plan.frame = [id, ...front.ports]
    else if (vector(p.center)) {
      const [x, y, z] = drawingMotion(model, pullVector)
      plan.center = [p.center[0] + x * 0.5, p.center[1] + y * 0.5, p.center[2] + z * 0.5]
      plan.fit = 1.26
      if (vector(p.size)) plan.width = Math.max(...p.size) + Math.hypot(...pullVector)
    }
  } else if (remove) {
    if (model.components.length < 2) throw Error('本帧只有一个实体，无法查看移除后的装配')
    plan.hidden = new Set([...uncovered, ...ids])
    if (io && front.ports.length) plan.frame = front.ports
    else if (vector(p.center)) {
      plan.center = [...p.center]
      plan.fit = 1.31
      if (vector(p.size)) plan.width = Math.max(...p.size) * 1.33
    }
  } else if (view === 'detail' && ids.size > 1) {
    plan.frame = [...ids]
    plan.hidden ??= uncovered
  }
  return plan
}
export function overviewView(
  stage: ViewTarget,
  model: PartModel,
  view: string,
  target = '',
  opts: ViewOptions = {},
) {
  const plan = view === 'explode' && model.skill?.boardPoses?.explode
  if (!plan) return false
  stage.arrange({
    ...plan,
    target,
    hidden: new Set(plan.hidden || []),
    lit: new Set(),
    instant: !!opts.instant,
    resetMuted: true,
  })
  return true
}
export function stageView(
  stage: ViewTarget,
  model: PartModel,
  p: Part,
  view: string,
  opts: ViewOptions = {},
) {
  if (!stage) return
  if (view === 'explode' && model.skill?.boardPoses?.sockets?.[p.id])
    return stage.arrange(partPlan(model, p, view, opts))
  if (['inside', 'front', 'back', 'explode'].includes(view)) {
    if (overviewView(stage, model, view, p.id, opts)) return
    stage.act?.('view', view)
    stage.act?.('select', p.id)
    return
  }
  stage.arrange(partPlan(model, p, view, opts))
}
