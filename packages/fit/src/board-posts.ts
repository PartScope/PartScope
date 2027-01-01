import type { Triple, BoardSeat, Pair } from './types.ts'
import { sub3 } from './axes.ts'
import type { BoardMount } from './hardware.ts'
// Datum +Z is the component side. The bearing surface can be the annular
// copper pad or a raised lip at a different radius, depending on the post.
export function bearingDepth(
  seat: Pick<BoardSeat, 'holes' | 'postProfile'>,
  board?: Pick<BoardMount, 'compactThickness' | 'thickness'>,
) {
  if (seat?.postProfile === 'compact' && board?.compactThickness != null && board.compactThickness > 0)
    return board.compactThickness
  return board?.thickness
}

const tolerance = 0.5
const coord = (v: number[]) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const distance = (a: Pair | Triple, b: Pair | Triple) => Math.hypot(a[0] - b[0], a[1] - b[1])

// A tray bore is only an available thread. Register the actual PCB first,
// then re-use the loose hardware. Labels here and in packages are one-based.
export function registerStandoffs(
  seat: Pick<BoardSeat, 'holes' | 'postTemplate'> & { posts?: BoardSeat['posts'] | null },
  board: Pick<BoardMount, 'holes'> | undefined,
  origin: Triple,
) {
  const { holes, posts, postTemplate } = seat
  if (!Array.isArray(holes) || !holes.every(coord) || !board?.holes?.length) return null
  const remaining = new Set(holes.keys())
  const pairs = board.holes.map(([x, y]) => {
    if (x == null || y == null) return { seat: 0, error: Infinity }
    const target: Pair = [origin[0] + x, origin[1] + y]
    let error = Infinity,
      index = -1
    for (const i of remaining) {
      const d = distance(target, holes[i]!)
      if (d < error) {
        index = i
        error = d
      }
    }
    // A bad or missing datum must not take a later valid bore.
    if (error <= tolerance) remaining.delete(index)
    return { seat: index + 1, error }
  })
  const worst = Math.max(...pairs.map((p) => p.error))
  const ok = worst <= tolerance
  const matched = pairs.filter((p) => p.error <= tolerance).map((p) => p.seat)
  const out = { ok, worst, count: pairs.length, matched }
  if (!Array.isArray(posts) || !posts.length) return out
  const installed = new Map<number, string>()
  const owners = new Set<string>()
  for (const post of posts) {
    const { id, seat: at } = post || {}
    if (
      typeof id !== 'string' ||
      !id ||
      owners.has(id) ||
      installed.has(at) ||
      !Number.isInteger(at) ||
      !holes[at - 1]
    ) {
      return { ...out, ok: false, invalid: true }
    }
    installed.set(at, id)
    owners.add(id)
  }
  const placement = new Map<number, string>()
  const loose: { id: string; at: number }[] = []
  for (const [at, id] of installed) {
    if (matched.includes(at)) placement.set(at, id)
    else loose.push({ id, at })
  }
  const moves: { ids: string[]; translation: Triple; from: number; to: number }[] = [],
    copies: { id: string; translation: Triple; to: number }[] = [],
    missing: number[] = []
  const source = posts.find((p) => p.id === postTemplate)
  const shift = (i: number, j: number) => sub3(holes[j - 1]!, holes[i - 1]!)
  for (const at of matched) {
    if (placement.has(at)) continue
    loose.sort(
      (a, b) => distance(holes[a.at - 1]!, holes[at - 1]!) - distance(holes[b.at - 1]!, holes[at - 1]!),
    )
    const post = loose.shift()
    if (post) {
      moves.push({ ids: [post.id], translation: shift(post.at, at), from: post.at, to: at })
      placement.set(at, post.id)
    } else if (source) {
      copies.push({ id: source.id, translation: shift(source.seat, at), to: at })
      placement.set(at, source.id)
    } else missing.push(at)
  }
  const seats = Array.from(placement.keys()).sort((a, b) => a - b)
  return {
    ...out,
    ok: ok && !missing.length,
    seats,
    points: seats.map((s) => holes[s - 1]!),
    moves,
    copies,
    hidden: loose.map((p) => p.id),
    removed: loose.map((p) => p.at),
    missing,
  }
}

export function postInstructions(p: ReturnType<typeof registerStandoffs>) {
  if (!p) return ''
  if ('invalid' in p && p.invalid) return '支柱记录不完整，请核对托盘孔位。'
  if (!('points' in p) || !p.points) return ''
  const actions: string[] = []
  if (p.removed.length) actions.push('拆下 ' + p.removed.join('、') + ' 号位的支柱')
  if (p.moves.length) actions.push('移位 ' + p.moves.map((q) => q.from + '→' + q.to).join('、'))
  if (p.copies.length)
    actions.push(p.copies.map((q) => q.to).join('、') + ' 号位需另装同规格支柱，请核对备件')
  if (p.missing.length) actions.push(p.missing.join('、') + ' 号位缺支柱')
  if (!p.ok) actions.push('有安装孔未匹配')
  return actions.length ? '按托盘孔位编号，' + actions.join('，') + '。' : ''
}
