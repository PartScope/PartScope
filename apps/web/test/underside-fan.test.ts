import { indexable } from '../src/platform/products.ts'
import { product as fixtureProduct } from './fixtures/hardware.ts'
import type { InventoryRow, CoolerInfo } from '@partscope/fit/types'
import { required } from './check.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inventory } from '@partscope/fit/inventory'
import { fanSites, changeRotor, replacement } from '@partscope/fit/cooling-fans'
import { encode, decode, evaluate } from '@partscope/fit/selection'
import { portMeasurements } from '@partscope/fit/installed-ports'

const product = {
  ...fixtureProduct(8, 'nh-c14s'),
  sku: 'NH-C14S',
  id: 'nh-c14s',
  diameter: '140',
  bladeDepth: '25',
}
type Underside = CoolerInfo &
  Required<Pick<CoolerInfo, 'fanCenter' | 'fanParts' | 'clipParts' | 'zones' | 'swapMount'>>
const lower = (): Underside => ({
  size: [140, 142, 115],
  sockets: ['AM5'],
  fanCenter: [26.5, 5, 53],
  fanParts: ['fan-frame', 'fan-cushion', 'fan-impeller'],
  clipParts: ['clip-north', 'clip-south'],
  zones: [{ id: 'fan', role: 'fan', min: [-44, -65.5, 39.5], max: [97, 75.5, 66.5] }],
  swapMount: {
    diameter: 120,
    pitch: 105,
    thickness: 27,
    at: [20, 5, 66.5],
    into: [0, 0, -1],
    clip: 'NM-SFC14',
    fans: ['120-mm'],
    wires: [-47.5, 57.5].map((y) => [
      [-32.5, y, 39.5],
      [-32.5, y, 66.5],
      [72.5, y, 66.5],
      [72.5, y, 39.5],
    ]),
    wireDiameter: 1,
    url: 'https://example.org/sfc14',
    source: 'https://example.org/sfc14',
    note: 'Underside clip',
  },
})
test('the measured underside fixture survives unrelated package revisions', () => {
  for (const version of ['1.0.2', '1.0.3', '3.2.1', undefined]) {
    const info = lower()
    const release = structuredClone(product)
    if (version) release._bundle.version = version
    else Reflect.deleteProperty(release._bundle, 'version')
    portMeasurements(release, info)
    const [site] = fanSites(info)
    assert.ok(site != null)
    assert.deepEqual([site.size, site.pitch, site.stockThickness], [140, 124.5, 27])
    assert.deepEqual(site.at, [26.5, 5, 66.5])
    assert.deepEqual(site.into, [0, 0, -1])
    const small = required(site.mounts?.[0])
    assert.deepEqual([small.size, small.pitch, small.clip, small.at], [120, 105, 'NM-SFC14', [20, 5, 66.5]])
  }
})

test('a different frame, seat, pad or clip cannot inherit the NF-A14 bore survey', () => {
  for (const patch of [{ sku: 'other' }, { diameter: '120' }, { bladeDepth: '30' }, { type: 5 }]) {
    const info = lower()
    portMeasurements({ ...product, ...patch }, info)
    assert.equal(info.stockFan, undefined)
  }
  for (const alter of [
    (s) => s.fanParts.splice(1, 1),
    (s) => s.fanParts.pop(),
    (s) => Object.assign(s, { clipParts: {} }),
    (s) => s.clipParts.pop(),
    (s) => s.fanCenter[0]++,
    (s) => required(s.zones[0]).min[1]++,
    (s) => (s.swapMount.into[2] = 1),
    (s) => Reflect.deleteProperty(s, 'zones'),
    (s) => Object.assign(s, { fanSites: [{ id: 'replacement' }] }),
  ] satisfies Array<(s: Underside) => void>) {
    const info = lower()
    alter(info)
    portMeasurements(product, info)
    assert.equal(info.stockFan, undefined)
  }
  const native = { ...lower(), stockFan: { size: 140, pitch: 105 } }
  portMeasurements(product, native)
  assert.equal(required(fanSites(native)[0]).pitch, 105)
})

test('140 and 120 mm trials preserve distinct seats, fasteners and removal', () => {
  const info = lower()
  portMeasurements(product, info)
  const site = required(fanSites(info)[0])
  const row = (diameter: number, pitch: number, thickness: number): InventoryRow<'fan'> => ({
    id: 'unit',
    name: 'Unit',
    brand: 'Test',
    product: fixtureProduct(5, 'unit'),
    role: 'fan',
    info: { diameter, pitch, thickness },
  })
  const large = replacement(site, row(140, 124.5, 25))
  assert.deepEqual(large.hub, [26.5, 5, 54])
  assert.deepEqual(large.hide, info.fanParts)
  const small = replacement(site, row(120, 105, 27))
  const legacy = structuredClone(site)
  Reflect.deleteProperty(required(legacy.mounts?.[0]), 'wires')
  assert.deepEqual(replacement(legacy, row(120, 105, 27)).hub, [20, 5, 53])
  assert.deepEqual(small.hub, [20, 5, 53])
  assert.ok(small.mount != null)
  assert.equal(small.mount.clip, 'NM-SFC14')
  assert.deepEqual(small.hide, [...info.fanParts, ...info.clipParts])
  assert.deepEqual(replacement(site, undefined, { id: 'off' }).hide, small.hide)
  assert.match(required(replacement(site, row(140, 105, 25)).reason), /孔距/)
  assert.match(required(replacement(site, row(120, 105, 30)).reason), /钢丝夹/)
})

test('released NH-C14S keeps the swap entry and round-trips its seat in the installed catalog', async (t) => {
  const { default: products } = await import('../src/platform/catalog-node.ts')
  const index = inventory(indexable(products))
  const host = index.lookup.get(product.id)
  if (!host?.product) return t.skip('NH-C14S is not installed')
  assert.equal(host.role, 'cooler')
  const [site] = fanSites(host.info)
  assert.equal(site?.id, 'lower')
  const cfg = { cooler: host.id }
  const off = changeRotor(cfg, 'cooler', site.id, { id: 'off' })
  const restored = decode(encode(off).slice('#build/list/'.length))
  assert.deepEqual(restored, off)
  const selection = evaluate(index, restored)
  assert.ok(selection.fit.rotors != null)
  assert.ok(required(selection.fit.rotors[0]).off)
  assert.ok(selection.v.cooler?.zones != null)
  assert.ok(!selection.v.cooler.zones.some((z) => z.role === 'fan' || z.role === 'clip'))
  assert.deepEqual(changeRotor(restored, 'cooler', 'lower', null), cfg)
  assert.ok(host.info.zones?.some((z) => z.role === 'fan'))
})
