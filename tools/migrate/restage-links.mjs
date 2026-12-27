// Bind measured mating reports to revised releases. Require the named high
// geometry and pose to stay identical for any propagated contact observation.
// The private card always receives its own, freshly measured insertion data.
// Output goes to a separate staging directory. No live library file is written.
import { reviewWindow } from './verify-board-window.mjs'
import { ModelStore } from '@partscope/store'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { parseArgs } from 'node:util'
import assert from 'node:assert/strict'
const hash = (b) => createHash('sha256').update(b).digest('hex')
const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const { values, positionals } = parseArgs({
  options: {
    out: { type: 'string' },
    from: { type: 'string' },
    pcie: { type: 'string' },
    slots: { type: 'boolean' },
    windows: { type: 'string' },
  },
  allowPositionals: true,
})
assert.ok(values.out && positionals.length, '--out <root> [--from <staged root>] [--pcie <results>] <id> ...')
const db = new ModelStore()
const source = (m, k) => join(db.location(m), m.entries[k])
function pose(m) {
  const a = read(source(m, 'assembly')).info
  // Updating a tested card revision may add new reference keys. The
  // covered surfaces, insertion axes and positions must be unchanged.
  for (const s of Object.values(a?.rules?.frame?.seats || {})) if (s.engagement) delete s.engagement.profiles
  return a
}
const windows = values.windows ? read(values.windows) : {}
function carry(report, verified) {
  const m = db.files(report.id)
  if (report.refVersion === m.version) return
  const prior = db.files(m.id, report.refVersion)
  assert.equal(m.scope, prior.scope)
  assert.equal(m.scope, 'public')
  if (
    !verified.some(
      (p) => report.key === 'board' && p.board === m.id && p.from === prior.version && p.to === m.version,
    )
  )
    assert.equal(
      hash(readFileSync(source(prior, 'geometry'))),
      hash(readFileSync(source(m, 'geometry'))),
      report.id + ' changed geometry. Recheck contacts.',
    )
  assert.deepEqual(pose(m), pose(prior), report.id + ' changed pose. Recheck contacts.')
  report.refVersion = m.version
}
try {
  for (const id of positionals) {
    assert.match(id, /^[a-z0-9-]+$/)
    const m = db.files(id),
      dst = resolve(values.out, id)
    const src = values.from && resolve(values.from, id)
    assert.ok(!src || src !== dst)
    mkdirSync(dst, { recursive: true })
    const write = (k, v) => writeFileSync(join(dst, k + '.json'), JSON.stringify(v, null, 2) + '\n')
    const original = source(m, 'geometry')
    const old = hash(readFileSync(original))
    const g = src ? join(src, 'product.glb') : original
    const a = src
      ? read(join(src, 'checks.json'))
      : { id, version: m.version, inputSha: old, sha256: old, note: '按在用主板重新测量托盘和背面元件间距。' }
    assert.equal(a.id, m.id)
    assert.equal(a.version, m.version)
    assert.equal(a.inputSha, old)
    assert.equal(a.sha256, hash(readFileSync(g)))
    a.metadataOnly = a.inputSha === a.sha256
    a.baseSha ??= {}
    a.updates ??= []
    const edit = (k, fn) => {
      const file = source(m, k),
        base = hash(readFileSync(file))
      if (a.updates.includes(k)) assert.equal(a.baseSha[k], base)
      const data = read(a.updates.includes(k) ? join(src, k + '.json') : file)
      fn(data)
      write(k, data)
      a.baseSha[k] = base
      if (!a.updates.includes(k)) a.updates.push(k)
    }
    if (values.slots) {
      assert.ok(m.category === 'board' || (m.category === 'aic' && m.scope === 'local'))
      // Prepare inputs for resurvey-pcie --attach, keeping only reviewed
      // anchor changes. Coordinates, openings and the high mesh must match.
      assert.ok(a.metadataOnly)
      for (const k of a.updates) {
        assert.ok(['catalog', 'viewer'].includes(k))
        edit(k, () => {})
      }
      edit('assembly', (draft) => {
        const info = draft.info
        if (m.category === 'aic') assert.ok(info.boardChecks)
        else assert.ok(info.rules.frame.seats)
      })
      a.note = [
        src ? a.note : '',
        m.category === 'aic'
          ? '按在用主板复算每个 PCIe 卡位的插入行程和障碍。'
          : '按在用显卡逐槽复算 PCIe 插入行程和障碍。',
      ]
        .filter(Boolean)
        .join(' ')
    } else if (m.category === 'aic') {
      assert.ok(values.pcie && m.scope === 'local')
      if (!src) a.note = '按在用主板复算每个 PCIe 卡位的插入行程和障碍。'
      edit('assembly', (a) => {
        const prior = a.info.boardChecks,
          checks = {}
        let count = 0
        for (const b of db
          .inventory()
          .items.map((i) => db.files(i.id))
          .filter((b) => b.category === 'board')) {
          const mat = read(resolve(values.pcie, b.id + '.json')),
            links = {}
          const last = Object.entries(prior).find(([key]) => key.startsWith(b.id + '@'))?.[1]
          for (const [slot, entries] of Object.entries(mat)) {
            const hit = entries[id + '@' + m.version]
            if (!hit) continue
            const { windows, obstacles, interference } = hit
            links[slot] = { windows, obstacles, interference }
            count++
          }
          assert.deepEqual(links, last, 'Full insertion result changed for ' + b.id)
          checks[b.id + '@' + b.version] = links
        }
        assert.ok(count > 0)
        a.info.boardChecks = checks
        console.log(count, 'private insertion tests')
      })
    } else {
      assert.equal(m.category, 'chassis')
      const verified = []
      for (const spec of windows[id] || []) {
        assert.ok(!src && a.metadataOnly, 'Re-certify a moving case or repositioned board independently')
        const report = read(source(m, 'catalog')).chassis.observedContacts.find(
          (q) => q.id === spec.board && q.key === 'board',
        )
        const prior = db.files(report.id, report.refVersion),
          current = db.files(report.id)
        if (prior.version === current.version) continue
        const proof = await reviewWindow(source, m, prior, current, spec)
        verified.push(proof)
        console.log(
          id,
          spec.frame,
          prior.version,
          '->',
          current.version,
          proof.hits.map((h) => h.part).join(', '),
        )
      }
      if (verified.length) write('windows', verified)
      const refresh = (r) => carry(r, verified)
      edit('catalog', (v) => v.chassis.observedContacts?.forEach(refresh))
      edit('viewer', (v) => v.chassis.observedContacts?.forEach(refresh))
      edit('assembly', (v) => v.info.observedContacts?.forEach(refresh))
      write('mount-kit', {})
    }
    copyFileSync(g, join(dst, 'product.glb'))
    write('checks', a)
    console.log(m.id, m.version, a.metadataOnly ? 'metadata' : 'geometry')
  }
} finally {
  db.close()
}
