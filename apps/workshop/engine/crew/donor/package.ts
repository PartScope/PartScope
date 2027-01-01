import { mapVector } from '../../coordinates.ts'
import type { StockRecord } from '../../stock/registry.ts'
import type { BufferGeometry } from 'three'
import type { Vector, XY } from '../../project-types.ts'
// Reusable, unmarked SMD exterior profiles. No board name, device code,
// contact count, pin map or marking is an input to this generator.
import type { Library } from '../../library.ts'
import { CylinderGeometry } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { StockMesh, meshInfo, normalizeGLB } from '../../stock/shape.ts'
import { importShape } from '../../stock/registry.ts'
import { hash, need, requireValue, round, sha } from '../../util.ts'

export interface PackagePart {
  id: string
  category: string
  shape: string
  package: string
  side: string
  proof: string
  level: string
  zBasis: string
  w: number
  h: number
  d: number | null
  x: number
  y: number
  z: number
  angle: number
  uncertainty: { xy: number; height: number | null }
  material?: string
}
export interface PackageGroup<P extends PackagePart = PackagePart> {
  id: string
  members: [P, ...P[]]
  w: number
  h: number
  thickness: XY
}
type ShapePart = Pick<PackagePart, 'category' | 'shape' | 'material'>
type Profile = keyof typeof profiles
const originalRevision = 'PartScope/visible-package/1'
// The diffusing layer changes topology and the GLB. Keep the first,
// single-body white lens reproducible in already reviewed stock libraries.
const diffuserRevision = 'PartScope/visible-package/2'
const currentFor = (p: ShapePart) => (profile(p) === 'lens' ? diffuserRevision : originalRevision)
const generated = (p: ShapePart, r: StockRecord) =>
  r.revision === originalRevision || (r.revision === diffuserRevision && profile(p) === 'lens')
const profiles = {
  mould: ['semiconductor', '树脂封装可见体', 'dark'],
  ferrite: ['inductor', '模压磁体可见体', 'ferrite'],
  ceramic: ['capacitor', '瓷质贴片可见体', 'ceramic'],
  film: ['resistor', '膜式贴片可见体', 'charcoal'],
  passive: ['other', '双端贴片可见体', 'body'],
  lens: ['led', '白色导光封装', 'white'],
  land: ['other', '矩形表面金属', 'nickel'],
  disc: ['other', '圆形表面金属', 'gold'],
} as const
const profileFor: Record<string, Profile> = {
  dram: 'mould',
  pmic: 'mould',
  ic: 'mould',
  inductor: 'ferrite',
  capacitor: 'ceramic',
  resistor: 'film',
  passive: 'passive',
  led: 'lens',
}
const surface = (p: ShapePart) => ['pad', 'testpoint'].includes(p.category)
export const profile = (p: ShapePart): Profile =>
  surface(p)
    ? p.shape === 'circle'
      ? 'disc'
      : 'land'
    : requireValue(profileFor[p.category], '未支持的外形类别')
export const family = (p: ShapePart) => profiles[profile(p)][0]
const coat = (p: ShapePart) =>
  surface(p)
    ? p.material === 'gold' || p.material === 'copper'
      ? p.material
      : 'nickel'
    : profiles[profile(p)][2]
const quarter = (v: number) => Math.abs(v) % 180 === 90

// Compare actual locked dimensions against the image uncertainty. No part
// can enlarge its tolerance by choosing a different catalogue entry.
function tolerance(p: PackagePart, n: number) {
  return Math.max(0.015, Math.min(0.36, n * 0.14, Math.abs(p.uncertainty.xy) * 1.5 + 0.005))
}
function descriptor(p: ShapePart, size: Vector, revision = currentFor(p)) {
  const form = profile(p),
    [group, label] = profiles[form],
    surface = coat(p)
  const dims = size.map((v) => round(v, 4)).join('x')
  const key = hash([revision, form, surface, dims]).slice(0, 20)
  const id = 'local.visible-' + form + '-' + key,
    footprint = 'VISIBLE-' + form + '-' + surface + '-' + dims
  return {
    id,
    version: revision === diffuserRevision ? '2.0.0' : '1.0.0',
    format: 'glb',
    title: label + ' · ' + dims + ' mm',
    footprint,
    group,
    mount: 'smd',
    aliases: [form, label],
    note: '实测外形归一后的通用可见封装。高度与微倒角仅用于预览。无料号、球图、引脚或电气参数，不证明任何批次的实装。',
    datum: [0, 0, round(-size[2] / 2, 6)],
    credit: 'PartScope · 通用可见封装',
    license: 'author',
    revision,
  }
}

// Existing KiCad two-ended bodies may be used as a mechanical
// reference. Do not admit an IC from a different SKU merely because it fits.
function identityFree(p: ShapePart, r: StockRecord) {
  if (
    r.mount !== 'smd' ||
    r.images !== 0 ||
    r.mpn?.length ||
    r.license === 'needs-review' ||
    r.group !== family(p)
  )
    return false
  if (generated(p, r)) {
    const meta = descriptor(p, r.size, r.revision)
    return (
      r.source === 'local' &&
      r.origin === 'glb' &&
      r.license === 'author' &&
      r.version === meta.version &&
      r.id === meta.id &&
      r.footprint === meta.footprint &&
      !r.pins &&
      !r.pitch
    )
  }
  const prefixes: Partial<Record<Profile, string>> = { ceramic: 'C', film: 'R', ferrite: 'L', lens: 'LED' }
  const prefix = prefixes[profile(p)]
  if (!prefix || r.pins !== 2) return false
  if (r.origin === 'step' && r.source === 'kicad' && r.original && r.license?.startsWith('CC-'))
    return new RegExp('^' + prefix + '_[0-9]{4}_[0-9]{4}Metric$').test(r.footprint)
  return (
    r.origin === 'parameter' &&
    r.source === 'studio' &&
    r.revision === 'ps-param/1' &&
    r.params?.kind === 'passive' &&
    r.params.family === r.group &&
    r.id === 'local.passive-' + hash(r.params).slice(0, 14)
  )
}
function admissible(p: PackagePart) {
  need(
    p.level === 'inferred' &&
      p.side === 'back' &&
      p.zBasis === 'seat' &&
      p.proof === 'tt-09' &&
      [p.w, p.h, p.x, p.y, p.z, p.angle, p.uncertainty?.xy].every(Number.isFinite) &&
      p.w > 0.025 &&
      p.h > 0.025 &&
      p.uncertainty.xy >= 0,
    '仅可为实测可见面选择推断封装 ' + p.id,
  )
}
export function fits(p: PackagePart, row: StockRecord, turn = 0) {
  const [a, b, d] = row.size
  const [w, h]: XY = quarter(turn) ? [b, a] : [a, b]
  return (
    [w, h, d].every((v) => Number.isFinite(v) && v > 0) &&
    identityFree(p, row) &&
    Math.abs(w - p.w) <= tolerance(p, p.w) + 0.0001 &&
    Math.abs(h - p.h) <= tolerance(p, p.h) + 0.0001 &&
    (p.d == null || Math.abs(d - p.d) <= Math.max(0.025, Math.min(0.15, p.uncertainty?.height || 0.025)))
  )
}
function envelope(members: [PackagePart, ...PackagePart[]]) {
  const [p] = members
  const widths = members.map((r) => r.w),
    heights = members.map((r) => r.h)
  const inside = (n: number, arr: number[]) => round(Math.min(...arr, n), 3)
  let w = inside(p.w, widths),
    h = inside(p.h, heights)
  if (p.shape === 'circle') w = h = Math.min(w, h)
  // Use the smallest measured span for a row. It must fit each independent
  // observation. Never rescale a locked asset or stretch positions onto a grid.
  const maxD = Math.min(...members.map((q) => Math.min(q.w, q.h)))
  const bounds: XY = surface(p)
    ? [0.012, 0.08]
    : profile(p) === 'mould'
      ? [0.18, Math.min(maxD, 1.6)]
      : profile(p) === 'ferrite'
        ? [0.14, Math.min(maxD * 1.2, 1.85)]
        : [0.06, Math.min(maxD * 1.4, 1.5)]
  const thickness: XY = p.d == null ? [round(bounds[0], 3), round(bounds[1], 3)] : [p.d, p.d]
  return { w, h, thickness }
}
const groupKey = (g: Pick<PackageGroup, 'members'>) => 'g-' + hash(g.members.map((p) => p.id)).slice(0, 12)
export function groupsOf<P extends PackagePart>(parts: P[]): PackageGroup<P>[] {
  const groups: { signature: string; members: [P, ...P[]] }[] = [],
    seen = new Set<string>()
  for (const p of parts) {
    admissible(p)
    need(!seen.has(p.id), '重复的实测位号 ' + p.id)
    seen.add(p.id)
    const signature = JSON.stringify([p.category, p.package, profile(p), coat(p), p.shape, p.d])
    const match = groups.find((g) => {
      if (g.signature !== signature) return false
      const { w, h } = envelope([...g.members, p])
      return [p, ...g.members].every(
        (q) => Math.abs(w - q.w) <= tolerance(q, q.w) && Math.abs(h - q.h) <= tolerance(q, q.h),
      )
    })
    if (match) match.members.push(p)
    else groups.push({ signature, members: [p] })
  }
  return groups.map((g) => ({ id: groupKey(g), members: g.members, ...envelope(g.members) }))
}
export function choices(g: PackageGroup, rows: StockRecord[]) {
  const out: { key: string; sha256: string; size: Vector; turn: number; error: number }[] = []
  for (const r of rows) {
    const turn = [0, 90].find((a) => g.members.every((p) => fits(p, r, a)))
    if (turn != null)
      out.push({
        key: r.key,
        sha256: r.model,
        size: r.size,
        turn,
        error: round(
          Math.max(
            ...g.members.flatMap((p) => [
              Math.abs(p.w - r.size[turn ? 1 : 0]),
              Math.abs(p.h - r.size[turn ? 0 : 1]),
            ]),
          ),
          4,
        ),
      })
  }
  return out.sort((a, b) => a.error - b.error || a.key.localeCompare(b.key))
}
export function heightGuide(g: PackageGroup, rows: StockRecord[]) {
  // Height is unavailable in one photograph. Show the agent real comparable
  // package envelopes in mm. Never attach their identities to a measurement.
  const [p] = g.members,
    [min, max] = g.thickness
  const group = family(p)
  const refs = rows
    .filter(
      (r) =>
        r.group === group &&
        r.mount === 'smd' &&
        r.size[2] >= min &&
        r.size[2] <= max &&
        r.license !== 'needs-review' &&
        !surface(p),
    )
    .map((r) => {
      const a = Math.min(g.w, g.h),
        b = Math.max(g.w, g.h),
        x = Math.min(r.size[0], r.size[1]),
        y = Math.max(r.size[0], r.size[1])
      return { r, q: Math.max(a / x, x / a, b / y, y / b) }
    })
    .filter((v) => v.q <= 1.7)
    .sort((a, b) => a.q - b.q || a.r.key.localeCompare(b.r.key))
    .slice(0, 5)
  const examples = refs.map(({ r }) => ({ record: hash(r), size: r.size, source: r.source }))
  return {
    bounds: g.thickness,
    examples,
    level: 'inferred',
    note: surface(p)
      ? '仅金属表面预览起伏范围，非铜厚实测。'
      : examples.length
        ? 'bounds 是预览安全范围。examples 是公库同类外形尺寸和记录指纹，最后一项为高度，仅作估计。'
        : '没有近似库尺寸。bounds 仅为预览工艺上限和下限，不能转录至规格。',
  }
}

async function shape(p: ShapePart, [w, h, d]: Vector, revision = currentFor(p)) {
  const form = profile(p),
    tone = coat(p),
    mesh = new StockMesh()
  const add = (key: string, geo: BufferGeometry, x = 0, y = 0, z = d / 2) => {
    try {
      geo.translate(x, y, z)
      const { position, normal } = geo.attributes
      need(position && normal, 'Missing package geometry')
      const index = geo.index?.array || Array.from({ length: position.count }, (_, i) => i)
      mesh.add(
        key,
        position.array,
        normal.array,
        index,
        key === 'opal' ? [[0.82, 0.81, 0.78], 0, 0.24] : undefined,
      )
    } finally {
      geo.dispose()
    }
  }
  const block = (key: string, x: number, y: number, z: number, a: number, b: number, t: number, r: number) =>
    add(key, new RoundedBoxGeometry(a, b, t, 2, Math.min(r, a * 0.35, b * 0.35, t * 0.35)), x, y, z + t / 2)
  const bevel = Math.min(0.11, Math.min(w, h) * 0.064, d * 0.16)
  if (form === 'disc') {
    add(tone, new CylinderGeometry(w / 2, w / 2, d, 48, 1).rotateX(Math.PI / 2))
  } else if (['film', 'passive', 'ceramic'].includes(form)) {
    const x = w >= h,
      bands = Math.min(0.38, Math.max(w, h) * 0.18),
      c = (Math.max(w, h) - bands) / 2
    block(
      tone,
      0,
      0,
      d * 0.04,
      x ? w - bands * 1.8 : w * 0.97,
      x ? h * 0.97 : h - bands * 1.8,
      d * 0.92,
      bevel,
    )
    for (const side of [-1, 1])
      block('nickel', x ? side * c : 0, x ? 0 : side * c, 0, x ? bands : w, x ? h : bands, d, bevel * 0.8)
  } else if (form === 'lens' && revision === diffuserRevision) {
    // The visible diffusing face has a different finish. Its colour is
    // unpowered opal, with neither a die count nor a luminous zone implied.
    block(tone, 0, 0, 0, w, h, d * 0.85, bevel)
    block('opal', 0, 0, d * 0.83, w - bevel * 2, h - bevel * 2, d * 0.17, bevel)
  } else if (form === 'mould' || form === 'ferrite') {
    // Narrow lower mould draft with the witness line formed by the shoulder.
    // No implied ball field, side pins, exposed pad, logo or corner code.
    block('charcoal', 0, 0, 0, w - bevel * 0.86, h - bevel * 0.86, d * 0.2, bevel * 0.43)
    block(tone, 0, 0, d * 0.18, w, h, d * 0.82, bevel)
  } else block(tone, 0, 0, 0, w, h, d, bevel)
  return mesh.write()
}
export async function preparePackage(
  lib: Library,
  session: string,
  g: Pick<PackageGroup, 'w' | 'h' | 'thickness'> & { members: [ShapePart, ...ShapePart[]] },
  height: number,
) {
  need(
    Number.isFinite(height) && height >= g.thickness[0] && height <= g.thickness[1],
    '高度应在该类预览范围内',
  )
  const [p] = g.members,
    size: Vector = [g.w, g.h, round(height, 4)],
    meta = descriptor(p, size)
  const { bytes } = await shape(p, size)
  return importShape(lib, session, meta, bytes)
}
export async function verifyPackage(lib: Library, r: StockRecord, p: ShapePart) {
  const bytes = lib.get(r.model),
    info = await meshInfo(bytes)
  need(
    identityFree(p, r) && !info.images && info.triangles === r.triangles && hash(info.size) === hash(r.size),
    '公件实物外廓、材质或版次不同 ' + r.key,
  )
  if (r.original) lib.get(r.original)
  if (generated(p, r)) {
    const replay = await shape(
      p,
      mapVector(r.size, (v) => round(v, 4)),
      r.revision,
    )
    need(
      sha(replay.bytes) === r.original && sha((await normalizeGLB(replay.bytes)).bytes) === r.model,
      '中性外形不能按相同参数重放 ' + r.key,
    )
  }
  return bytes
}
