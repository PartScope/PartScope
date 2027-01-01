// Interactive IDs are ordinal positions on the pictured board, never
// schematic reference designators, NAND channel numbers or rank numbers.
// Read the front left to right, then the back as seen after a Y flip.
export type ChipMark = [number, number | boolean, number, number, number, number, number?]
interface SiteProduct {
  drive?: {
    inferred?: boolean
    vacancies?: number
    empty?: number
    dramless?: boolean
    hmb?: boolean
    cell?: string
  }
  module?: object
  targets?: Record<string, number>
  chipLayout?: { marks: ChipMark[] }
  rear?: number
}
type Role = 'dram' | 'media' | 'vacancy' | 'cache'
export interface ChipSite {
  shape: ChipMark
  role: Role
  name: string
  part: number
  back: boolean
  n: number
  faceIndex: number
  code: number
  x: number
  y: number
  w: number
  h: number
  angle: number
}
interface SiteGroup {
  role: Role
  name: string
  items: ChipSite[]
  front: number
  back: number
}
interface SiteIndex {
  groups: Map<Role, SiteGroup>
  parts: Map<number, SiteGroup>
  marks: Map<ChipMark, ChipSite>
}
const memo = new WeakMap<SiteProduct, SiteIndex>()
export const siteRole = (p: SiteProduct, n: number): Role | null =>
  p.drive?.inferred
    ? null
    : p.module
      ? n === 1
        ? 'dram'
        : null
      : n === 1
        ? 'media'
        : n === -3 && (p.drive?.vacancies || p.drive?.empty)
          ? 'vacancy'
          : n === 4 && !p.drive?.dramless && !p.drive?.hmb
            ? 'cache'
            : null
const rearOf = (p: SiteProduct) => (p.module ? p.targets?.rear : p.rear) ?? -1
function index(p: SiteProduct): SiteIndex {
  const known = memo.get(p)
  if (known) return known
  const groups = new Map<Role, SiteGroup>(),
    parts = new Map<number, SiteGroup>(),
    marks = new Map<ChipMark, ChipSite>()
  const all = p.chipLayout?.marks || []
  for (const shape of all) {
    const [code, reverse, x, y, w, h, angle] = shape
    const role = siteRole(p, code)
    if (!role) continue
    const part =
      role === 'vacancy'
        ? reverse
          ? p.targets?.rearUnused
          : 4
        : reverse && code === 1 && rearOf(p) >= 0
          ? rearOf(p)
          : code
    if (part === undefined) continue
    const item: ChipSite = {
      name: '',
      n: 0,
      faceIndex: 0,
      shape,
      code,
      role,
      back: !!reverse,
      part,
      x: x + w / 2,
      y: y + h / 2,
      w,
      h,
      angle: angle || 0,
    }
    const g: SiteGroup = groups.get(role) || {
      front: 0,
      back: 0,
      role,
      items: [],
      name:
        role === 'vacancy'
          ? '空焊位'
          : role === 'dram'
            ? '内存颗粒'
            : role === 'cache'
              ? '缓存'
              : p.drive?.cell === '3D XPoint'
                ? '存储介质'
                : '闪存',
    }
    groups.set(role, g)
    parts.set(part, g)
    g.items.push(item)
    marks.set(shape, item)
  }
  for (const g of groups.values()) {
    const { items } = g
    items.sort(
      (a, b) =>
        Number(a.back) - Number(b.back) ||
        Math.round(a.y / 1.5) - Math.round(b.y / 1.5) ||
        (a.back ? b.x - a.x : a.x - b.x),
    )
    let front = 0,
      reverse = 0
    items.forEach((slot, i) => {
      slot.n = 1 + i
      slot.faceIndex = slot.back ? ++reverse : ++front
      slot.name = (slot.back ? '背面' : '正面') + g.name + ' ' + slot.faceIndex
    })
    g.front = front
    g.back = reverse
  }
  const out = { groups, parts, marks }
  memo.set(p, out)
  return out
}
export function siteGroup(p: SiteProduct, part: number) {
  if (!(p.drive || p.module)) return null
  const group = index(p).parts.get(part)
  return group && group.items.length > 1 ? group : null
}
export function resolveSite(p: SiteProduct, part: number, n: number) {
  if (!Number.isSafeInteger(n) || n < 1) return null
  const slot = siteGroup(p, part)?.items[n - 1]
  return slot?.part === part ? slot : null
}
export function atMark(p: SiteProduct, mark: ChipMark) {
  const slot = index(p).marks.get(mark)
  return slot && siteGroup(p, slot.part) ? slot : null
}
// Retired public IDs stay retired. A bookmark to an unverified chip must
// never select the rail or port now occupying the same dense viewer index.
export function resolvePartId(p: { parts: readonly unknown[]; partIds?: number[] }, id: number) {
  if (!Number.isSafeInteger(id) || id < 0) return -1
  const part = p.partIds ? p.partIds.indexOf(id) : id
  return p.parts[part] ? part : -1
}
export function catalogPath(p: SiteProduct & { id: string; partIds?: number[] }, part: number, n = 0) {
  const site = resolveSite(p, part, n)
  const id = p.partIds ? (p.partIds[part] ?? -1) : part
  return '#' + p.id + (id >= 0 ? '/' + id + (site ? '/p' + site.n : '') : '')
}
export function siteForRay(p: SiteProduct, group: string, x: number, y: number, z: number) {
  if (!(p.drive || p.module)) return
  const role = p.module
    ? group === 'dram' || group === 'dram-rear'
      ? 'dram'
      : ''
    : (group === 'base' && (p.drive?.vacancies || p.drive?.empty)) ||
        ['vacant', 'vacant-rear'].includes(group)
      ? 'vacancy'
      : ['dram', 'dram-front', 'rear-dram'].includes(group)
        ? 'cache'
        : ['nand', 'rear-nand'].includes(group)
          ? 'media'
          : ''
  if (!role) return
  const g = index(p).groups.get(role)
  if (!g || g.items.length < 2) return
  for (const slot of g.items) {
    const side = ['vacant-rear', 'dram-rear', 'rear-nand', 'rear-dram'].includes(group)
    if (g.front && g.back && slot.back !== (Number.isFinite(z) ? z < 0 : side)) continue
    const a = (-slot.angle * Math.PI) / 180,
      dx = x - slot.x,
      dy = y - slot.y
    if (
      Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= slot.w * 0.5 + 0.026 &&
      Math.abs(dy * Math.cos(a) + dx * Math.sin(a)) <= slot.h * 0.5 + 0.026
    )
      return slot
  }
}
