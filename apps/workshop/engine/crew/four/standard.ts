import type { CrewReport } from '../types.ts'
import type {
  Project,
  PhysicalIndex,
  PartDescriptor,
  LocatedPart,
  BomPart,
  Component,
} from '../../project-types.ts'
import type { Library } from '../../library.ts'
import { physicalIndex, ioOrientation } from './fitment.ts'
import { expectation } from './requirements.ts'

const skin = (p: PartDescriptor) =>
  (['spreader', 'guard', 'label'].includes(p.kind) &&
    !/挡板|后置接口|socket frame|cpu.*压框|插座.*压框/i.test(p.label || p.name || '')) ||
  (['base', 'other'].includes(p.kind) &&
    /外壳|底壳|上盖|下盖|上壳|下壳|散热|armor|housing|cover|case\b|shell\b|保护盖|装饰板|导光/i.test(
      [p.id, p.label, p.name].join(' '),
    ))
const installed = (p: PartDescriptor) =>
  p.physical !== false && !/^\s*(轮廓参考|定位基准)/.test(p.name || p.label || '')
const near = (p: LocatedPart, c: LocatedPart, slack = 10) =>
  p.center &&
  c?.center &&
  ([0, 1] as const).every((i) => Math.abs(p.center[i] - c.center[i]) < (p.size[i] + c.size[i]) / 2 + slack)
const clean = (p: Component | BomPart): LocatedPart =>
  'center' in p ? p : { ...p, center: [p.x, p.y, p.z], size: [p.w, p.h, p.d] }
const viewTitles: Record<string, string> = {
  top: '正面',
  bottom: '背面',
  inside: '拆罩正面',
  underside: '拆罩背面',
  edge: '板边插合面',
  io: '后置 I/O 正投影',
  'io-back': 'I/O 笼体与板端',
  socket: '拆盖针床',
  vrm: '拆罩供电',
  pch: '芯片组封装',
}
export function viewsFor(category: string) {
  const views = ['top', 'bottom', 'inside', 'underside', 'edge']
  if (category === 'board') views.push('io', 'io-back', 'socket', 'vrm', 'pch')
  if (category === 'gpu') views.push('io')
  if (category === 'cpu' || category === 'fan') views.splice(3)
  return views.map((id) => ({ id, label: viewTitles[id] }))
}
export function reviewAngle(
  doc: Project,
  view: string,
  parts: (Component | BomPart)[] = doc.model?.components || [],
) {
  const { rows } = expectation(doc),
    visible = parts.filter(installed).map(clean)
  const matched = (name: string) => visible.filter(rows.find((r) => r.key === name)?.test || (() => false))
  const hit = (names: string[]) => [...new Set(names.flatMap(matched))]
  const stripped = visible.filter((p) => !skin(p))
  let show = visible,
    mode = 'top'
  if (view === 'bottom') mode = 'bottom'
  if (view === 'inside' || view === 'underside') {
    show = stripped
    if (view === 'underside') mode = 'bottom'
  }
  if (view === 'socket' || view === 'pch' || view === 'vrm') {
    const targets = matched(view === 'pch' ? 'pch' : 'cpu')
    const heatsinks = visible.filter(
      (p) => p.kind === 'spreader' && /pch|芯片组|南桥/i.test(p.id + ' ' + p.label),
    )
    if (view === 'pch' && !targets.length) targets.push(...heatsinks)
    show = stripped.filter(
      (p) => p.kind !== 'base' && targets.some((t) => near(p, t, view === 'vrm' ? 26 : 5)),
    )
    if (view === 'vrm') show = show.filter((p) => !targets.includes(p))
    if (view === 'socket')
      show = show.filter((p) => targets.includes(p) || targets.some((t) => t.id === p.parent))
  }
  if (view === 'io' || view === 'io-back') {
    const rear = ioOrientation(doc, visible)
    mode = view === 'io' ? rear : rear === 'left' ? 'hero' : rear === 'north' ? 'hero' : 'inboard'
    const subjects = hit(['usb', 'lan', 'shield', 'ports'])
    show = visible.filter(
      (p) =>
        !['base', 'spreader', 'label'].includes(p.kind) &&
        (subjects.includes(p) || (p.kind !== 'guard' && subjects.some((t) => near(p, t, 5)))),
    )
    if (view === 'io-back') show = show.filter((p) => !matched('shield').includes(p))
  }
  if (view === 'edge') {
    const edge = hit(['sata', 'mcio', 'usb-header', 'connector', 'edge'])
    const ranked = edge
      .filter((t) => t.center)
      .map((p) => {
        const x = p.center[0] / doc.identity.width - 0.5,
          y = p.center[1] / doc.identity.height - 0.5
        return { p, view: Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'side') : y > 0 ? 'front' : 'north' }
      })
    if (ranked.length) {
      const counts = new Map<string, number>()
      for (const r of ranked) counts.set(r.view, (counts.get(r.view) || 0) + 1)
      mode = [...counts].sort((a, b) => b[1] - a[1])[0]![0]
      const along = ranked.filter((r) => r.view === mode).map((r) => r.p)
      show = stripped.filter((p) => p.kind !== 'base' && along.some((t) => near(p, t, 3)))
    } else mode = 'front'
  }
  if (!show.length) return { mode, only: [], absent: viewTitles[view] + '没有可独立显示的部件' }
  return { mode, only: show.map((p) => p.id) }
}
const bad = ['missing', 'draft', 'mismatch']
export function synopsis(s?: ReturnType<typeof assess>) {
  if (!s) return
  const { total, located, open, uncertain, missingViews, release, kit, missingReferences } = s
  return {
    total,
    located,
    open,
    uncertain,
    missingViews,
    release,
    kit,
    missingReferences,
    priority: s.rows
      .filter((r) => bad.includes(r.state))
      .slice(0, 5)
      .map((r) => r.label),
  }
}
const cache = new WeakMap<Library, Map<string, { tag: string; standard: ReturnType<typeof assess> }>>()
const recentIndexes = new WeakMap<Library, Map<string, PhysicalIndex>>()
export function modelIndex(lib: Library, doc: Project): PhysicalIndex {
  const { model: m } = doc
  if (!m?.hash || !m.data) return new Map()
  let boxes = recentIndexes.get(lib)
  if (!boxes) {
    boxes = new Map()
    recentIndexes.set(lib, boxes)
  }
  const key = m.data + ' ' + m.hash
  if (boxes.has(key)) return boxes.get(key)!
  let index: PhysicalIndex
  try {
    index = physicalIndex(lib.data(m.data), lib.get(m.hash))
  } catch {
    return new Map()
  }
  if (boxes.size >= 3) boxes.delete(boxes.keys().next().value!)
  boxes.set(key, index)
  return index
}
export function projectStandard(lib: Library, doc: Project, review?: Partial<CrewReport>) {
  if (!doc?.id) return
  const m = doc.model
  // Bound size: no geometry, textures or DB references in the cache.
  let last = cache.get(lib)
  if (!last) {
    last = new Map()
    cache.set(lib, last)
  }
  const prior = last.get(doc.id)
  const tag = [
    m?.data,
    m?.revision,
    doc.category,
    doc.identity.name,
    doc.identity.sku,
    doc.facts?.length,
    doc.bom?.parts?.length,
    doc.sources?.length,
    JSON.stringify(doc.align),
    JSON.stringify(review?.views),
    JSON.stringify(review?.checked),
    (doc.facts || []).map((f) => f.status + f.field + f.value).join('|'),
    (doc.sources || []).map((s) => [s.id, s.view, s.quarantine].join()).join('|'),
    (doc.bom?.parts || []).map((p) => [p.id, p.name, p.kind, p.physical, p.level, p.proof].join()).join('|'),
  ].join('\n')
  if (prior?.tag === tag) return prior.standard
  const index = modelIndex(lib, doc)
  const standard = assess(doc, { index, review })
  if (last.size >= 24 && !prior) last.delete(last.keys().next().value!)
  last.set(doc.id, { tag, standard })
  return standard
}
export function assess(
  doc: Project,
  {
    index = new Map(),
    parts = doc.model?.components || [],
    review,
  }: { index?: PhysicalIndex; parts?: (Component | BomPart)[]; review?: Partial<CrewReport> } = {},
) {
  const { rows: requirements, kit } = expectation(doc),
    posted = parts.filter(installed).map(clean)
  const annotations = (doc.bom?.parts || []).filter(installed).map(clean)
  const refs = (doc.sources || []).filter((s) => s.format === 'image' && !s.quarantine)
  const sources = new Set(refs.map((s) => s.id)),
    faces = new Set(
      Object.values(doc.align || {})
        .filter((a) => a && a.side)
        .map((a) => a.side),
    )
  const done = new Set(review?.views || [])

  const cpu = posted.filter(requirements.find((r) => r.key === 'cpu')?.test || (() => false))
  const banks = posted.filter(
    (p) =>
      p.kind === 'spreader' &&
      /VRM|^vr-|供电散热|插座.*鳍片/i.test(p.id + ' ' + p.label) &&
      Math.max(...p.size) > 35,
  )
  const rows = requirements.map(({ key, label, test, need, view, units, inspect, exact, hint }) => {
    const inZone = (p: LocatedPart) =>
      !key.startsWith('vr-') ||
      (banks.length ? banks.some((b) => near(p, b, 8)) : cpu.some((t) => near(p, t, 18)))
    const annotated = annotations.filter((p) => test(p) && inZone(p))
    const mirrored = new Set<string>()
    const found = posted.filter((p) => {
      const g = index.get(p.id)
      if (!test(p) || !g?.meshes || !inZone(p) || g.size.some((v) => !(v > 0.001))) return false
      const position = g.min
        .concat(g.max)
        .map((v) => v.toFixed(2))
        .join(',')
      if (mirrored.has(position)) return false
      mirrored.add(position)
      return true
    })
    const checks = found.map((p) => inspect?.(p, index)).filter((v) => v !== undefined)
    if (key === 'pcb' && doc.category === 'ram' && found.length === 1 && checks[0]?.issue) {
      const g = index.get(found[0]!.id)
      // A continuous DIMM substrate may be split into the insertion rail and
      // upper panel to share the keyed edge from the component library.
      const rail = posted.find(
        (p) =>
          p.kind === 'base' &&
          p.id !== found[0]!.id &&
          /PCB|板边/i.test(p.label || p.name || '') &&
          [p.parent === found[0]!.id, found[0]!.parent === p.id].some(Boolean),
      )
      const b = rail && index.get(rail.id)
      if (
        g &&
        b &&
        Math.abs(b.size[0] - g.size[0]) < 1 &&
        Math.abs(b.min[2] - g.min[2]) < 0.1 &&
        Math.min(Math.abs(b.min[1] - g.max[1]), Math.abs(g.min[1] - b.max[1])) < 0.25 &&
        b.size[1] + g.size[1] >= doc.identity.height * 0.45
      )
        checks.pop()
    }
    if (key === 'vr-phase' || key === 'vr-choke')
      for (const bank of banks) {
        if (!found.some((p) => near(p, bank, 8)))
          checks.push({ id: bank.id, issue: bank.label + '下未发现' + label })
      }
    for (const p of found) {
      if (index.get(p.id)?.source === 'estimated' || /L1 估计外形/.test(p.detail || ''))
        checks.push({ id: p.id, issue: '仅有轮廓估计，缺少实体细化' })
    }
    const unresolved = checks.filter((q) => q.issue)
    const uncertain = found.filter(
      (p) =>
        !sources.has(p.proof || '') ||
        !['observed', 'verified', 'corroborated'].includes(p.level || '') ||
        /待核|示意|推定|未确认/.test(p.name || p.label || ''),
    )
    const count = found.reduce((n, p) => n + (units?.(p) || 1), 0)
    const shortage = count < need
    const recorded = (review?.checked || []).find(
      (c) => c.key === key && c.source && sources.has(c.source) && c.view === view && done.has(view),
    )
    const state = shortage
      ? annotated.length > found.length
        ? 'draft'
        : 'missing'
      : unresolved.length || (exact && count > need)
        ? 'mismatch'
        : uncertain.length
          ? 'inferred'
          : recorded
            ? 'compared'
            : 'pending'
    const reason = shortage
      ? (state === 'draft' ? '标注还未形成对应网格' : '缺少独立实体') + ' · ' + count + ' / ' + need
      : unresolved.length
        ? unresolved[0]!.id +
          ' · ' +
          unresolved[0]!.issue +
          (unresolved.length > 1 ? '，另 ' + (unresolved.length - 1) + ' 项' : '')
        : exact && count > need
          ? '数量与规格不符'
          : uncertain.length
            ? uncertain.length + ' 件的布局、尺寸或身份待核'
            : recorded
              ? '已打开对应视图并对照来源'
              : '待逐项对照实物'
    const role =
      state === 'missing'
        ? 'layout'
        : ['mismatch', 'draft'].includes(state)
          ? 'build'
          : state === 'inferred'
            ? 'collect'
            : 'deliver'
    return {
      key,
      label,
      need,
      view,
      count,
      state,
      reason,
      role,
      ids: found.map((p) => p.id).slice(0, 32),
      annotated: annotated.map((p) => p.id).slice(0, 32),
      checks: checks.slice(0, 32),
      sources: [
        ...new Set(found.map((p) => p.proof).filter((s): s is string => !!s && sources.has(s))),
      ].slice(0, 12),
      hint,
    }
  })
  const references: { key: string; label: string; has: boolean }[] = []
  const ref = (key: string, label: string, has: boolean) => references.push({ key, label, has })
  ref(
    'front',
    '正面实物',
    refs.some((s) => s.view === 'front'),
  )
  ref(
    'back',
    '背面实物',
    refs.some((s) => s.view === 'back'),
  )
  ref('align-a', '正面配准', faces.has('front'))
  ref('align-b', '背面配准', faces.has('back'))
  if (['gpu', 'board', 'ssd', 'ram'].includes(doc.category)) {
    ref(
      'inside',
      '裸板来源',
      refs.some((s) => s.view === 'bare'),
    )
    ref(
      'inside-a',
      '裸板正面配准',
      refs.some((s) => s.view === 'bare' && doc.align?.[s.id]?.side === 'front'),
    )
    ref(
      'inside-b',
      '裸板背面配准',
      refs.some((s) => s.view === 'bare' && doc.align?.[s.id]?.side === 'back'),
    )
  }
  const views = viewsFor(doc.category).map((v) => ({ ...v, seen: done.has(v.id) }))
  const open = rows.filter((r) => bad.includes(r.state)).length,
    uncertain = rows.filter((r) => r.state === 'inferred').length
  const missingReferences = references.filter((r) => !r.has).length,
    missingViews = views.filter((v) => !v.seen).length
  // This status is advisory. A partial draft still streams, saves and reaches human review.
  // No state here constitutes or writes an approval.
  const release =
    open || !rows.length
      ? 'incomplete'
      : uncertain || missingReferences || missingViews || rows.some((r) => r.state !== 'compared')
        ? 'unverified'
        : 'manual'
  return {
    version: 1,
    rows,
    total: rows.length,
    open,
    located: rows.length - open,
    uncertain,
    views,
    missingViews,
    references,
    missingReferences,
    kit,
    release,
  }
}
export function instructions(doc: Project) {
  const { rows } = expectation(doc)
  return {
    expected: rows.map(({ key, label, need, view, hint }) => ({ key, label, minimum: need, view, hint })),
    views: viewsFor(doc.category),
    disclaimer: '按目标规格核对，缺证保留空缺。统计仅作排查，仍须看实物、实际网格及遮挡层。',
  }
}
