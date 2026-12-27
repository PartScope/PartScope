// Refresh the installed coolers' registered triangle-contact surveys only.
// Run under Node >=24.14 at the project root, from an installed workstation.
// This emits scratch candidates. It never publishes or switches packages.
// node tools/migrate/resurvey-coolers.mjs --out ../../work/gold/cooler-survey
// Optional: --id <one-cooler> --root <library> --examples <JSON array of build configurations>
// Additional examples supply missing registered pairs. Their CPU and mount
// are never inferred from a chipset or from a different sample.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync, backup } from 'node:sqlite'
import { join, resolve, dirname, relative, isAbsolute, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { ModelStore, libraryRoot, projectRoot, projectLinks, inside } from '@partscope/store'
import { inventory, availablePlans } from '@partscope/fit/inventory'
import { evaluate, sanitize } from '@partscope/fit/selection'
import { rotorTrials } from './fan-trials.mjs'
import { coolerSurvey } from '../../apps/workshop/tools/ps/cooler-survey.mjs'

const digest = (b) => createHash('sha256').update(b).digest('hex')
const json = (v) => Buffer.from(JSON.stringify(v, null, 2) + '\n')
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'))
const unversion = (k) => k?.split('@')[0]
const pair = (s) => unversion(s.board) + ' / ' + unversion(s.chassis)
const splitStudies = (root) => [root, ...(root.variants || [])]
const workshops = join(projectRoot, 'apps/workshop/products')
const key = (p) => p.id + '@' + p._bundle.version
const within = (base, entry) => {
  const r = relative(base, entry)
  return !isAbsolute(r) && r !== '..' && !r.startsWith('..' + sep)
}

// ModelStore initializes its SQLite database, so construct it over an ephemeral
// backup only. Pinned model and viewer files are read from the source library.
async function snapshot(root) {
  const db = new DatabaseSync(join(root, 'index.sqlite'), { readOnly: true })
  const prefix = resolve(tmpdir(), 'ps-cooler-survey-')
  const scratch = mkdtempSync(prefix)
  let isolated
  try {
    await backup(db, join(scratch, 'index.sqlite'))
    isolated = new ModelStore(scratch)
    const catalog = isolated.catalog()
    const manifests = new Map(catalog.products.map((p) => [p.id, isolated.files(p.id, p._bundle.version)]))
    return { root, revision: catalog.revision, catalog: () => catalog, manifests }
  } finally {
    db.close()
    isolated?.close()
    assert.ok(
      dirname(scratch) === dirname(prefix) && scratch.startsWith(prefix) && scratch.length > prefix.length,
    )
    rmSync(scratch, { recursive: true, force: true })
  }
}
function reader(store) {
  const inspected = new Map()
  function raw(id, name) {
    const m = store.manifests.get(id)
    assert.ok(m, 'Model unavailable ' + id)
    const rec = m.files.find((f) => f.path === name)
    assert.ok(rec, 'Missing manifest entry ' + id + ' / ' + name)
    const path = inside(store.root, join(m.scope, m.category, m.id, m.version, name))
    const bytes = readFileSync(path)
    assert.equal(bytes.length, rec.bytes, 'Unexpected file size ' + path)
    const stamp = {
      id: m.id,
      version: m.version,
      category: m.category,
      file: name,
      bytes: bytes.length,
      sha256: digest(bytes),
    }
    const label = id + '/' + name
    if (inspected.has(label)) assert.deepEqual(stamp, inspected.get(label))
    inspected.set(label, stamp)
    return bytes
  }
  function read(url) {
    const hit = /^\.\/models\/([^/]+)\/([^/]+)\/(.+)$/.exec(url)
    assert.ok(hit, 'A versioned installed model URL is required')
    const [, id, version, file] = hit
    const m = store.manifests.get(id)
    assert.equal(m?.version, version, 'Unexpected version ' + url)
    const bytes = raw(id, file)
    if (!file.endsWith('.json')) return bytes
    return Buffer.from(
      JSON.stringify(projectLinks(JSON.parse(bytes), m, m.scope === 'local' || file.startsWith('private/'))),
    )
  }
  return { raw, read, inspected }
}
function extraExamples(id) {
  const all = []
  for (const d of readdirSync(workshops, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    const product = join(workshops, d.name, 'product.json'),
      rig = join(workshops, d.name, 'rig.json')
    if (!existsSync(product) || !existsSync(rig)) continue
    let meta
    try {
      meta = readJson(product)
    } catch {
      continue
    }
    if (meta.category !== 'cooler' || meta.id !== id) continue
    for (const example of readJson(rig).surveyExamples || [])
      all.push({ source: d.name + '/rig.json', example })
  }
  return all
}
function samplesFor(cooler, extra) {
  const base = cooler.rig?.example
  assert.ok(base?.board && base.cooler === cooler.id, 'Missing original cooling configuration ' + cooler.id)
  const candidates = [{ source: 'assembly.json', example: base }, ...extraExamples(cooler.id)]
  const installed = splitStudies(cooler.coolerSurvey)
  const members = installed.map((s) => pair(s))
  assert.equal(new Set(members).size, members.length, 'Duplicate board and chassis pair')
  return installed.map((previous) => {
    const matches = ({ example: e }) => e.cooler === cooler.id && pair(e) === pair(previous)
    const supplied = extra.map((example) => ({ source: '--examples', example })).filter(matches)
    const found = supplied.length ? supplied : candidates.filter(matches)
    assert.equal(
      found.length,
      1,
      'Registered configuration must be unique: ' + pair(previous) + ' / ' + cooler.id + ' (use --examples)',
    )
    const { source, example: cfg } = found[0]
    const example = sanitize(cfg)
    assert.ok(example.cpu && example.chassis && example.board && example.cooler === cooler.id)
    return { source, example, previous }
  })
}
async function measure(store, cooler, extra = []) {
  const { read, inspected, raw } = reader(store)
  const listing = store.catalog().products
  const entry = { ...cooler }
  delete entry.coolerSurvey
  const rig = cooler.rig,
    bytes = read(cooler.modelUrl)
  const m = store.manifests.get(cooler.id)
  const catalogBytes = raw(m.id, m.entries.catalog),
    original = JSON.parse(catalogBytes)
  assert.deepEqual(original.coolerSurvey, cooler.coolerSurvey)
  const samples = samplesFor(cooler, extra),
    studies = []
  for (const { example, previous, source } of samples) {
    for (const role of ['board', 'chassis', 'cpu', 'memory', 'psu']) {
      if (!example[role]) continue
      const part = listing.find((p) => p.id === example[role])
      assert.ok(part, 'Missing active ' + role + ' ' + example[role])
      const profile = store.manifests.get(part.id)
      if (profile.entries.assembly) raw(part.id, profile.entries.assembly)
    }
    if (previous.mounts?.psu) assert.equal(example.psu, unversion(previous.mounts.psu))
    console.log(cooler.id, pair(previous), example.cpu, source)
    const measured = await coolerSurvey(store, entry, { ...rig, example }, bytes, read)
    assert.ok(measured, 'No supported registered poses: ' + pair(previous))
    assert.equal(pair(measured), pair(previous))
    assert.equal(measured.board, key(listing.find((p) => p.id === example.board)))
    assert.equal(measured.chassis, key(listing.find((p) => p.id === example.chassis)))
    studies.push(measured)
  }
  const [first, ...variants] = studies
  if (variants.length) first.variants = variants
  const trials = await rotorTrials(store.root, cooler, bytes)
  if (trials) first.rotorTrials = trials
  const survey = JSON.parse(JSON.stringify(first))
  const product = { ...original, coolerSurvey: survey }
  return {
    id: cooler.id,
    version: m.version,
    source: [m.scope, m.category, m.id, m.version].join('/'),
    inputSha: digest(catalogBytes),
    sha256: digest(json(product)),
    modelSha256: digest(bytes),
    product,
    original,
    survey,
    files: [...inspected.values()],
    samples: samples.map(({ source, example }) => ({ source, example })),
  }
}
function layout(study) {
  const groups = Object.entries({ [study.defaultInsert || 'standard']: study.runs, ...study.byInsert })
  const rows = []
  for (const [insert, runs] of groups) {
    for (const [turn, r] of Object.entries(runs)) {
      const modules = [r.dimms, ...(r.dimmSets || [])].filter(Boolean).flatMap((d) =>
        Object.entries(d.slots).map(([slot, q]) => ({
          memory: d.model,
          slot,
          gap: q.gap,
          host: q.host,
          part: q.part,
        })),
      )
      const walls = [['base', r.chassis], ...Object.entries(r.rear || {})].map(([rear, hits]) => ({
        rear,
        hits: hits.map((p) => p.host + '/' + p.part),
      }))
      rows.push({
        insert,
        turn: Number(turn),
        degrees: Number(turn) * 90,
        offset: r.offset,
        bracketRemoved: r.bracketRemoved,
        baseContacts: r.board.map((p) => p.host + '/' + p.part),
        mating: (r.mating || []).map((p) => p.host + '/' + p.part),
        extensionHits: r.extension.map((p) => p.host + '/' + p.part),
        extensionGap: r.extensionGap,
        modules,
        walls,
      })
    }
  }
  const positions = study.mounts?.samples || []
  return { board: study.board, chassis: study.chassis, power: study.mounts?.psu, rows, positions }
}
function diff(before, after) {
  const dimensions = [],
    versions = []
  function visit(a, b, path) {
    if (a === b) return
    if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) visit(a[k], b[k], path + '/' + k)
    } else {
      const edition =
        typeof a === 'string' &&
        typeof b === 'string' &&
        a.includes('@') &&
        unversion(a) === unversion(b) &&
        /\/(model|board|chassis|psu)$/.test(path)
      ;(edition ? versions : dimensions).push({ path, before: a ?? null, after: b ?? null })
    }
  }
  visit(before, after, '')
  return { versions, dimensions }
}
function coverage(root) {
  const keys = []
  for (const s of splitStudies(root)) {
    const q = layout(s)
    for (const r of q.rows) {
      const key = pair(s) + '/' + r.insert + '/' + r.turn
      keys.push(key)
      for (const wall of r.walls) keys.push(key + '/rear/' + wall.rear)
      for (const mod of r.modules) keys.push(key + '/memory/' + unversion(mod.memory) + '/' + mod.slot)
    }
    for (const p of q.positions)
      keys.push(pair(s) + '/cooling/' + unversion(q.power) + '/' + p.mount + '/' + p.rail + '/' + p.flip)
  }
  return new Set(keys)
}
function summary(result) {
  const { fit, counts, unplaced, missing } = result
  return {
    bad: counts.bad,
    unplaced: [...unplaced],
    missing,
    turn: fit.coolerTurn,
    cardGap: fit.extension?.coolerGap,
    psuGap: fit.case?.psuGap,
    radiatorGap: fit.case?.radiatorGap?.gap,
    intersections: (fit.intersections || []).map((p) => p.host + '/' + p.part),
  }
}
function evaluateDemos(products, candidates) {
  const ids = new Set(candidates.map((p) => p.id))
  const original = inventory(products)
  const updated = inventory(
    products.map((p) => {
      const row = candidates.find((c) => p.id === c.id)
      return row ? { ...p, coolerSurvey: row.survey } : p
    }),
  )
  const plans = availablePlans(updated).filter((q) => ids.has(q.config.cooler))
  return plans.map((p) => ({
    name: p.name,
    cooler: p.config.cooler,
    config: p.config,
    before: summary(evaluate(original, p.config)),
    after: summary(evaluate(updated, p.config)),
  }))
}
function inspectCandidate(data) {
  const { id, version, source, inputSha, sha256, modelSha256, files, samples, original, survey, product } =
    data
  const { coolerSurvey: old, ...left } = original,
    { coolerSurvey: current, ...right } = product
  assert.deepEqual(left, right)
  const from = coverage(old),
    to = coverage(current)
  const removed = [...from].filter((key) => !to.has(key)),
    added = [...to].filter((key) => !from.has(key))
  const delta = diff(old, current)
  const oldPairs = splitStudies(old).map(layout),
    pairs = splitStudies(survey).map(layout)
  const poses = pairs.flatMap((p) => p.rows).length
  const mountCount = pairs.flatMap((p) => p.positions).length
  const changed = delta.dimensions.length + delta.versions.length > 0
  const note = changed
    ? '按当前已启用的主板、机箱、内存与电源版本复测 ' +
      pairs.length +
      ' 组装配、' +
      poses +
      ' 种散热器姿态' +
      (mountCount ? '及 ' + mountCount + ' 组冷排与电源挂位' : '') +
      '。散热器模型和安装参数保持不变。'
    : '现有装配见证与复测结果一致，无需更新。'
  return {
    id,
    version,
    source,
    inputSha,
    sha256,
    modelSha256,
    note,
    changed,
    poses,
    mountCount,
    removed,
    added,
    delta,
    files,
    samples,
    oldPairs,
    pairs,
  }
}
function markdown(result) {
  const rows = [
    '# 散热器实模交线复测',
    '',
    '当前启用库快照为 ' +
      result.revision +
      '。按已登记的主板、机箱、CPU 及挂位清单计算，只读取完整 GLB。以下距离均为毫米。交线是三角面相交的位置，不能据此认定穿透深度或装配公差。',
    '',
    '| 散热器 | 配对 | 姿态 | 冷排与电源挂位 | 版本字段变化 | 其他字段变化 | 失去的挂位或槽位 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const c of result.items)
    rows.push(
      '| ' +
        [
          c.id,
          c.pairs.length,
          c.poses,
          c.mountCount,
          c.delta.versions.length,
          c.delta.dimensions.length,
          c.removed.length,
        ].join(' | ') +
        ' |',
    )
  rows.push(
    '',
    '## 装机台清单复核',
    '',
    '| 清单 | 原交线 | 复测交线 | 扩展卡间距 | 电源间距 | 冷排间距 | 未放置 |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: |',
  )
  for (const p of result.demos) {
    const after = p.after
    rows.push(
      '| ' +
        [
          p.name,
          p.before.intersections.join('、') || '无',
          after.intersections.join('、') || '无',
          after.cardGap ?? '—',
          after.psuGap ?? '—',
          after.radiatorGap ?? '—',
          after.unplaced.length,
        ].join(' | ') +
        ' |',
    )
  }
  for (const c of result.items) {
    rows.push(
      '',
      '## ' + c.id + ' @ ' + c.version,
      '',
      c.note,
      '',
      '输入主模型 SHA-256　`' + c.modelSha256 + '`',
      '',
    )
    const versions = [...new Set(c.delta.versions.map((q) => '`' + q.before + '` → `' + q.after + '`'))]
    rows.push(...versions.map((v) => '- ' + v), '')
    for (const p of c.pairs) {
      rows.push(
        '### ' + p.board + ' × ' + p.chassis,
        '',
        '| 插件 | 转角 | 主板交线 | 扩展卡交线 | 扩展卡间距 | 机箱交线数 | 内存槽位间距 |',
        '| --- | ---: | ---: | ---: | ---: | --- | --- |',
      )
      for (const row of p.rows)
        rows.push(
          '| ' +
            [
              row.insert,
              row.degrees + '°',
              row.baseContacts.length,
              row.extensionHits.length,
              row.extensionGap ?? '—',
              row.walls.map((w) => w.rear + ' ' + w.hits.length).join('、'),
              row.modules.map((m) => m.slot + ' ' + m.gap).join('、') || '—',
            ].join(' | ') +
            ' |',
        )
      if (p.positions.length) {
        rows.push(
          '',
          '电源 `' + p.power + '`',
          '',
          '| 挂位 | 冷排座 | 方向 | 滑移 | 最近间隙 | 最近部件 |',
          '| --- | --- | --- | ---: | ---: | --- |',
        )
        for (const m of p.positions)
          rows.push(
            '| ' +
              [m.mount, m.rail, m.flip ? '反向' : '正向', m.slide, m.gap, m.host + ' / ' + m.part].join(
                ' | ',
              ) +
              ' |',
          )
      }
      rows.push('')
    }
    if (c.removed.length)
      rows.push('请复核未再测得的版本组合。', '', ...c.removed.map((k) => '- `' + k + '`'), '')
  }
  rows.push(
    '报告目录内每款散热器保留完整的散热器配对记录、输入文件哈希及逐字段差异。候选 product.json 仅替换 coolerSurvey 字段。',
  )
  return rows.join('\n') + '\n'
}

export async function resurvey({ root = libraryRoot(), id, examples = [], out }) {
  assert.ok(out, 'Specify a new --out <scratch directory>')
  const library = resolve(root),
    dest = resolve(out)
  for (const folder of [library, ...['apps', 'packages', 'tools'].map((s) => join(projectRoot, s))]) {
    assert.ok(!within(folder, dest), 'Choose a scratch destination outside model and source directories')
  }
  assert.ok(!existsSync(dest), 'Use a fresh --out directory')
  const store = await snapshot(library)
  const products = store.catalog().products
  const coolers = products.filter((p) => p.type === 8 && p.coolerSurvey && (!id || p.id === id))
  assert.ok(coolers.length, 'No registered CPU cooler surveys')
  const measured = []
  for (const p of coolers) measured.push(await measure(store, p, examples))
  const items = measured.map(inspectCandidate)
  const demos = evaluateDemos(products, measured)
  const final = await snapshot(library)
  const dependencyIds = new Set(items.flatMap((item) => item.files.map((f) => f.id)))
  // A new electrical-class match could add a DIMM study even if all of the
  // original DIMM versions still exist. Recheck the complete active set.
  for (const current of [store, final])
    for (const m of current.manifests.values()) if (m.category === 'ram') dependencyIds.add(m.id)
  for (const k of dependencyIds) {
    assert.equal(
      store.manifests.get(k)?.version,
      final.manifests.get(k)?.version,
      'An input changed during measurement: ' + k + '. Run again after installation settles.',
    )
  }
  const result = { revision: store.revision, checkedRevision: final.revision, units: 'mm', items, demos }
  mkdirSync(dest, { recursive: true })
  for (const [i, m] of measured.entries()) {
    const dir = join(dest, m.id)
    mkdirSync(dir)
    writeFileSync(join(dir, 'coolerSurvey.json'), json(m.survey), { flag: 'wx' })
    writeFileSync(join(dir, 'product.json'), json(m.product), { flag: 'wx' })
    writeFileSync(join(dir, 'checks.json'), json(items[i]), { flag: 'wx' })
  }
  writeFileSync(join(dest, 'report.json'), json(result), { flag: 'wx' })
  writeFileSync(join(dest, 'report.md'), markdown(result), { flag: 'wx' })
  for (const c of items)
    console.log(
      c.id,
      c.version,
      c.pairs.length + ' pairs',
      c.poses + ' poses',
      c.mountCount + ' rail measurements',
      c.delta.versions.length + ' version changes',
      c.delta.dimensions.length + ' other changes',
      c.removed.length + ' missing cases',
    )
  for (const d of demos)
    console.log(
      d.name,
      d.cooler,
      'bad',
      d.after.bad,
      'unplaced',
      d.after.unplaced.length,
      'intersections',
      d.after.intersections.join(' '),
    )
  if (
    items.some((c) => c.removed.length) ||
    demos.some(
      (p) =>
        p.after.bad > p.before.bad ||
        p.after.unplaced.length > p.before.unplaced.length ||
        p.after.missing.length > p.before.missing.length,
    )
  )
    throw Error('Registered coverage or a working demo regressed. Review the report before using candidates.')
  return result
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({
    options: {
      id: { type: 'string' },
      root: { type: 'string' },
      out: { type: 'string' },
      examples: { type: 'string' },
    },
  })
  const raw = values.examples ? readJson(values.examples) : []
  assert.ok(Array.isArray(raw), '--examples requires a JSON array')
  await resurvey({ ...values, examples: raw.map((v) => v.configuration || v) })
}
