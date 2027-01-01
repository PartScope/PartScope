import type { StationSlot } from './ps/station.ts'
interface BatchResult {
  slot: number
  skipped?: string
  error?: string
  ms?: number
  code?: number | null
  log?: string
}
interface Reuse {
  command: string
  fans?: [string, string, string | null, number | undefined, number | undefined][]
  warning?: string
}
import { resolve, join } from 'node:path'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { atomic, now } from '../engine/util.ts'
import {
  assigned,
  workbenchSnapshot,
  slotConfig,
  slotDir,
  stateOf,
  mark,
  messages,
  addNote,
  addSlot,
} from '../engine/skill-slots.ts'
import { root, args, library, getSlot, run, output, writeJSON, readJSON } from './ps/common.ts'
import { inspectModel, readHeader } from '../engine/glb.ts'

const help =
  'ps-slots [list | add job.json | status SLOT STATE --note TEXT [--agent NAME] | inbox SLOT [--read] | reply SLOT --note TEXT | batch inventory|check|build|render [--slots 1,2,3] [--limit N]]'
const actions = ['inventory', 'check', 'build', 'render']
async function child(row: Pick<StationSlot, 'dir' | 'slot'>, action: string): Promise<BatchResult> {
  const dir = slotDir(row),
    product = join(dir, 'product.json'),
    file = join(dir, existsSync(join(dir, 'build.ts')) ? 'build.ts' : 'build.mjs')
  const cmd =
    action === 'inventory'
      ? [resolve(root, 'tools/ps-slots.ts'), 'inventory', String(row.slot)]
      : action === 'build'
        ? [file]
        : [
            resolve(root, 'tools/ps-' + (action === 'check' ? 'publish' : 'render') + '.ts'),
            product,
            action === 'check' ? '--check' : '--quiet',
          ]
  if (action !== 'inventory' && !existsSync(action === 'build' ? file : product))
    return { slot: row.slot, skipped: '尚无对应脚本或模型' }
  const started = Date.now()
  return new Promise((done) => {
    const c = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', ...cmd], {
      cwd: root,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let log = ''
    const append = (s: string) => {
      log = (log + s).slice(-12000)
    }
    c.stdout.setEncoding('utf8').on('data', append)
    c.stderr.setEncoding('utf8').on('data', append)
    c.on('error', (e) => done({ slot: row.slot, error: e.message }))
    c.on('close', (code) =>
      done({ slot: row.slot, ms: Date.now() - started, code, log: log.trim().slice(-720) }),
    )
  })
}
await run(async () => {
  const [[op = 'list', target, key], o] = args('note agent slots limit out', 'read')
  if (o.help) return console.log(help)
  const lib = library()
  try {
    if (op === 'add' && target) return output(addSlot(lib, readJSON(resolve(target))))
    if (op === 'list') {
      const data = workbenchSnapshot(lib)
      return output({
        ...data,
        slots: data.slots.map(({ slot, name, state, at, references, frame, agent }) => ({
          slot,
          name,
          state,
          at,
          references,
          frame,
          agent,
        })),
      })
    }
    if (!target) throw Error(help)
    if (op === 'batch') {
      if (!actions.includes(target)) throw Error(help)
      const selected = o.slots?.split(',').map(Number)
      const work = workbenchSnapshot(lib).slots.filter((s) => !selected || selected.includes(s.slot)),
        results: BatchResult[] = []
      const cap = slotConfig().concurrency,
        n = Number(o.limit || cap)
      if (!Number.isInteger(n) || n < 1 || n > cap) throw Error('本批并发可设 1 至 ' + cap)
      const peak = Math.min(n, work.length),
        at = now()
      await Promise.all(
        Array.from({ length: peak }, async () => {
          for (let item = work.shift(); item; item = work.shift()) results.push(await child(item, target))
        }),
      )
      results.sort((a, b) => a.slot - b.slot)
      if (o.out) writeJSON(o.out, { at, peak, action: target, results })
      output({ at, peak, results: results.map(({ log: _log, ...q }) => q) })
      if (results.some((q) => q.error || q.code)) process.exitCode = 1
      return
    }
    const row = assigned(lib, getSlot(target).id),
      dir = slotDir(row)
    if (op === 'inventory') {
      const { doc, rev } = lib.read(row.id),
        path = join(dir, 'input/baseline.glb')
      const result = {
        slot: row.slot,
        id: row.id,
        rev,
        sources: doc.sources.length,
        readable: doc.sources.filter((s) => lib.present(s.hash)).length,
        photos: doc.sources.filter((s) => s.format === 'image').length,
        facts: doc.facts.length,
        registered: Object.keys(doc.align || {}).length,
      }
      if (result.readable !== result.sources) throw Error('归档缺件')
      if (existsSync(path)) {
        const bytes = readFileSync(path),
          m = await inspectModel(bytes),
          nodes = readHeader(bytes).desc.nodes || []
        Object.assign(result, {
          parts: nodes.filter((n) => n.extras?.partscopeId).length,
          proxies: nodes.filter((n) => n.extras?.preview === 'estimated' || n.extras?.estimated).length,
          mm: m.size,
          triangles: m.triangles,
          missingNormals: m.normalMissing,
          missingPBR: m.noPBR,
        })
      }
      writeJSON(join(dir, 'inventory-report.json'), result)
      return output(result)
    }
    if (op === 'status') {
      if (!o.note) throw Error('请用 --note 说明变化')
      if (!key || !['queued', 'assigned', 'building', 'proof', 'review', 'changes', 'paused'].includes(key))
        throw Error('正式结论由发布工具写入')
      if (['assigned', 'building', 'proof'].includes(key)) {
        const active = workbenchSnapshot(lib).slots.filter((r) => r.active && r.slot !== row.slot)
        if (active.length >= slotConfig().sessionAgents) throw Error('当前会话没有空余的独立 Agent')
      }
      return output(mark(row, key, o.note, o.agent ? { agent: o.agent } : {}))
    }
    if (op === 'reply') return output(addNote(row, 'agent', o.note))
    if (op === 'inbox') {
      const content = messages(row)
      if (o.read && content.some((m) => m.role === 'user' && !m.readAt)) {
        const next = content.map((m) => (m.role === 'user' && !m.readAt ? { ...m, readAt: now() } : m))
        atomic(join(dir, 'messages.json'), JSON.stringify(next, null, 2) + '\n')
      }
      const reuse: Reuse = { command: 'node tools/ps-products.ts <series> <sku> --hash' }
      try {
        if (['chassis', 'psu', 'gpu', 'cooler', 'fan'].includes(row.category)) {
          const { searchProducts } = await import('./ps-products.ts')
          reuse.fans = searchProducts([], { category: 'fan' })
            .filter((p) => p.id !== row.id && p.geometry)
            .map((p) => [p.source, p.id, p.version, p.diameter, p.thickness])
        }
      } catch (caughtReason) {
        const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
        reuse.warning = String(e.message)
      }
      return output({ dir, state: stateOf(row), messages: content, reuse })
    }
    throw Error(help)
  } finally {
    lib.close()
  }
})
