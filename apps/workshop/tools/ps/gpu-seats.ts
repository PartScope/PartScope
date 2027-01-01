import type { Pair, BoardChecks, GpuInfo } from '@partscope/fit/types'
import { isRecord as row } from '../../../web/src/platform/products.ts'
import { readJSON } from './common.ts'
interface SeatSample {
  nominal: number
  range: Pair
  windows: Pair[]
  obstacles: string[]
  interference?: { id: string; ranges: number[][] }[]
}
interface Survey {
  sha256: string
  boards: Record<string, Record<string, unknown>>
}
interface Seats {
  sha256: string
  slots: Record<string, SeatSample>
}
// A card can be released after its host. Bind both surveyed card meshes
// and the exact board revision without repackaging the motherboard.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const digest = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const pair = (a: unknown): a is Pair =>
  Array.isArray(a) && a.length === 2 && a.every(Number.isFinite) && a[0] < a[1]
const intersects = (x: [number, number], y: [number, number]): [number, number] => [
  Math.max(x[0], y[0]),
  Math.min(x[1], y[1]),
]
function valid(v: unknown): v is SeatSample {
  if (!row(v) || !Number.isFinite(v.nominal) || !pair(v.range)) return false
  const { range, windows, obstacles, interference } = v
  return (
    Array.isArray(windows) &&
    windows.every((w: unknown) => pair(w) && w[0] >= range[0] - 1e-5 && w[1] <= range[1] + 1e-5) &&
    Array.isArray(obstacles) &&
    obstacles.every((x: unknown) => typeof x === 'string' && x.length) &&
    (interference == null ||
      (Array.isArray(interference) &&
        interference.every(
          (hit: unknown) => row(hit) && typeof hit.id === 'string' && Array.isArray(hit.ranges),
        )))
  )
}

// A missing sample is unknown. An empty measured window means the slot
// is obstructed. Never combine two disjoint windows into one larger range.
export function pairedSeats(
  full: Survey,
  light: Survey,
  witness: { boards: Record<string, { sha256: string }> },
) {
  if (![full, light, witness].every((q) => row(q?.boards)) || !digest(full.sha256) || !digest(light.sha256))
    throw Error('需要原模、装机模和主板测量记录')
  const boards: Record<string, Seats> = {}
  for (const [key, samples] of Object.entries(full.boards)) {
    const host = witness.boards[key]
    const slots: Seats['slots'] = {}
    for (const [name, a] of Object.entries(samples)) {
      const b = light.boards[key]?.[name]
      if (!b) continue
      if (!valid(a) || !valid(b) || Math.abs(a.nominal - b.nominal) > 0.0001 || !digest(host?.sha256))
        throw Error('两版插槽测量基准不一致 ' + key + '/' + name)
      const range = intersects(a.range, b.range)
      if (!pair(range)) throw Error('两版插槽的可触范围没有交集 ' + key + '/' + name)
      const windows = a.windows
        .flatMap((x) => b.windows.map((y) => intersects(intersects(x, y), range)))
        .filter(pair)
      const obstacles = new Set([...a.obstacles, ...b.obstacles])
      if (!windows.length) {
        for (const hit of [...(a.interference || []), ...(b.interference || [])])
          if (hit.id && hit.ranges?.some((v) => pair(v) && pair(intersects(v, range)))) obstacles.add(hit.id)
      }
      slots[name] = { nominal: a.nominal, range, windows, obstacles: [...obstacles] }
    }
    if (host && Object.keys(slots).length) boards[key] = { sha256: host.sha256, slots }
  }
  if (!Object.keys(boards).length) throw Error('没有双版共同复测的插槽')
  return { version: 1, sha256: full.sha256, fitSha256: light.sha256, boards }
}

export function bindGpuSeats(
  dir: string,
  info: Pick<GpuInfo, 'boardChecks'>,
  source: Buffer | (() => Buffer),
  fit?: Buffer,
) {
  const file = join(dir, 'pcie-seats.json')
  if (!existsSync(file)) return
  const check = readJSON<{
    version: number
    boards: Record<string, Seats>
    fitSha256: string
    sha256: string
  }>(file)
  if (
    check.version !== 1 ||
    !row(check.boards) ||
    !digest(check.fitSha256) ||
    check.sha256 !== sha256(typeof source === 'function' ? source() : source)
  )
    throw Error('显卡 GLB 或数据格式已变化，请重新量测 PCIe 安装深度')
  if (fit && check.fitSha256 !== sha256(gunzipSync(fit)))
    throw Error('显卡装机几何已变化，请重新量测 PCIe 安装深度')
  const checks: BoardChecks = {}
  for (const [key, host] of Object.entries(check.boards)) {
    if (!/^[a-z0-9._-]+@[a-zA-Z0-9.+_-]+$/.test(key) || !digest(host?.sha256) || !row(host.slots))
      throw Error('缺少插槽对应的主板版本或几何摘要 ' + key)
    const slots: BoardChecks[string] = {}
    checks[key] = slots
    for (const [id, data] of Object.entries(host.slots)) {
      if (!id.trim() || id === '__proto__' || !valid(data)) throw Error('插深记录不合法 ' + key + '/' + id)
      const { nominal, range, windows, obstacles } = data
      slots[id] = { boardSha256: host.sha256, nominal, range, windows, obstacles }
    }
  }
  info.boardChecks = checks
  return Object.values(checks).reduce((num, slots) => num + Object.keys(slots).length, 0)
}
