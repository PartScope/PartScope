import type {
  Wire,
  Capsule,
  RouteSpec,
  RouteCandidate,
  CaseFit,
  ReferenceRoutes,
  RouteEvidence,
  RoutePattern,
  RouteGuide,
  WayPoint,
  Triple,
} from './types.ts'
import { Matrix4, Vector3 as V } from 'three'

const triple = (a: number[]): a is Triple =>
  Array.isArray(a) && a.length === 3 && a.every((x) => Number.isFinite(x) && Math.abs(x) < 10000)
const array = <T>(a: T[] | undefined, max: number): T[] => (Array.isArray(a) && a.length <= max ? a : [])
const safeUrl = (s: unknown) => {
  if (typeof s !== 'string' || s.length > 768) return false
  try {
    const u = new URL(s)
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password
  } catch {
    return false
  }
}
const txt = (s: unknown) => typeof s === 'string' && s.length > 0 && s.length <= 256
const supported = new Set([
  'ac',
  'eps',
  'gpu',
  'atx',
  'pwm',
  'hose',
  'gpu-hose',
  'usb19',
  'type-e',
  'usb2',
  'audio',
  'panel',
  'sata',
  'sata-data',
  'argb',
  'pcie',
])
const sourceRange = (s: RouteEvidence) =>
  'kind' in s && s.kind === 'manual'
    ? s.scope === 'exact' &&
      Number.isInteger(s.page) &&
      s.page > 0 &&
      s.page <= 10000 &&
      !('start' in s) &&
      !('end' in s)
    : !('kind' in s) &&
      !('page' in s) &&
      Number.isFinite(s.start) &&
      s.start >= 0 &&
      Number.isFinite(s.end) &&
      s.end > s.start &&
      s.end <= 86400

// Feed-throughs belong to a fitted device, not to everything sharing the
// same plug standard. Match the actual line after fan grouping and changes
// of bay. In particular, a hub's SATA feed is not an occupied drive bay.
function matchesLine(w: RoutePattern['when'], line: Wire) {
  if (!w) return true
  if (
    w.fanSlots &&
    !array(w.fanSlots, 48).some((slot) => slot === line.slot || array(line.slots, 48).includes(slot))
  )
    return false
  if (w.bays && !array(w.bays, 48).includes(line.bay ?? '')) return false
  if (w.pins !== undefined && (line.cores !== w.pins || (line.hubPins && line.hubPins !== w.pins)))
    return false
  if (w.tach !== undefined && line.hubTach !== w.tach) return false
  switch (w.circuit) {
    case undefined:
      return true
    case 'case-fan':
      return line.usage === 'chassis' && !line.control
    case 'hub-fan':
      return line.usage === 'chassis' && !!line.hub && !line.control
    case 'radiator-fan':
      return line.owner === 'cooler' && line.slot?.startsWith('cooler/rad-')
    case 'hub-control':
      return line.control === true && !!line.hub
    case 'hub-input':
      return line.owner === 'chassis' && !!line.hubInput && !line.bay
    case 'front-io':
      return line.owner === 'chassis' && line.usage === 'chassis' && !line.hubInput
    case 'drive':
      return !!line.bay
    default:
      return false
  }
}

// One priority hint references one or more *areas*, never a set of control
// points. Keep orientation so that a rotating owner doesn't enlarge a slot.
type RouteMounts = {
  rear?: { id: string }
  powerMount?: { id: string }
  loop?: Pick<NonNullable<CaseFit['loop']>, 'id' | 'flip'>
  gpuLoop?: Pick<NonNullable<CaseFit['gpuLoop']>, 'id' | 'flip'>
}
export function casePatterns<M extends RouteMounts>(
  routing: ReferenceRoutes | undefined,
  placed: M,
  moves: Map<string, Matrix4>,
  hidden: Set<string>,
): RoutePattern[] {
  if (routing?.version !== 1) return []
  const sources = new Map<string, RouteEvidence>(),
    zones = new Map<string, WayPoint>(),
    patterns: RoutePattern[] = []
  for (const s of array(routing.sources, 128)) {
    if (
      !txt(s?.id) ||
      !txt(s.note) ||
      !txt(s.author) ||
      !txt(s.build) ||
      !txt(s.layout) ||
      !safeUrl(s.url) ||
      !['exact', 'series'].includes(s.scope) ||
      !['direct', 'partial'].includes(s.visible) ||
      !sourceRange(s)
    )
      continue
    sources.set(s.id, s)
  }
  for (const z of array(routing.zones, 96)) {
    if (
      !txt(z?.id) ||
      !txt(z.label) ||
      !txt(z.owner) ||
      !triple(z.at) ||
      !triple(z.size) ||
      !z.size.every((v) => v > 0)
    )
      continue
    const transform = moves.get(z.owner)?.clone() || new Matrix4()
    if (!transform.elements.every(Number.isFinite) || Math.abs(transform.determinant() - 1) > 1e-5) continue
    const frame = transform.multiply(new Matrix4().makeTranslation(...z.at))
    zones.set(z.id, {
      id: z.id,
      label: z.label,
      hidden: hidden.has(z.owner),
      half: [z.size[0] / 2, z.size[1] / 2, z.size[2] / 2],
      frame: frame.toArray(),
      inverse: frame.invert().toArray(),
    })
  }
  for (const p of array(routing.patterns, 48)) {
    if (!txt(p?.id) || !txt(p.label) || !supported.has(p.family)) continue
    const via = array(p.via, 6).map((id) => zones.get(id))
    const evidence = array(p.evidence, 8).map((id) => sources.get(id))
    if (
      !via.length ||
      !via.every((z) => z != null) ||
      !evidence.length ||
      !evidence.every((s) => s != null) ||
      evidence.some((s) => ![p.family, 'harness'].includes(s.family))
    )
      continue
    const w = p.when || {}
    const exists = (key: 'psuMount' | 'rail' | 'rearMount', value?: string) =>
      !(key in w) || array(w[key], 48).includes(value ?? '')
    const unavailable =
      via.some((s) => s.hidden) ||
      array(w.present, 48).some((id) => hidden.has(id)) ||
      array(w.absent, 48).some((id) => !hidden.has(id))
    const loop = p.family === 'gpu-hose' ? placed.gpuLoop : placed.loop
    const direct = evidence.filter((s) => s.scope === 'exact' && s.family === p.family)
    const inactive = !direct.length
      ? '没有同版同线种的手册或实装依据'
      : !exists('psuMount', placed.powerMount?.id)
        ? '电源挂位不同'
        : !exists('rail', loop?.id)
          ? '冷排位不同'
          : 'flipRail' in w && loop?.flip !== w.flipRail
            ? '水室方向不同'
            : !exists('rearMount', placed.rear?.id ?? 'default')
              ? '后架方向不同'
              : unavailable
                ? '所需支架或过线件已变动'
                : ''
    const exact = new Set(direct.filter((s) => !('kind' in s) && s.visible === 'direct').map((s) => s.build))
      .size
    const grade =
      exact > 1
        ? '同版多例'
        : exact === 1
          ? '同版可见段'
          : direct.some((s) => 'kind' in s && s.kind === 'manual')
            ? '同版手册'
            : direct.length
              ? '同版局部'
              : evidence.some((s) => s.family === p.family)
                ? '同系参考'
                : '线种推定'
    patterns.push({
      id: p.id,
      family: p.family,
      when: p.when,
      label: p.label,
      grade,
      inactive,
      via,
      steps: array(p.steps, 6).filter(txt),
      evidence,
    })
  }
  return patterns
}

export function guidesFor(patterns: RoutePattern[] | undefined, line: Wire): RouteGuide[] {
  if (!line.family || !patterns?.length) return []
  const order: RouteGuide[] = []
  for (const item of patterns) {
    if (item.family !== line.family || !matchesLine(item.when, line)) continue
    const zones = item.via.map((v) => ({
      ...v,
      toWorld: new Matrix4().fromArray(v.frame),
      toLocal: new Matrix4().fromArray(v.inverse),
    }))
    const active =
      !item.inactive && zones.some((z) => z.half.some((w) => w <= line.radius)) ? '区域宽度小于线束外径' : ''
    order.push({ ...item, inactive: item.inactive || active, via: zones })
  }
  return order.sort((a, b) => Number(!!a.inactive) - Number(!!b.inactive))
}

// Check the final *rounded* path. Test segment/box intervals in the owner's
// frame. Shrink every region by the swept radius including arc chord error.
// Progress along the curve is monotone, even for turns and overlapping boxes.
export function passesThrough(segments: Capsule[], areas: RouteGuide['via']) {
  let index = 0,
    t = 0
  const a = new V(),
    d = new V()
  for (const area of areas) {
    let found = false
    for (; index < segments.length; index++, t = 0) {
      const segment = segments[index]!
      a.copy(segment.a).applyMatrix4(area.toLocal)
      d.copy(segment.b).applyMatrix4(area.toLocal).sub(a)
      let lo = t,
        hi = 1
      for (let k = 0; k < 3 && lo <= hi; k++) {
        const w = area.half[k]! - segment.r,
          x = a.getComponent(k),
          dx = d.getComponent(k)
        if (w <= 0) {
          hi = -1
          break
        }
        if (Math.abs(dx) < 1e-8) {
          if (Math.abs(x) > w) hi = -1
          continue
        }
        const u = (-w - x) / dx,
          v = (w - x) / dx
        lo = Math.max(lo, Math.min(u, v))
        hi = Math.min(hi, Math.max(u, v))
      }
      if (hi >= lo) {
        t = lo + 1e-5
        found = true
        break
      }
    }
    if (!found) return false
  }
  return true
}

export function advice(spec: RouteSpec, choice?: RouteCandidate, reason?: string) {
  const guide = choice?.guide || spec.guides?.[0]
  if (!guide) return
  return {
    id: guide.id,
    label: guide.label,
    grade: guide.grade,
    used: !!choice?.guide,
    via: guide.via.map((z) => z.label).filter((label) => label != null),
    steps: guide.steps,
    evidence: guide.evidence,
    ...(!choice?.guide && {
      reason: guide.inactive || (!choice ? reason : spec.guideReason || '建议区域内未找到可行路径'),
    }),
  }
}
