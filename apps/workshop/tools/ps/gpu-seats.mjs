// A card can be released after its host. Bind both surveyed card meshes
// and the exact board revision without repackaging the motherboard.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const row = v => v != null && typeof v === 'object' && !Array.isArray(v)
const pair = a => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite) && a[0] < a[1]
const intersects = (x, y) => [Math.max(x[0], y[0]), Math.min(x[1], y[1])]
function valid(v) {
  return row(v) && Number.isFinite(v.nominal) && pair(v.range) &&
    Array.isArray(v.windows) && v.windows.every(w => pair(w) && w[0] >= v.range[0] - 1e-5 && w[1] <= v.range[1] + 1e-5) &&
    Array.isArray(v.obstacles) && v.obstacles.every(x => typeof x === 'string' && x.length)
}

// A missing sample is unknown. An empty measured window means the slot
// is obstructed. Never combine two disjoint windows into one larger range.
export function pairedSeats(full, light, witness) {
  if (![full, light, witness].every(q => row(q?.boards)) || !digest(full.sha256) || !digest(light.sha256))
    throw Error('需要原模、装机模和主板测量记录')
  const boards = {}
  for (const [key, samples] of Object.entries(full.boards)) {
    const host = witness.boards[key]
    const slots = {}
    for (const [name, a] of Object.entries(samples)) {
      const b = light.boards[key]?.[name]
      if (!b) continue
      if (!valid(a) || !valid(b) || Math.abs(a.nominal - b.nominal) > 0.0001 || !digest(host?.sha256))
        throw Error('两版插槽测量基准不一致 ' + key + '/' + name)
      const range = intersects(a.range, b.range)
      if (!pair(range)) throw Error('两版插槽的可触范围没有交集 ' + key + '/' + name)
      const windows = a.windows.flatMap(x => b.windows.map(y => intersects(intersects(x, y), range))).filter(pair)
      const obstacles = new Set([...a.obstacles, ...b.obstacles])
      if (!windows.length) {
        for (const hit of [...(a.interference || []), ...(b.interference || [])])
          if (hit.id && hit.ranges?.some(v => pair(v) && pair(intersects(v, range)))) obstacles.add(hit.id)
      }
      slots[name] = { nominal: a.nominal, range, windows, obstacles: [...obstacles] }
    }
    if (Object.keys(slots).length) boards[key] = { sha256: host.sha256, slots }
  }
  if (!Object.keys(boards).length) throw Error('没有双版共同复测的插槽')
  return { version: 1, sha256: full.sha256, fitSha256: light.sha256, boards }
}

export function bindGpuSeats(dir, info, source, fit) {
  const file = join(dir, 'pcie-seats.json')
  if (!existsSync(file)) return
  const check = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  if (check.version !== 1 || !row(check.boards) || !digest(check.fitSha256) ||
      check.sha256 !== sha256(typeof source === 'function' ? source() : source))
    throw Error('显卡 GLB 或数据格式已变化，请重新量测 PCIe 安装深度')
  if (fit && check.fitSha256 !== sha256(gunzipSync(fit)))
    throw Error('显卡装机几何已变化，请重新量测 PCIe 安装深度')
  const checks = {}
  for (const [key, host] of Object.entries(check.boards)) {
    if (!/^[a-z0-9._-]+@[a-zA-Z0-9.+_-]+$/.test(key) || !digest(host?.sha256) || !row(host.slots))
      throw Error('缺少插槽对应的主板版本或几何摘要 ' + key)
    checks[key] = {}
    for (const [id, data] of Object.entries(host.slots)) {
      if (!id.trim() || id === '__proto__' || !valid(data)) throw Error('插深记录不合法 ' + key + '/' + id)
      const { nominal, range, windows, obstacles } = data
      checks[key][id] = { boardSha256: host.sha256, nominal, range, windows, obstacles }
    }
  }
  info.boardChecks = checks
  return Object.values(checks).reduce((num, slots) => num + Object.keys(slots).length, 0)
}
