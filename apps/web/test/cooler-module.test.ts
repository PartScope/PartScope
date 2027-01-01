import { sku, caseFit } from './fixtures/hardware.ts'
import { boardFrame } from '@partscope/fit/placement'
import type { Bounds, CoolerInfo, FixedLead, BoardInfo } from '@partscope/fit/types'
import { required } from './check.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { inventory } from '@partscope/fit/inventory'
import { encode, decode, evaluate, replace, localKey } from '@partscope/fit/selection'
import { insertAt, selectCoolerModule } from '@partscope/fit/cooling'
import { coolerCableZones, fanLeadLines } from '../../../packages/fit/src/fan-leads.ts'
import { coolerModuleKey, saveCoolerModule, storedCoolerModule } from '../src/features/atlas/cooler-module.ts'

const block: Bounds & { id: string } = { id: 'head', min: [-42, -40, 15], max: [42, 40, 70] }
const addOn: Bounds & { id: string } = { id: 'fan-box', min: [-46, -46, 66], max: [46, 46, 99.5] }
const slots: NonNullable<CoolerInfo['modules']> = {
  default: 'cap',
  options: [
    { id: 'cap', label: 'Cap', ids: ['badge'], height: 70 },
    {
      id: 'fan',
      label: 'Fan',
      ids: ['grille', 'rotor', 'cable'],
      height: 99.5,
      size: [92, 94, 99.5],
      offset: [0, -1, 49.75],
      zones: [addOn],
    },
  ],
}
const lead: FixedLead = {
  id: 'extra',
  only: 'fan',
  at: [45, 0, 75],
  axis: [1, 0, 0],
  wireLength: 550,
  pins: 4,
  volts: 12,
  usage: 'chassis',
  location: 'Fan',
  device: 'Fan',
  radius: 1.9,
}
const base: CoolerInfo = {
  modules: slots,
  size: [89, 93, 70],
  offset: [0, -2.5, 35],
  zones: [block],
  sockets: ['AM5'],
  loopLeads: { version: 1, fixed: [lead] },
  cableVolumes: {
    version: 1,
    zone: 'head',
    fixed: [{ ...block, id: 'body' }],
    modules: { cap: [], fan: [{ id: 'outlet', min: [-44, -44, 66], max: [45, 44, 99.5] }] },
  },
}
const product = { ...sku(8, 'sample', base), name: 'Sample' }
const idx = inventory([product])
const solve = (insert?: string) => evaluate(idx, { cooler: product.id, insert })

test('optional fan changes only the selected cooler envelope and does not move its contact plane', () => {
  const stock = solve()
  const fan = solve('fan')
  assert.ok(stock.fit.insert != null)
  assert.equal(stock.fit.insert.id, 'cap')
  assert.equal(stock.fit.air, 70)
  assert.equal(fan.fit.air, 99.5)
  assert.ok(fan.v.cooler != null)
  assert.deepEqual(fan.v.cooler.zones, [block, addOn])
  assert.deepEqual(fan.v.cooler.size, [92, 94, 99.5])
  assert.deepEqual(fan.v.cooler.offset, [0, -1, 49.75])
  assert.ok(stock.v.cooler != null)
  assert.deepEqual(stock.v.cooler.zones, [block])
  assert.equal(required(solve('missing').fit.insert).id, 'cap')
  assert.deepEqual(insertAt(slots, 'fan').hidden, ['badge'])
  assert.deepEqual(insertAt(slots, null).hidden, ['grille', 'rotor', 'cable'])
  const legacy = selectCoolerModule(
    {
      ...base,
      zones: [{ ...block, role: 'module' }],
      modules: { default: 'cap', options: [{ ...required(slots.options[0]), height: 42 }] },
    },
    'cap',
  ).info
  assert.ok(legacy.zones != null)
  assert.equal(required(legacy.zones[0]).max[2], 42)
  assert.deepEqual(legacy.offset, [0, -2.5, 21])
})

test('independent atlas memory, model changes, blocked storage and builder links', () => {
  const area = new Map([[localKey, 'leave alone']])
  const store = {
    getItem: (k: string) => area.get(k),
    setItem: (k: string, v: string) => area.set(k, v),
    removeItem: (k: string) => area.delete(k),
  }
  assert.equal(storedCoolerModule(product, slots, store), undefined)
  saveCoolerModule(product, slots, 'fan', store)
  assert.equal(storedCoolerModule(product, slots, store), 'fan')
  assert.equal(storedCoolerModule({ ...product, id: 'different' }, slots, store), undefined)
  assert.equal(
    storedCoolerModule(product, { ...slots, options: slots.options.slice(0, 1) }, store),
    undefined,
  )
  saveCoolerModule({ ...product, trial: true }, slots, 'cap', store)
  assert.equal(storedCoolerModule(product, slots, store), 'fan')
  saveCoolerModule(product, slots, 'cap', store)
  assert.equal(area.has(coolerModuleKey(product.id)), false)
  assert.equal(area.get(localKey), 'leave alone')
  assert.doesNotThrow(() => saveCoolerModule(product, slots, 'fan', {}))
  assert.equal(storedCoolerModule(product, slots, {}), undefined)
  const config = { cooler: product.id, insert: 'fan' }
  const restored = decode(encode(config).split('/').at(-1))
  assert.ok(restored != null)
  assert.equal(restored.insert, 'fan')
  assert.equal(replace(config, 'cooler', 'other', idx).insert, undefined)
})

test('only an installed fan requests its own PWM header and replaces its coarse routing volume', () => {
  const frame = {
    center: new Vector3(100, 200, 300),
    rot: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI),
  }
  const board: BoardInfo = { socket: 'AM5', w: 244, h: 244 }
  const b = boardFrame(
    { data: { components: [{ id: 'PCB', center: [122, 122, -0.8], size: [244, 244, 1.6] }] } },
    board,
  )
  const layout = { b, plan: { cooler: [frame] }, hidden: new Set<string>() }
  const header = {
    id: 'SYS_FAN1',
    usage: 'chassis',
    pins: 4,
    volts: 12,
    amps: 1,
    at: new Vector3(50, 140, 327.44264),
    seat: new Vector3(50, 140, 320),
    axis: new Vector3(0, 0, 1),
    up: new Vector3(0, 1, 0),
  }
  const run = (insert?: string) => {
    const r = solve(insert)
    assert.ok(r.v.cooler != null)
    r.fit.case = { ...caseFit(), coolerZones: r.v.cooler.zones }
    r.v.board = board
    return r
  }
  for (const id of [undefined, 'cap', 'invalid']) {
    const r = run(id)
    assert.deepEqual(fanLeadLines(r, layout, {}, { insert: 'fan' }, [header]), [])
    assert.deepEqual(
      coolerCableZones(r, layout).map((z) => z.id),
      ['body'],
    )
  }
  const mounted = run('fan')
  const [wire] = fanLeadLines(mounted, layout, {}, {}, [header])
  assert.ok(wire != null)
  assert.equal(wire.header, header.id)
  assert.equal(wire.budget, 550)
  assert.equal(wire.amps, null)
  assert.equal(wire.cores, 4)
  assert.equal(wire.slot, 'cooler/extra')
  assert.equal(wire.fromOwner, 'cooler-lead/extra')
  assert.ok(wire.from)
  assert.ok(new Vector3(...wire.from).distanceTo(new Vector3(55, 200, 375)) < 1e-6)
  const boxes = coolerCableZones(mounted, layout)
  assert.deepEqual(
    boxes.map((z) => z.id),
    ['body', 'outlet'],
  )
  assert.equal(required(boxes[1]).port, wire.fromOwner)
  assert.ok(Math.abs(required(boxes[1]).min[0] - required(wire.from)[0]) < 1e-6)
  assert.ok(required(fanLeadLines(mounted, layout, {}, {}, [])[0]).unavailable)
  assert.ok(mounted.v.cooler != null)
  mounted.v.cooler.loopLeads = { version: 1, fixed: [{ ...lead, ratedAmps: 0.08 }] }
  const [rated] = fanLeadLines(mounted, layout, {}, {}, [header])
  assert.ok(rated != null)
  assert.equal(rated.amps, 0.08)
  assert.equal(rated.headerAmps, 1)
  assert.ok(required(fanLeadLines(mounted, layout, {}, {}, [{ ...header, amps: 0.05 }])[0]).unavailable)
  assert.ok(required(fanLeadLines(mounted, layout, {}, {}, [{ ...header, volts: 5 }])[0]).unavailable)
  mounted.unplaced.add('cooler')
  assert.deepEqual(fanLeadLines(mounted, layout, {}, {}, [header]), [])
})
