const entries = (value: object): [string, unknown][] => Object.entries(value)
import type { Stats } from 'node:fs'
import type { StockPlacement, Revision } from '../../project-types.ts'
import type { SurveyIndex, SurveyPoint, SurveyData } from '../view-types.ts'
import type { MatingProfile } from './mate.ts'
interface SupplyData {
  proof: string
  bindings: { key: string; hash: string; role: string }[]
  custom: string[]
}
type RawPoint = Omit<SurveyPoint, 'mm'> & { mm?: SurveyPoint['mm'] }
interface RawSurvey {
  proof: string
  parts: RawPoint[]
  zones: RawPoint[]
  missing: string[]
}
type PacketBoard = MatingProfile & { id: string; engine: string; format: string }
type PacketFiles = Record<keyof typeof sizes, string>
// Host-side data reader. Paths are literals controlled by this module. Do
// not import any modules, libraries or scripts from the worker directory.
import type { Library } from '../../library.ts'
import { openSync, fstatSync, lstatSync, closeSync, readSync, realpathSync, constants } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { need, requireValue, sha, hash } from '../../util.ts'
import { validateBom } from '../../assembly.ts'
import { project } from '../../../lib/spatial.ts'
import { readHeader } from '../../glb.ts'
import { liveBytes } from '../../live.ts'
import { publicURL } from '../evidence/network.ts'
const text = (b: Buffer) => new TextDecoder('utf8', { fatal: true }).decode(b).trim()
const sizes = {
  'model.glb': 96,
  'bom.json': 16,
  'placements.json': 12,
  'board.json': 10,
  'zone-note.txt': 0.004,
}
const digest = z.string().regex(/^[\da-f]{64}$/)
const manifest = z.strictObject({
  format: z.literal('PartScope/panel/1'),
  id: z.enum(['edition-20', 'tachyon-ice']),
  proof: digest,
  rev: z.number().int().positive(),
  input: digest,
  survey: digest,
  supply: digest,
  files: z.strictObject(
    Object.fromEntries(Object.keys(sizes).map((k) => [k, digest])) as Record<
      keyof PacketFiles,
      typeof digest
    >,
  ),
})
const json = (bytes: Buffer, options = {}) => {
  const out: unknown = JSON.parse(text(bytes))
  scrub(out, options)
  return out
}
export function scrub(data: unknown, { publicText = false } = {}) {
  let items = 0
  function visit(p: unknown, depth: number) {
    need(depth < 38 && ++items <= 1200000, '静态数据层数或内容超出限额')
    if (typeof p === 'number') need(Number.isFinite(p), '数值超出可表示范围')
    if (typeof p === 'string') {
      if (publicText && /^https:\/\//i.test(p)) publicURL(p)
      else
        need(
          // oxlint-disable-next-line no-control-regex -- Reject unsafe control characters while keeping multiline text.
          !/[<]\s*(?:script|iframe|object|embed|link|style|svg|img)\b|(?:^|[\s"'])(?:javascript|file|vbscript):|data:\s*(?:text|application|image)\/|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/i.test(
            p,
          ),
          '静态数据包含活动内容或无效字符',
        )
    }
    if (p && typeof p === 'object')
      for (const [k, v] of entries(p)) {
        need(!['__proto__', 'prototype', 'constructor'].includes(k) && k.length < 512, '不支持该静态字段')
        visit(v, depth + 1)
      }
  }
  visit(data, 0)
}
function dir(path: string) {
  need(lstatSync(path).isDirectory() && realpathSync(path) === path, '独立车间路径不允许别名、链接或重定向')
  return path
}
// Use an already opened handle for the entire bounded read. Check identity
// before and after the transfer rather than following mutable links.
function read(root: string, name: string, limitMB = 16) {
  const file = join(root, name)
  const check = (s: Stats, reference?: Stats) =>
    requireValue(
      s.isFile() &&
        !s.isSymbolicLink() &&
        s.nlink === 1 &&
        s.size > 0 &&
        s.size <= limitMB * 1024 ** 2 &&
        (!reference ||
          (s.dev === reference.dev &&
            s.ino === reference.ino &&
            s.size === reference.size &&
            s.mtimeMs === reference.mtimeMs)),
      '文件非普通独立文件、超过限额或正在变化 ' + name,
    )
  const info = lstatSync(file)
  check(info)
  need(realpathSync(file) === file, '静态交付文件越界 ' + name)
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
  try {
    check(fstatSync(fd), info)
    const bytes = Buffer.alloc(info.size)
    let p = 0
    while (p < bytes.length)
      p += requireValue(readSync(fd, bytes, p, bytes.length - p, p), '交付文件被截断 ' + name)
    check(fstatSync(fd), info)
    check(lstatSync(file), info)
    need(realpathSync(file) === file, '交付文件路径变化 ' + name)
    return bytes
  } finally {
    closeSync(fd)
  }
}
export function packetAt(site: string, id: string) {
  const root = dir(resolve(site)),
    out = dir(join(root, 'panel'))
  need(['edition-20', 'tachyon-ice'].includes(id) && root === join(root, '..', id), '未登记的板卡车间')
  const sealed = manifest.parse(json(read(out, 'manifest.json', 0.03)))
  need(id === sealed.id, '交付清单不是本板型')
  const linked = (name: string, stamp: string) => {
    const bytes = read(root, name + '.json')
    need(sha(bytes) === stamp, '本轮资料不符 ' + name)
    return json(bytes)
  }
  const input = linked('cell-input', sealed.input) as {
    id: string
    rev: number
    proof: string
    identity: unknown
    planes: unknown
  }
  const cell = json(read(root, 'cell.json')) as { id: string; gate: string; source: string }
  const survey = linked('survey', sealed.survey) as RawSurvey
  const supply = linked('supply', sealed.supply) as SupplyData
  need(
    cell.id === id &&
      input.id === id &&
      input.rev === sealed.rev &&
      [cell.gate, input.proof, survey.proof, supply.proof].every((p) => p === sealed.proof),
    '车间或前序凭据不符',
  )
  const file = (name: keyof PacketFiles) => {
    const bytes = read(out, name, sizes[name])
    need(sha(bytes) === sealed.files[name], '静态文件与清单不符 ' + name)
    return bytes
  }
  const zoneNote = text(file('zone-note.txt'))
  need(zoneNote.length >= 12 && zoneNote.length <= 500, '缺少安装与禁放区说明或说明过长')
  scrub(zoneNote)
  const bom = validateBom(json(file('bom.json'), { publicText: true }))
  const entries = json(file('placements.json')) as StockPlacement[]
  need(
    Array.isArray(entries) &&
      entries.length > 0 &&
      entries.length <= 25000 &&
      entries.every((e) => e && typeof e === 'object' && typeof e.key === 'string' && e.key.includes('@')),
    '公共件清单须逐项明确版本',
  )
  const profile = file('board.json')
  const board = json(profile, { publicText: true }) as PacketBoard
  need(
    board.id === id && board.engine === 'glb' && board.format === 'PartScope/BoardUX/1',
    '缺少本板的 BoardUX 数据',
  )
  const bytes = file('model.glb')
  const { desc } = readHeader(bytes)
  scrub(desc)
  return { id, cell, input, sealed, bom, entries, zoneNote, board, profile, bytes, survey, supply }
}
function lock(lib: Library, id: string, name: 'survey', proof: string): SurveyData
function lock(lib: Library, id: string, name: 'supplies', proof: string): SupplyData
function lock(lib: Library, id: string, name: string, proof: string) {
  const lock = lib.cache('crew/' + id + '/' + name) as SurveyIndex | undefined
  need(lock?.gate === proof && lock?.digest, '缺少同版车间复核记录 ' + name)
  return lib.data(lock.digest)
}
const pointData = ({ parts, zones, proof, missing }: RawSurvey) => {
  const raw = ({ mm: _mm, ...q }: RawPoint) => q
  return { proof, parts: parts.map(raw), zones: zones.map(raw), missing }
}
export function attestPanel(
  lib: Library,
  state: Revision,
  packet: ReturnType<typeof packetAt>,
  proof?: string,
) {
  const { doc, rev, digest: version } = state
  const { id, sealed, input, cell, entries, survey, supply } = packet
  need(
    doc.category === 'board' && id === doc.id && !doc.sandbox && !doc.approval && !doc.factory,
    '仅允许无签核的实物主板工单',
  )
  need(
    proof && sealed.proof === proof && rev === sealed.rev && cell.source === version,
    '本轮依据、姿态或主库修订已变，请重建独立副本',
  )
  need(
    hash(input.identity) === hash(doc.identity) && hash(input.planes) === hash(doc.align),
    '源项目身份或正背面配准不符',
  )
  const seen = lock(lib, id, 'survey', proof),
    selected = lock(lib, id, 'supplies', proof)
  need(
    hash(pointData(seen)) === hash(pointData(survey)) && seen.parts.length >= 8 && seen.zones.length >= 2,
    '标注清单被修改或缺少实测点',
  )
  const ids = new Set<string>()
  for (const p of [...seen.parts, ...seen.zones]) {
    const a = doc.align[p.source],
      s = doc.sources.find((s) => s.id === p.source && !s.quarantine)
    need(
      s &&
        a &&
        s.width &&
        s.height &&
        s.hash === a.hash &&
        p.side === a.side &&
        !ids.has(p.id) &&
        p.px.every((v, i) => v >= 0 && v <= (i === 0 ? s.width! : s.height!)),
      '配准或点位失效 ' + p.id,
    )
    ids.add(p.id)
    const mm = project(a.H, p.px)
    need(
      mm.every(
        (v, i) =>
          Number.isFinite(v) &&
          Math.abs(v - p.mm[i]!) < 0.0001 &&
          v >= -1 &&
          v <= (i === 0 ? doc.identity.width : doc.identity.height) + 1,
      ),
      '配准位置变化 ' + p.id,
    )
  }
  need(
    ['front', 'back'].every((side) => seen.parts.some((p) => p.side === side)),
    '未证明实物双面位置',
  )
  need(hash(selected) === hash(supply) && selected.bindings.length > 0, '公共库匹配清单被修改或尚未核验')
  const locks = new Map(selected.bindings.map((p) => [p.key, p.hash]))
  // Existing projects can keep exactly their previous, vetted references.
  // Every new version must appear in the independently previewed supply.
  const prior = new Map(
    (doc.stock ? (lib.data(doc.stock.placements) as StockPlacement[]) : []).map((p) => [p.instance, p]),
  )
  const previous = new Map((doc.stock?.locks || []).map((p) => [p.key, p.model]))
  let used = 0
  for (const p of entries) {
    const old = prior.get(p.instance)
    if (!locks.has(p.key)) {
      need(
        old &&
          old.key === p.key &&
          old.owner === p.owner &&
          p.side === old.side &&
          (['x', 'y', 'z', 'angle'] as const).every((k) => Math.abs(p[k] - old[k]) < 0.00001),
        '新装配缺少库件预览 ' + p.key,
      )
      need(previous.get(p.key), '历史锁版本不存在')
    } else used++
  }
  need(used > 0, '交付未使用本轮预览的公共件')
  const frame = lib.cache(`render/live/2/${id}`)
  need(
    frame?.id === id &&
      frame.phase === 'ready' &&
      frame.rev === rev &&
      frame.base === (doc.model?.hash || '') &&
      frame.proof === proof &&
      frame.model?.hash === sealed.files['model.glb'],
    '需先送达本轮相同 GLB 的最终精度预览帧',
  )
  need(sha(liveBytes(lib, id, frame.model.hash)) === frame.model.hash, '中央预览存档已失效')
  const visible = new Map(frame.model.components.map((p) => [p.id, p]))
  const physical = packet.bom.parts.filter((p) => p.physical)
  need(
    physical.length === visible.size && visible.size === frame.model.components.length,
    '实物部件数量与最终预览不符',
  )
  for (const p of physical) {
    const v = visible.get(p.id)
    need(
      v &&
        v.side === p.side &&
        [...v.center, ...v.size].every((n, i) => Math.abs(n - [p.x, p.y, p.z, p.w, p.h, p.d][i]!) <= 0.01),
      '预览部件位置、面别或尺寸不符 ' + p.id,
    )
  }
  return { locks, previous, job: frame.job, seq: frame.seq, seen }
}
