import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { transformWithOxc } from 'vite'
import { chooseLanguage } from '@partscope/i18n'
import { sanitize, encode, decode } from '@partscope/fit/selection'
import { routeStatus } from '../src/features/builder/route-summary.ts'

// Render the live locale hook along with the builder panel, without a browser.
async function jsx(url: URL, overrides: Record<string, string> = {}) {
  const source = (await readFile(url, 'utf8')).replace("import './routing.css'", '')
  const { code } = await transformWithOxc(source, url.pathname, { jsx: { runtime: 'automatic' } })
  const linked = code.replace(
    /from "([^"]+)"/g,
    (_match: string, id: string) =>
      'from ' +
      JSON.stringify(overrides[id] || (id.startsWith('.') ? new URL(id, url).href : import.meta.resolve(id))),
  )
  return 'data:text/javascript;base64,' + Buffer.from(linked).toString('base64')
}
type TestRow = Omit<typeof lead, 'cableFit'> & {
  cableFit: Omit<typeof lead.cableFit, 'customLengths'> & { customLengths?: number[] }
}
type Rendering = {
  config: typeof config
  result: { v: object; rows: typeof config; fit: object }
  report: { config: typeof config; wires: TestRow[] }
}
const { default: Routing }: { default: React.ComponentType<Rendering> } = await import(
  await jsx(new URL('../src/features/builder/Routing.tsx', import.meta.url), {
    '@partscope/i18n/react': await jsx(new URL(import.meta.resolve('@partscope/i18n/react'))),
  })
)
const config = {
  gpu: 'demo-gpu',
  psu: 'demo-psu',
  chassis: 'demo-case',
  wireBend: 28,
  routing: { windows: { power: 'opening' } },
}
const guide = { mm: 35, source: 'https://example.org/cable.pdf#page=2' }
const lead = {
  name: 'GPU 1',
  kind: 'wire',
  family: 'gpu',
  ok: true,
  exitGuide: guide,
  cableFit: {
    mode: 'custom',
    from: 32,
    to: 15,
    guideEnds: 'to',
    belowGuide: true,
    customLengths: [500.6, 507.4],
  },
}
function render(lang: 'en' | 'zh-CN', row: TestRow, build = config) {
  chooseLanguage(lang)
  return renderToStaticMarkup(
    React.createElement(Routing, {
      config: build,
      result: { v: {}, rows: build, fit: {} },
      report: { config: build, wires: [row] },
    }),
  )
}
test('only explicit custom GPU cable selection is saved and shared, without changing other cable preferences', () => {
  for (const value of [undefined, 'stock', 'automatic', true, {}, 'CUSTOM'])
    assert.ok(!Object.hasOwn(sanitize({ ...config, gpuCable: value }), 'gpuCable'))
  const changed = sanitize({ ...config, gpuCable: 'custom' }, config)
  assert.deepEqual(decode(encode(changed).split('/').pop()), changed)
  assert.equal(changed.gpuCable, 'custom')
  assert.deepEqual(sanitize(JSON.parse(JSON.stringify(changed))), changed)
  assert.deepEqual(sanitize({ ...changed, gpuCable: undefined }, changed), config)
})
test('GPU mode identifies vendor guidance separately from geometry, in both locales', () => {
  const custom = { ...config, gpuCable: 'custom' }
  const stock = {
    ...lead,
    cableFit: { mode: 'stock', from: 35, to: 36, belowGuide: false, guideEnds: 'both' },
  }
  const zh = render('zh-CN', stock)
  assert.match(zh, /checked="" value="stock"/)
  assert.match(zh, /原配线厂商建议.*两端各.*35 mm/)
  assert.doesNotMatch(zh, /逐芯路径长度估算|短于原配线建议值/)
  const en = render('en', lead, custom)
  assert.match(en, /checked="" value="custom"/)
  assert.match(en, /GPU end 35 mm/)
  assert.match(en, /shorter than recommended/)
  assert.match(en, /manufacturing tolerances/)
  assert.match(en, /500.6 mm<\/li><li>507.4 mm/)
  assert.ok(en.includes(guide.source))
  assert.equal(routeStatus({ config: custom, wires: [lead] }, custom).issues.length, 0)
  const failed = { ...lead, ok: false, axisToWall: 17, straightDepth: 21 }
  assert.equal(routeStatus({ config: custom, wires: [failed] }, custom).disconnected, 1)
  const blocked = render('zh-CN', failed, custom)
  assert.match(blocked, /未接通/)
  assert.match(blocked, /4 mm/)
  assert.doesNotMatch(blocked, /逐芯路径长度估算|仅表示几何上接通/)
  assert.doesNotMatch(
    render('en', { ...lead, family: 'eps' }),
    /Estimated conductor paths|shorter than recommended/,
  )
})
