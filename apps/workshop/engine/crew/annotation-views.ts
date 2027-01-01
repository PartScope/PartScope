import type {
  AnnotationResult,
  AnnotationSource,
  AnnotationPoint,
  PhotoMarks,
  ImageSource,
} from './view-types.ts'
type ApprovedView = ReturnType<typeof viewsFor>[number]
import type { Source, Project } from '../project-types.ts'
// A photo may be inspected even if it cannot support a metric overlay.
// Keep additional observations separate from the canonical BOM inventory.
import type { Library } from '../library.ts'
import { need } from '../util.ts'
import { viewsFor, draftFor, basisFor } from './multiview.ts'
import { viewFollowup } from './view-policy.ts'
import { photoRecord } from './view-history.ts'
import { scopeReader } from './evidence/scope.ts'

const digest = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
const face = (v: string) => v === 'front' || v === 'back'
const category = (s: Source) =>
  s.view === 'detail'
    ? 'detail'
    : s.role === 'teardown' || s.view === 'bare'
      ? 'teardown'
      : face(s.view)
        ? s.view
        : 'photo'
export function usablePhoto(
  lib: Library,
  doc: Project,
  s: Source,
  native = false,
): s is ImageSource & { display: string } {
  return !!(
    s &&
    s.format === 'image' &&
    !s.productionLog &&
    !s.quarantine &&
    !s.board &&
    (native || (!s.parent && ['photo', 'teardown'].includes(s.role) && s.view !== 'drawing')) &&
    (!s.batch || s.batch === doc.identity.batch) &&
    Number.isSafeInteger(s.width) &&
    Number.isSafeInteger(s.height) &&
    (s.width ?? 0) > 0 &&
    (s.height ?? 0) > 0 &&
    digest(s.hash) &&
    digest(s.display) &&
    lib.present(s.hash) &&
    lib.present(s.display)
  )
}
function source(doc: Project, s: ImageSource, mode: string): AnnotationSource {
  const a = doc.align[s.id]
  const registered =
    !!a &&
    face(a.side) &&
    a.width === doc.identity.width &&
    a.height === doc.identity.height &&
    (!face(s.view) || a.side === s.view) &&
    Number.isFinite(a.rms) &&
    Number.isFinite(a.maxCheck)
  return {
    id: s.id,
    label: s.label,
    hash: s.hash,
    display: s.display,
    width: s.width,
    height: s.height,
    role: s.role,
    owner: s.owner,
    view: s.view,
    side: registered ? a.side : face(s.view) ? s.view : 'detail',
    category: category(s),
    mode,
    registered,
    canProject: false,
    rms: registered ? a.rms : null,
    maxCheck: registered ? a.maxCheck : null,
    scope: mode === 'native' ? '原片实测位置' : '仅供查看，未在本图定位',
    thumb:
      '/api/projects/' +
      encodeURIComponent(doc.id) +
      '/source/' +
      encodeURIComponent(s.id) +
      '/image?hash=' +
      s.display +
      '&original=' +
      s.hash +
      '&thumb=1',
  }
}
const aliases = /^aux-[a-z0-9][a-z0-9_-]{1,62}$/
const labels = {
  registered: '已配准',
  projection: '同片复投',
  measured: '已测',
  review: '待复核',
  recheck: '基准更新中',
  pending: '待测',
  deferred: '缺证待补',
}
export function labelViews(res: AnnotationResult) {
  const counts = { registered: 0, projection: 0, measured: 0, review: 0, recheck: 0, pending: 0, deferred: 0 }
  for (const s of res.sources) {
    const state =
      s.mode === 'native' || s.verified
        ? 'measured'
        : s.canProject
          ? 'projection'
          : s.rebasing
            ? 'recheck'
            : s.deferred
              ? 'deferred'
              : s.awaitReview
                ? 'review'
                : s.registered
                  ? 'registered'
                  : 'pending'
    s.photoState = state
    s.photoLabel = state === 'review' && s.recheckCount ? '待重审' : labels[state]
    counts[state]++
  }
  res.photoCounts = counts
}
function measured(
  s: AnnotationSource,
  p: PhotoMarks['points'][number],
  view: ApprovedView,
  known: AnnotationPoint | undefined,
) {
  if (
    p.level !== 'measured' ||
    p.source !== s.id ||
    p.side !== view.side ||
    !p.label ||
    (!known && !aliases.test(p.id)) ||
    (known && face(view.side) && face(known.side) && known.side !== view.side)
  )
    return
  if (!Array.isArray(p.px) || p.px.length !== 2 || !p.px.every(Number.isFinite)) return
  const [x, y] = p.px
  if (x < 0 || x > s.width || y < 0 || y > s.height) return
  if (p.box) {
    if (!Array.isArray(p.box) || p.box.length !== 4 || !p.box.every(Number.isFinite)) return
    const [u, v, w, h] = p.box
    if (
      u < 0 ||
      v < 0 ||
      w <= 0 ||
      h <= 0 ||
      u + w > s.width ||
      v + h > s.height ||
      x < u ||
      y < v ||
      x > u + w ||
      y > v + h
    )
      return
  }
  return {
    id: p.id,
    type: known?.category === 'zone' ? 'zones' : known ? 'parts' : 'aux',
    label: known?.label || p.label,
    side: view.side,
    source: s.id,
    sourceHash: s.hash,
    px: p.px,
    box: p.box || null,
    note: p.note,
    scope: view.scope,
    mode: 'measurement',
    level: 'measured',
    verified: true,
    proof: view.proof,
    rms: null,
  }
}
export function attachViews(lib: Library, doc: Project, res: AnnotationResult) {
  const photos = new Map(doc.sources.map((s) => [s.id, s])),
    grade = scopeReader(lib, doc)
  const sources = new Map<string, AnnotationSource>()
  const add = (s: Source, native: boolean) => {
    if (!usablePhoto(lib, doc, s, native)) return
    const scope = grade(s)
    // The built-in calibration sandbox uses generated front/back drawings
    // in place of photographs. Keep those native controls out of real jobs.
    if (scope.strict && !scope.eligible && !(doc.sandbox === true && native && s.role === 'drawing')) return
    const q = source(doc, s, native ? 'native' : 'reference')
    sources.set(s.id, q)
    return q
  }
  // The active measurement face stays first, even when the product gallery
  // was archived long before the metrology job.
  for (const q of res.sources) {
    const s = photos.get(q.id)
    need(s && add(s, true)?.registered, '实测所用原片、型号或配准已变更')
  }
  for (const s of photos.values())
    if (!sources.has(s.id)) {
      try {
        add(s, false)
      } catch {} // a missing supplementary source cannot invalidate the primary record
    }
  const primary = new Map([...res.parts, ...res.zones].map((p) => [p.id, p]))
  const views = res.rebasing ? [] : viewsFor(lib, doc)
  for (const view of views) {
    const s = sources.get(view.id)
    if (
      !s ||
      view.hash !== s.hash ||
      view.verified !== true ||
      view.quality !== 'measured' ||
      !digest(view.proof) ||
      (face(s.side) && face(view.side) && s.side !== view.side)
    )
      continue
    const points = view.points
      .map((p) => measured(s, p, view, primary.get(p.id)))
      .filter((p) => p !== undefined)
    if (!points.length) continue
    res.observations.push(...points)
    if (s.mode !== 'native') s.mode = 'measurement'
    if (!face(s.side)) s.side = view.side
    s.verified = true
    if (view.rechecked) s.rechecked = true
    s.scope = view.scope
    s.proof = view.proof
  }
  res.sources = [...sources.values()]
  if (res.rebasing)
    for (const row of res.sources) {
      const prior = photoRecord(lib, doc.id, row.id, 'verified')
      if (row.registered || prior?.view?.hash === row.hash) {
        row.rebasing = true
        row.viewNote = '主表正在更新，先保留原图。新依据核准前不显示原测点。'
      }
    }
  if ((res.kind === 'cell' || res.workflow === 4) && res.order && res.state === 'current') {
    const basis = basisFor(lib, doc)
    for (const row of res.sources)
      if (row.mode === 'reference') {
        const s = photos.get(row.id)
        if (!s) continue
        const d = draftFor(lib, doc, s, basis)
        const hold = viewFollowup(lib, res.order.key, s, basis.proof)
        if (d) row.awaitReview = true
        if (d?.history) {
          row.recheckCount = d.view.points.length
          row.viewNote =
            '原图与部件身份仍匹配。' + row.recheckCount + ' 处旧框须按新主表独立重审，确认前隐藏。'
        }
        if (hold?.terminal && hold.draft === (d?.seal || null)) {
          row.deferred = true
          row.viewNote = hold.why
        }
      }
  }
  labelViews(res)
}
