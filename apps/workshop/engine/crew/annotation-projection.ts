import type {
  AnnotationResult,
  AnnotationPoint,
  AnnotationSource,
  AnnotationObservation,
  ImageSource,
} from './view-types.ts'
import type { Source, Alignment, Project } from '../project-types.ts'
type Registered = {
  s: ImageSource
  a: Alignment & Required<Pick<Alignment, 'points' | 'inverse'>>
  row: AnnotationSource
  origin: string
}
type Picture = Buffer | null | undefined
// A calibrated side is not a visibility mask. Even a well calibrated
// photograph of a lid cannot confirm what is underneath. Only alternate
// resolutions of the same shot may use this projection path. New camera
// angles require their own reviewed measurements (multiview.ts).
import type { Library } from '../library.ts'
import sharp from 'sharp'
import { registration } from '../project.ts'
import { hash, round } from '../util.ts'
import { policy } from '../../rules/contract.ts'
import { project } from '../../lib/spatial.ts'
import { smallRaster, fingerprint } from './annotation-media.ts'

const W = 256,
  H = 160
const name = 'PartScope/same-shot/1'
const stores = new WeakMap<Library, Map<string, Promise<Picture>>>()
function evidence(lib: Library, s: Source) {
  if (!stores.has(lib)) stores.set(lib, new Map())
  const cache = stores.get(lib)!
  const key = fingerprint(lib, s.hash)
  if (cache.has(key)) return cache.get(key)
  // Cache small RGB summaries, never source images. The key changes on
  // replacement, including edits at the original object path.
  const job = smallRaster(async () => {
    const picture = sharp(lib.get(s.hash), { limitInputPixels: 32000000, pages: 1, sequentialRead: true })
    try {
      const pixels = await picture
        .autoOrient()
        .resize(W, H, { fit: 'fill' })
        .flatten()
        .toColourspace('srgb')
        .removeAlpha()
        .raw()
        .toBuffer()
      if (pixels.length === W * H * 3 && key === fingerprint(lib, s.hash)) return pixels
    } finally {
      picture.destroy()
    }
  }).catch(() => {
    cache.delete(key)
    return null
  })
  if (cache.size >= 16) cache.delete(cache.keys().next().value!)
  cache.set(key, job)
  return job
}
function comparison(a: Picture, b: Picture) {
  if (!a || !b) return
  const diff = new Uint16Array(W * H)
  let error = 0,
    large = 0
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i]! - b[i]!)
    const k = Math.floor(i / 3)
    diff[k] = diff[k]! + d
    error += d
    if (d >= 15) large++
  }
  // Whole frame and then a local test at every component. Skip changed
  // areas (watermarks, obscured components, compression or resampling).
  if (error / a.length > 5.5 || large / a.length > 0.1) return
  return {
    error: round(error / a.length, 3),
    visible(u: number, v: number) {
      const x = Math.floor(u * W),
        y = Math.floor(v * H)
      if (x < 3 || y < 3 || x >= W - 3 || y >= H - 3) return false
      let total = 0
      for (let j = y - 3; j <= y + 3; j++) for (let i = x - 3; i <= x + 3; i++) total += diff[j * W + i]!
      return total <= 12 * 49 * 3
    },
  }
}
function candidate(doc: Project, row: AnnotationSource): Registered | undefined {
  if (
    !row.registered ||
    !row.role ||
    row.rms == null ||
    row.maxCheck == null ||
    !['front', 'back', 'bare'].includes(row.view) ||
    !['photo', 'teardown'].includes(row.role) ||
    row.rms > policy.maxRmsMM ||
    row.maxCheck > policy.maxCheckMM
  )
    return
  const s = doc.sources.find((q) => q.id === row.id)
  const a = doc.align[row.id]
  if (
    !s ||
    s.parent ||
    s.hash !== row.hash ||
    !s.width ||
    !s.height ||
    s.width < 128 ||
    s.height < 96 ||
    !a?.inverse ||
    !a.points?.some((p) => p.check)
  )
    return
  try {
    const u = new URL(s.url)
    if (u.protocol !== 'https:' || hash(registration(doc, s, { side: a.side, points: a.points })) !== hash(a))
      return
    return {
      s: { ...s, width: s.width, height: s.height },
      a: { ...a, points: a.points, inverse: a.inverse },
      row,
      origin: u.origin,
    }
  } catch {
    return
  }
}
function pair(f: Registered, t: Registered) {
  const a = f.s,
    b = t.s
  if (
    a.id === b.id ||
    a.hash === b.hash ||
    a.owner !== b.owner ||
    a.role !== b.role ||
    a.view !== b.view ||
    f.origin !== t.origin ||
    f.a.side !== t.a.side ||
    f.a.mirrored !== t.a.mirrored ||
    a.batch !== b.batch ||
    Math.abs((a.width * b.height) / (b.width * a.height) - 1) > 0.004 ||
    Math.abs(a.width / b.width - 1) < 0.1
  )
    return false
  // Independent registrations must agree at multiple measured controls
  // across the frame. Do not extrapolate a copied homography or flip a face.
  const agree = (source: Registered, target: Registered) =>
    source.a.points.every((p) => {
      const [x, y] = project(target.a.inverse, p.mm)
      return (
        Math.hypot(
          x / target.s.width - p.px[0]! / source.s.width,
          y / target.s.height - p.px[1]! / source.s.height,
        ) < 0.006
      )
    })
  return agree(f, t) && agree(t, f)
}
function projectOne(
  p: AnnotationPoint,
  t: Registered,
  f: Registered,
  fit: NonNullable<ReturnType<typeof comparison>>,
  proof: string,
  scope: string,
): AnnotationObservation | undefined {
  const [x, y] = project(t.a.inverse, p.mm)
  const u = x / t.s.width,
    v = y / t.s.height
  if (
    !Number.isFinite(u) ||
    !Number.isFinite(v) ||
    p.side !== f.a.side ||
    p.sourceHash !== f.s.hash ||
    Math.hypot(u - p.px[0] / f.s.width, v - p.px[1] / f.s.height) > 0.0035 ||
    !fit.visible(u, v)
  )
    return
  return {
    id: p.id,
    type: p.category === 'zone' ? 'zones' : 'parts',
    label: p.label,
    source: t.s.id,
    sourceHash: t.s.hash,
    side: t.a.side,
    px: [round(x, 3), round(y, 3)],
    box: null,
    mode: 'projection',
    level: 'projected',
    verified: true,
    rms: t.a.rms,
    proof,
    scope,
    from: f.s.id,
    fromHash: f.s.hash,
    fromPx: p.px,
    note: scope,
  }
}
export async function projectViews(lib: Library, doc: Project, res: AnnotationResult) {
  if (res.state !== 'current' || !res.sources.some((s) => s.mode === 'native')) return false
  const items = [...res.parts, ...res.zones]
  const photos = res.sources.map((row) => candidate(doc, row)).filter((x) => x !== undefined)
  const targets = photos.filter((t) => t.row.mode !== 'native' && !t.row.awaitReview && !t.row.deferred)
  const observed = new Set([...res.observations, ...items].map((p) => p.source + '|' + p.id))
  let checked = false
  for (const f of photos)
    if (f.row.mode === 'native')
      for (const t of targets) {
        if (t.row.canProject || !pair(f, t)) continue
        checked = true
        const fit = comparison(...(await Promise.all([evidence(lib, f.s), evidence(lib, t.s)])))
        if (!fit) continue
        const scope = '同一画面双重配准投影 · 仅限两图都可见的区域，原始测点见 ' + f.s.label
        const proof = hash({ name, source: f.a, target: t.a, frameError: fit.error, inventory: res.digest })
        const rows = items
          .filter((p) => p.source === f.s.id && !observed.has(t.s.id + '|' + p.id))
          .map((p) => projectOne(p, t, f, fit, proof, scope))
          .filter((x) => x !== undefined)
        if (!rows.length) continue
        t.row.canProject = true
        t.row.projection = {
          from: f.s.id,
          fromHash: f.s.hash,
          count: rows.length,
          frameError: fit.error,
          proof,
          scope,
        }
        if (t.row.mode === 'reference') {
          t.row.mode = 'projection'
          t.row.scope = scope
        }
        res.observations.push(...rows)
      }
  return checked
}
