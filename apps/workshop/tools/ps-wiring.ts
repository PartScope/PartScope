import { readJSON as get } from './ps/common.ts'
import type { StationProduct } from './ps/station.ts'
// Read-only reports. The private guide and ledger are never copied into bundles.
import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { coverage } from './ps/wiring.ts'
import { inspectChassis } from './ps/chassis.ts'
import { auditRoutingGuide } from './ps/routing-guide.ts'

function inspectStation(dir: string, guides?: string) {
  try {
    const product = get<StationProduct>(join(dir, 'product.json'))
    return auditRoutingGuide(dir, product, { guides })
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

    return { id: dir, ok: false, issues: [e.message], warnings: [] }
  }
}
function inspectAll(dir: string, guides?: string) {
  const items: ReturnType<typeof inspectStation>[] = []
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    if (!name.isDirectory()) continue
    const path = join(dir, name.name)
    if (!existsSync(join(path, 'chassis.json'))) {
      const product = join(path, 'product.json')
      if (!existsSync(product)) continue
      try {
        if (get<StationProduct>(product).category !== 'chassis') continue
      } catch {
        continue
      }
    }
    items.push(inspectStation(path, guides))
  }
  const passed = items.filter((item) => item.ok).length
  return { ok: items.length > 0 && passed === items.length, total: items.length, passed, items }
}
function printGuide(item: ReturnType<typeof inspectStation>, detail: boolean) {
  if (!('films' in item)) {
    console.log(item.id + ' · ' + item.issues.join(' / '))
    return
  }
  console.log(
    item.id +
      ' · ' +
      (item.ok ? '通过' : '待补') +
      ' · ' +
      (item.films || 0) +
      ' 个视频来源 · ' +
      (item.modes?.length || 0) +
      ' 种玩法 · ' +
      (item.counts?.observed || 0) +
      ' 条可见 · ' +
      (item.counts?.inferred || 0) +
      ' 条推定 · ' +
      (item.counts?.na || 0) +
      ' 类不适用',
  )
  for (const issue of item.issues) console.log('  × ' + issue)
  for (const warning of item.warnings) console.log('  · ' + warning)
  if (!detail) return
  for (const v of item.videos || []) console.log(v.kind + ' · ' + v.url + ' · ' + v.observed)
  for (const m of item.modes || []) console.log(m.name + ' · ' + m.tradeoff + ' · ' + m.check)
  for (const row of item.rows || [])
    console.log(
      row.key +
        ' · ' +
        ('na' in row ? '不适用 · ' + row.na : row.basis + ' · ' + row.via.join(' → ') + ' · ' + row.route),
    )
}
function main() {
  const { values: opt, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      guide: { type: 'boolean' },
      all: { type: 'boolean' },
      guides: { type: 'string' },
      json: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  })
  if (opt.help)
    return console.log(
      'ps-wiring.ts <工位目录> [--guide] [--guides <补录目录>] [--json]\nps-wiring.ts <工位总目录> --all [--guides <补录目录>] [--json]',
    )
  if (positionals.length > 1 || (opt.guide && opt.all))
    throw Error('请指定一个工位，或用 --all 指定工位总目录')
  const dir = resolve(positionals[0] || '.')
  if (opt.guide || opt.all || opt.guides) {
    const report = opt.all ? inspectAll(dir, opt.guides) : inspectStation(dir, opt.guides)
    if (opt.json) console.log(JSON.stringify(report, null, 2))
    else if ('items' in report) {
      for (const item of report.items) printGuide(item, false)
      console.log('机箱走线指南通过 ' + report.passed + ' / ' + report.total + ' 个工位')
    } else printGuide(report, true)
    if (!report.ok) process.exitCode = 1
    return
  }
  const ledger = get(join(dir, 'evidence/wiring.json'))
  const plan = existsSync(join(dir, 'chassis.json'))
    ? get<{ routing?: unknown }>(join(dir, 'chassis.json'))
    : null
  if (plan?.routing) {
    const { issues } = inspectChassis(plan, get<StationProduct>(join(dir, 'product.json')))
    if (issues.length) throw Error(issues.join('\n'))
  }
  const report = coverage(ledger, plan?.routing)
  if (opt.json) console.log(JSON.stringify(report, null, 2))
  else {
    console.log(
      '机箱走线 · ' +
        report.videos +
        ' 条视频 · ' +
        report.independent +
        ' 台可辨实装 · ' +
        report.shots +
        ' 个镜头 · ' +
        report.zones +
        ' 个区域 · ' +
        report.patterns +
        ' 条建议',
    )
    console.table(report.layouts)
    console.log('尚无公开建议的线种 · ' + (report.missing.join(' / ') || '无'))
  }
}
try {
  main()
} catch (caughtReason) {
  const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

  console.error(e.message)
  process.exitCode = 1
}
