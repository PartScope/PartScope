import { z } from 'zod'
import type { Identity } from './project-types.ts'
import type { Library } from './library.ts'
import { join, resolve } from 'node:path'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { root, safeId, need, now, uid, atomic, text } from './util.ts'
import { referencesFor } from './station-references.ts'
import { newProject } from './project.ts'

const path = resolve(root, 'products')
const team = z.looseObject({
  concurrency: z.number().int(),
  capacity: z.number().int().optional(),
  sessionAgents: z.number().int(),
  order: z.array(z.number()),
})
export const slotDefinition = z.looseObject({
  slot: z.number().int(),
  id: z.string(),
  job: z.string(),
  dir: z.string(),
  name: z.string(),
  sku: z.string(),
  category: z.string(),
  rev: z.number().int(),
  modelRev: z.number().int().optional(),
  frame: z.number(),
  focus: z.string(),
  visualReview: z.number().int().optional(),
})
export type StationSlot = z.output<typeof slotDefinition>
type SlotLocation = Pick<StationSlot, 'dir'>
const stateData = z.looseObject({
  state: z.string(),
  note: z.string(),
  agent: z.string().optional(),
  at: z.string().optional(),
  model: z.string().optional(),
  parts: z.number().optional(),
  frame: z.number().optional(),
  triangles: z.number().optional(),
  scope: z.string().optional(),
  catalog: z.string().optional(),
})
const noteContext = z.looseObject({ id: z.string(), point: z.array(z.number()).optional() })
const noteData = z.looseObject({
  id: z.string(),
  role: z.string(),
  body: z.string(),
  at: z.string(),
  image: z.string().optional(),
  readAt: z.string().optional(),
  nonce: z.string().optional(),
  context: noteContext.optional(),
})
const read = (file: string, fallback: unknown): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\ufeff/, ''))
  } catch (e) {
    if (
      (e != null && typeof e === 'object' && 'code' in e ? e.code : undefined) === 'ENOENT' &&
      fallback !== undefined
    )
      return fallback
    throw e
  }
}
const write = (file: string, data: unknown) => atomic(file, JSON.stringify(data, null, 2) + '\n')
export const slotConfig = () =>
  team.parse(read(join(path, 'team.json'), { concurrency: 10, sessionAgents: 3, order: [] }))
export const fixedSlots = () => slotDefinition.array().parse(read(join(path, 'slots.json'), []))
export const slotDir = (row: SlotLocation) => join(path, safeId(row.dir))
export function stateOf(row: SlotLocation) {
  return stateData.parse(
    read(join(slotDir(row), 'state.json'), { state: 'queued', note: '等待独立建模 Agent' }),
  )
}
export function mark(
  row: SlotLocation,
  state: string,
  note: string,
  extra: Partial<z.output<typeof stateData>> = {},
) {
  need(
    ['queued', 'assigned', 'building', 'proof', 'staged', 'review', 'changes', 'released', 'paused'].includes(
      state,
    ),
    '不支持的工位状态',
  )
  const file = join(slotDir(row), 'state.json')
  const prev = stateOf(row)
  const next = { ...prev, ...extra, state, note, at: now() }
  if (state === 'queued') delete next.agent
  write(file, next)
  return next
}
export function addSlot(
  lib: Library,
  {
    id,
    category,
    slug,
    identity,
    focus,
  }: {
    id: string
    category: string
    slug: string
    identity: Partial<Identity> & { name: string }
    focus: string
  },
) {
  const cfg = slotConfig(),
    rows = fixedSlots()
  safeId(id)
  safeId(slug)
  need(!rows.some((s) => s.id === id), '已有相同产品')
  // A fixed station retains its history after publication. The number of
  // reserved workspaces is independent of simultaneous build processes.
  const capacity = cfg.capacity ?? cfg.concurrency
  need(Number.isSafeInteger(capacity) && rows.length < capacity, '当前固定工位已满')
  const slot = Array.from({ length: capacity }, (_, i) => i + 1).find((i) => !rows.some((s) => s.slot === i))
  need(slot, '当前固定工位已满')
  const dir = String(slot).padStart(2, '0') + '-' + slug
  if (!lib.head(id)) newProject(lib, { id, category, identity })
  const { doc, rev } = lib.read(id)
  need(doc.category === category && doc.identity.name === identity.name, '项目编号已被占用')
  const row: StationSlot = {
    slot,
    id,
    visualReview: 1,
    job: uid('skill'),
    dir,
    name: doc.identity.name,
    sku: doc.identity.sku,
    category,
    rev,
    frame: 0,
    focus,
  }
  mark(row, 'queued', '已入固定工位，等待独立建模 Agent')
  write(join(path, 'slots.json'), [...rows, row])
  return row
}
const modified = (file: string) => {
  try {
    return statSync(file).mtimeMs
  } catch {
    return 0
  }
}
export function workbenchSnapshot(lib: Library) {
  const conf = slotConfig()
  const slots = fixedSlots().flatMap((row) => {
    if (!lib.head(row.id)) return []
    const s = stateOf(row),
      dir = slotDir(row)
    const stamp = (file: string) => modified(join(dir, file))
    const program = stamp('build.ts') || stamp('build.mjs'),
      asset = stamp('product.glb'),
      plan = stamp('plan.md'),
      proof = stamp('proof/sheet.jpg'),
      comparison = stamp('proof/compare.jpg')
    const time = Math.max(program, asset, plan, proof, stamp('messages.json'), Date.parse(s.at || '') || 0)
    const latest = lib.db
      .prepare(
        "SELECT rev, json_array_length(content,'$.sources') n FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1",
      )
      .get(row.id)
    need(typeof latest?.rev === 'number' && typeof latest.n === 'number', '项目修订不存在', 404)
    const pending = ['assigned', 'building', 'proof'].includes(s.state)
    const phase = s.state === 'proof' && asset > proof && program ? 'building' : s.state
    return [
      {
        ...row,
        ...s,
        state: phase,
        active: pending,
        rev: latest.rev,
        references: latest.n,
        supplement: referencesFor(lib, row.id, latest.rev).length,
        plan: !!plan,
        program: !!program,
        asset: !!asset,
        proof: !!proof && proof >= asset,
        comparison: !!comparison && comparison >= asset,
        at: time ? new Date(time).toISOString() : null,
        rank: conf.order.indexOf(row.slot) + 1,
      },
    ]
  })
  return {
    ...conf,
    slots,
    active: slots.filter((s) => s.active).length,
    queued: slots.filter((s) => s.state === 'queued').length,
  }
}
export function proofFile(id: string, what: string) {
  const row = fixedSlots().find((s) => s.id === id)
  need(row && ['sheet', 'compare'].includes(what), '无对应工位或图片', 404)
  const file = join(slotDir(row), 'proof', what + '.jpg')
  need(existsSync(file), '尚未生成预览', 404)
  return file
}
export function assigned(lib: Library, id: string) {
  const row = fixedSlots().find((s) => s.id === id || s.job === id)
  need(row && lib.head(row.id), '找不到固定工位', 404)
  return row
}
// Only the live signal may reuse an earlier snapshot. Mutations and exports
// still require a fresh, valid roster from fixedSlots().
export function watchDeskVersion(
  version = deskVersion,
  warn: (message: string, code?: unknown) => void = console.warn,
) {
  let previous = '',
    waiting = false
  return () => {
    try {
      previous = version()
      waiting = false
    } catch (error) {
      if (!waiting)
        warn(
          '工位清单暂时不可用，保留上次预览，稍后重试。',
          (error != null && typeof error === 'object' && 'code' in error ? error.code : undefined) ||
            (error instanceof Error ? error.name : undefined),
        )
      waiting = true
    }
    return previous
  }
}
export function deskVersion() {
  return fixedSlots()
    .map((row) =>
      [
        'state.json',
        'messages.json',
        'plan.md',
        'build.ts',
        'build.mjs',
        'product.glb',
        'proof/sheet.jpg',
        'proof/compare.jpg',
      ]
        .map((p) => modified(join(slotDir(row), p)))
        .join('.'),
    )
    .join('|')
}
export const messages = (row: SlotLocation) =>
  noteData.array().parse(read(join(slotDir(row), 'messages.json'), []))
export function addNote(
  row: SlotLocation & { id: string },
  role: string,
  body: unknown,
  image?: Buffer,
  input: unknown = {},
) {
  const { context, nonce } = noteData.pick({ context: true, nonce: true }).parse(input)
  const dir = slotDir(row),
    message = text(body || '', '工位留言', 8000)
  need(message || image, '请输入文字或粘贴图片')
  if (nonce) {
    need(typeof nonce === 'string' && /^[0-9a-f-]{24,48}$/i.test(nonce), '反馈编号异常')
    const known = messages(row).find((n) => n.nonce === nonce && n.role === role)
    if (known) return known
  }
  if (context) {
    need(context.id === row.id && JSON.stringify(context).length <= 4096, '反馈工位与预览不符')
    if (context.point)
      need(
        Array.isArray(context.point) &&
          context.point.length === 2 &&
          context.point.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
        '标记点超出截图范围',
      )
  }
  const id = uid('note')
  if (image) atomic(join(dir, 'feedback', id + '.png'), image)
  const note = {
    id,
    role,
    body: message,
    at: now(),
    nonce,
    context,
    image: image ? 'feedback/' + id + '.png' : undefined,
  }
  write(join(dir, 'messages.json'), [...messages(row), note])
  return note
}
export function noteImage(row: SlotLocation, id: string) {
  const n = messages(row).find((n) => n.id === id && n.image)
  need(n && /^note-[a-f0-9]+$/.test(id), '未找到附图', 404)
  return readFileSync(join(slotDir(row), 'feedback', id + '.png'))
}
export function details(row: SlotLocation) {
  const dir = slotDir(row)
  const note = (name: string) => {
    const path = join(dir, name + '.md')
    return existsSync(path) ? readFileSync(path, 'utf8').slice(0, 14000) : ''
  }
  return { plan: note('plan'), review: note('review'), messages: messages(row) }
}
