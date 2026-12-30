// Run with node --test tests/card-leads.mjs. Offline, using released local
// and public packages. The private card stays in the local catalogue.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { transformWithOxc } from 'vite'
import { Vector3, MeshBasicMaterial } from 'three'
import { inventory } from '../packages/fit/src/inventory.js'
import { evaluate } from '../packages/fit/src/selection.js'
import { plan, powerDatum } from '../packages/fit/src/placement.js'
import { powerLines, routingSpace } from '../packages/fit/src/routing.js'
import { expansionLeads } from '../packages/fit/src/card-leads.js'
import { solveFlexible } from '../packages/fit/src/flex.js'
import { conductorPaths, loomMesh, powerHousing } from '../packages/renderer/src/assembly/harness.js'
const views = new Map()
const models = [
  'chassis/formd-t1-reference/1.0.4',
  'chassis/silverstone-flp02/1.0.0',
  'aic/b650-prom21-aib/1.0.0',
  'board/b850m-aorus-stealth-ice/1.0.1',
  'board/z890m-force-duo-x-wifi7/1.0.0',
  'psu/corsair-sf1000/1.0.0',
  'psu/prime-tx-1600-noctua-edition/1.0.0',
  'psu/greatwall-k10/1.0.0',
  'board/rog-crosshair-x670e-gene/1.0.1',
  'board/mpg-z890i-edge-ti-wifi/1.0.2',
  'cpu/cpu/2.0.0',
  'cpu/core-ultra-5-225f/1.0.0',
  'ram/kvr56u46bs8-16/1.0.1',
  'ssd/s990-2tb-bare/1.0.1',
  'gpu/geforce-rtx-5070-fe/1.0.0',
  'psu/fsp-hydro-ti-pro-1000w/1.0.0',
  'chassis/masterframe-400-mesh-gold/1.0.2',
  'cooler/v8-ace-3dhp/1.0.2',
]
const idx = inventory(
  models.map((name) => {
    const root = new URL(
      '../library/' + (name.startsWith('aic/') ? 'local/' : 'public/') + name + '/',
      import.meta.url,
    )
    const read = (k) => JSON.parse(fs.readFileSync(new URL(k + '.json', root), 'utf8'))
    const product = read('product')
    if (fs.existsSync(new URL('viewer.json', root))) views.set(product.id, read('viewer'))
    return { ...product, rig: read('assembly'), _bundle: { version: name.split('/').at(-1) } }
  }),
)
const card = 'b650-prom21-aib',
  fsp = 'fsp-hydro-ti-pro-1000w',
  sf = 'corsair-sf1000',
  tx = 'prime-tx-1600-noctua-edition',
  k10 = 'greatwall-k10'
const gene = {
  board: 'rog-crosshair-x670e-gene',
  cpu: 'cpu',
  memory: 'kvr56u46bs8-16',
  drive: 's990-2tb-bare',
  cooler: 'v8-ace-3dhp',
  psu: fsp,
  chassis: 'masterframe-400-mesh-gold',
  psuMount: '3a',
  cards: [['c1', card, 'PCIEX16_1']],
}
const full = {
  ...gene,
  board: 'b850m-aorus-stealth-ice',
  gpu: 'geforce-rtx-5070-fe',
  cards: [['c1', card, 'PCIEX4']],
}
const two = {
  ...full,
  gpu: undefined,
  cards: [
    ['c1', card, 'PCIEX16'],
    ['c2', card, 'PCIEX4'],
  ],
}
const compact = {
  board: 'mpg-z890i-edge-ti-wifi',
  cpu: 'core-ultra-5-225f',
  chassis: 'formd-t1-reference',
  cards: [['c1', card]],
  psu: sf,
}
const via = (psu) => ({ ...full, psu, chassis: 'silverstone-flp02', psuMount: 'lower' })

function scene(config) {
  const result = evaluate(idx, config),
    assets = {}
  for (const [key, row] of Object.entries(result.rows)) if (row.product) assets[key] = views.get(row.id) || {}
  if (assets.psu)
    assets.psu = {
      ...assets.psu,
      anchors: { center: new Vector3(...powerDatum(result.v.psu, assets.psu.data)) },
    }
  for (const c of result.fit.expansion.cards) if (c.place) assets['aic@' + c.key] = views.get(c.id)
  const layout = plan(result, assets, config)
  const all = () => powerLines(result, layout, assets, config)
  const lines = () => all().filter((l) => l.family === 'pcie')
  const solve = () => {
    const list = all()
    const solved = solveFlexible(list, routingSpace(result, layout, assets))
    return solved.flatMap((s, i) => (list[i].family === 'pcie' ? [{ ...s, line: list[i] }] : []))
  }
  return { result, layout, assets, config, lines, solve, all }
}

// Supply a deliberately minimal wire callback for allocation tests. All fit,
// geometry, conductor and UI tests below go through the real powerLines.
function allocate({ result, layout, assets, config }, occupied, dc = assets.psu.data.components) {
  const outlet = (p) => ({
    at: new Vector3(...p.center),
    axis: new Vector3(-1, 0, 0),
    up: new Vector3(0, 0, 1),
    depth: 19,
  })
  const wire = (family, id, from, to) => ({ family, id, plugs: [from, to] })
  return expansionLeads(result, layout, assets, config, { occupied, dc, outlet, wire })
}
function near(a, b) {
  assert.ok(
    new Vector3(...a).distanceTo(new Vector3(...b)) < 1e-4,
    JSON.stringify({ actual: a, expected: b }),
  )
}

test('only a seated card with a matching loaded model requests an auxiliary lead', () => {
  for (const config of [
    { ...gene, cards: undefined },
    { ...gene, cards: [['c1', card, 'pending']] },
    { ...gene, cards: [['c1', card, 'PCIEX1']] },
    { ...full, cards: [['c1', card, 'PCIEX16']] },
  ])
    assert.deepEqual(scene(config).lines(), [])
  const mixed = scene({
    ...two,
    cards: [
      ['c1', card, 'pending'],
      ['c2', card, 'PCIEX4'],
    ],
  })
  assert.deepEqual(
    mixed.lines().map((l) => l.slot),
    ['c2'],
  )
  const s = scene(gene)
  assert.equal(s.lines().length, 1)
  const p = s.layout.plan.aic[0]
  p.hide.push('ext-pwr')
  assert.deepEqual(s.lines(), [])
  p.hide.pop()
  delete s.assets[p.assetKey]
  assert.deepEqual(s.lines(), [])
})

test('GENE + FSP uses the actual CN1 seat, cable budget, modular latch and six separate conductors', () => {
  const s = scene({ ...gene, wireBend: 28 })
  const [line] = s.lines()
  assert.equal(line.family, 'pcie')
  assert.equal(line.owner, 'aic')
  assert.match(line.psuPort, /^pcie-[1-4]$/)
  assert.deepEqual(
    [line.port, line.cores, line.overall, line.budget, line.maxBendDegPer10],
    ['ext-pwr', 6, 650, 650 - 19 - 10.7, 28],
  )
  assert.deepEqual(
    line.plugs.map((p) => [p.pins, p.pitch]),
    [
      [8, 4.2],
      [6, 4.2],
    ],
  )
  near(line.plugs[1].at, [-169.30816, -53.64917, -18.77762])
  assert.equal(line.plugs[1].depth, 10.7)
  assert.deepEqual(line.plugs[1].size, [13.8, 11.6])
  assert.match(line.housingSource, /455590002_sd\.pdf$/)
  assert.match(line.leadNote, /10\.7 mm/)
  near(line.plugs[1].axis, [0, 0, 1])
  near(line.plugs[1].up, [0, -1, 0])
  near(line.plugs[0].up, [0, 0, 1])
  near(line.plugs[0].at, [90.7, -42.63, -53.7])
  const [{ line: h, path, report }] = scene(gene).solve()
  assert.ok(report.ok, report.reason)
  assert.ok(report.length <= h.budget)
  const tracks = conductorPaths(path, h)
  assert.equal(tracks.length, 6)
  const geo = loomMesh(tracks)
  assert.equal(geo.userData.cores, 6)
  assert.ok(geo.getAttribute('position').array.every(Number.isFinite))
  geo.dispose()
  const mat = new MeshBasicMaterial()
  for (const [i, p] of h.plugs.entries()) {
    const housing = powerHousing(p, h.cores, mat)
    assert.equal(housing.userData.pins, i ? 6 : 8)
    assert.equal(housing.userData.unused, i ? 0 : 2)
    housing.geometry.dispose()
  }
  mat.dispose()
})

test('a populated secondary slot and two independent cards solve with separate ports and distinct physical seats', () => {
  for (const config of [full, { ...full, board: 'z890m-force-duo-x-wifi7', cpu: 'core-ultra-5-225f' }, two]) {
    const s = scene(config),
      routes = s.solve()
    assert.equal(routes.length, config.cards.length)
    assert.equal(new Set(routes.map((r) => r.line.psuPort)).size, routes.length)
    for (const [i, { line, report }] of routes.entries()) {
      assert.ok(report.ok, report.reason)
      assert.equal(report.slot, config.cards[i][0])
      assert.equal(report.location, config.cards[i][2])
      assert.match(report.psuPort, /^pcie-/)
      assert.match(report.cardSource, /wiki\.wisdpi/)
      assert.match(report.leadSource, /hwbusters/)
      const p = s.layout.plan.aic[i],
        port = p.info.power[0]
      near(
        line.plugs[1].at,
        new Vector3(...port.at).sub(p.datum).applyQuaternion(p.rot).add(p.center).toArray(),
      )
    }
  }
})

test('occupied ports remain reserved for EPS and the SF1000 dual-source GPU lead; isolated calls cannot leak claims', () => {
  const s = scene(compact)
  const ids = [1, 2, 3, 4, 5, 6].map((n) => 'cpu-pcie-' + n)
  const occupied = new Set(ids.filter((id) => id !== 'cpu-pcie-3'))
  const before = [...occupied]
  const [l] = allocate(s, occupied)
  assert.equal(l.psuPort, 'cpu-pcie-3')
  assert.equal(l.plugs[0].pitch, 3)
  const part = s.assets.psu.data.components.find((c) => c.id === l.psuPort)
  near(l.plugs[0].at.toArray(), [part.center[0], part.center[1], part.center[2] - 0.7135])
  assert.deepEqual([...occupied], before)
  assert.equal(allocate(s, occupied)[0].psuPort, l.psuPort)
  const [none] = allocate(s, new Set(ids))
  assert.ok(none.unassessed)
  assert.equal(none.plugs, undefined)
  assert.match(none.unavailable, /模组口/)
  const [one] = allocate(
    s,
    new Set(),
    s.assets.psu.data.components.filter((c) => !c.id.startsWith('cpu-pcie-')),
  )
  assert.ok(one.unassessed)
})

test('Type 5 and shared Seasonic sockets use model-specific pitch, lead length and latch', () => {
  for (const [config, pitch, length] of [
    [compact, 3, 400],
    [via(tx), 4.2, 750],
  ]) {
    const s = scene(config),
      [{ line, report }] = s.solve()
    assert.ok(report.ok, report.reason)
    // Both rows clear the revised straight section and 15.68 mm return.
    // The closer free outlet is 6. The reserved-port test exercises 3.
    if (config === compact) assert.equal(line.psuPort, 'cpu-pcie-6')
    assert.equal(line.overall, length)
    assert.equal(line.plugs[0].pitch, pitch)
    assert.equal(line.plugs[1].pitch, 4.2)
    assert.match(line.psuPort, /^cpu-pcie-/)
    const rot = s.layout.plan.psu[0].rot
    near(line.plugs[0].up, new Vector3(0, 0, pitch === 3 ? 1 : -1).applyQuaternion(rot).toArray())
    assert.ok(
      !s
        .all()
        .filter((h) => h.family === 'eps')
        .some((h) => new Vector3(...h.from).distanceTo(new Vector3(...line.from)) < 2),
    )
  }
})

test('a spare dedicated FSP receptacle never turns a daisy-chain end into another verified single cable', () => {
  const s = scene(two)
  const used = new Set(['pcie-1', 'pcie-2'])
  const [first, second] = allocate(s, used)
  assert.match(first.psuPort, /^pcie-[34]$/)
  assert.ok(second.unassessed)
  assert.match(second.unavailable, /线束/)
  assert.equal(second.psuPort, undefined)
  assert.deepEqual([...used], ['pcie-1', 'pcie-2'])
})

test('unknown cable set, unloaded PSU or stale data produce a pending line without a fictitious plug', () => {
  // The MasterFrame now has an SFX adapter. Keep the missing-seat case
  // on a genuine ATX-only mounting position.
  const adapted = scene({ ...gene, psu: sf })
  assert.equal(adapted.result.unplaced.has('psu'), false)
  assert.match(adapted.lines()[0].psuPort, /^cpu-pcie-/)
  const mismatch = scene(via(sf))
  assert.ok(mismatch.result.unplaced.has('psu'))
  for (const config of [via(k10), { ...gene, psu: undefined }, via(sf)]) {
    const [{ path, report }] = scene(config).solve()
    assert.ok(report.unassessed)
    assert.ok(!report.ok && !path && !report.psuPort)
    assert.equal(report.port, 'ext-pwr')
    assert.ok(report.note.includes('USB'))
  }
  const s = scene(gene)
  s.assets.psu.data = { ...s.assets.psu.data, hash: 'unknown' }
  assert.ok(s.lines()[0].unassessed)
  const q = scene(gene),
    c = q.result.fit.expansion.cards[0]
  c.row = { ...c.row, info: { ...c.row.info, power: [{ ...c.row.info.power[0], up: [0, 1, 0] }] } }
  assert.ok(q.lines()[0].unassessed)
})

test('the routing panel explains optional USB power on solved, pending and failed rows and never retains prior card details', async () => {
  const filename = new URL('../apps/web/src/features/builder/Routing.jsx', import.meta.url)
  async function jsx(url, aliases = {}) {
    const { code } = await transformWithOxc(
      fs.readFileSync(url, 'utf8').replace("import './routing.css'", ''),
      url.pathname,
      { jsx: { runtime: 'automatic' } },
    )
    const source = code.replace(
      /from "([^"]+)"/g,
      (_, m) =>
        'from ' +
        JSON.stringify(aliases[m] || (m.startsWith('.') ? new URL(m, url).href : import.meta.resolve(m))),
    )
    return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  }
  const { default: Routing } = await import(
    await jsx(filename, {
      '@partscope/i18n/react': await jsx(new URL(import.meta.resolve('@partscope/i18n/react'))),
    })
  )
  const s = scene(gene)
  const render = (wires, config = gene, waiting = []) =>
    renderToStaticMarkup(
      React.createElement(Routing, { result: s.result, config, report: { config: gene, wires, waiting } }),
    )
  const [line] = s.lines()
  const ok = s.solve()[0].report
  const pending = scene(via(k10)).solve()[0].report
  const failed = solveFlexible([{ ...line, length: 12, budget: 12 }])[0].report
  assert.ok(!failed.ok && !failed.unassessed)
  for (const r of [ok, pending, failed]) {
    const html = render([r])
    assert.match(html, /USB 辅助供电/)
    assert.match(html, /实验卡线序/)
    assert.match(html, /wiki\.wisdpi/)
    if (r.psuPort) assert.match(html, /pcie-[1-4]/)
    else assert.doesNotMatch(html, /pcie-[1-4]/)
  }
  for (const html of [render([ok], full), render([ok], gene, ['aic']), render([])])
    assert.doesNotMatch(html, /EXT_PWR|实验卡线序|pcie-1/)
})
