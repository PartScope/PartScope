import { product, row as lookup } from './fixtures/hardware.ts'
import type { CoolerInfo, FanSite, FanInfo, Triple, CoolerSurvey } from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { inventory } from '@partscope/fit/inventory'
import {
  fanSites,
  replacement,
  rotorTrialPose,
  rotorTrialSeat,
  verifiedRotorTrial,
} from '@partscope/fit/cooling-fans'

function source() {
  const site: FanSite & Required<Pick<FanSite, 'cover' | 'holes' | 'samples'>> = {
    id: 'front',
    at: [30, 0, 60],
    into: [1, 0, 0],
    up: [0, 0, 1],
    flow: [-1, 0, 0],
    pitch: 105,
    size: 120,
    stockThickness: 30,
    mount: 'slide-bracket',
    holes: [
      [30, 52.5, 112.5],
      [30, -52.5, 112.5],
      [30, -52.5, 7.5],
      [30, 52.5, 7.5],
    ],
    fanParts: ['blade', 'frame'],
    clipParts: ['saddle', 'hood'],
    cover: ['hood'],
    samples: [{ id: 'impeller', version: '1.0.0', depth: 27, turns: [0, 1, 3] }],
  }
  const host = {
    ...product(8, 'tower'),
    _bundle: { source: 'fixture', version: '1.1.0', geometrySha256: 'a'.repeat(64) },
    rig: {
      name: 'tower',
      info: {
        sockets: ['AM5'],
        contact: [0, 0, -70],
        size: [140, 140, 155],
        fanSites: [site],
        fitHidden: ['cord'],
        fixedParts: ['rail'],
      } satisfies CoolerInfo,
    },
  }
  const fan = {
    ...product(5, 'impeller'),
    _bundle: { source: 'fixture', version: '1.0.0', geometrySha256: 'b'.repeat(64) },
    rig: {
      name: 'impeller',
      info: {
        center: [3, 4, 5],
        diameter: 120,
        thickness: 27,
        nominal: 25,
        pitch: 105,
        inlet: [0, 0, 1],
        holes: [[55.5, 56.5, 5]],
        padIds: ['pad-1', 'pad-2'],
        fitHidden: ['lead', 'plug'],
        rotors: [{ ids: ['blades'], axis: [0, 0, 1], center: [3, 4, 5], rpm: 1500 }],
      } satisfies FanInfo & { holes: Triple[] },
    },
  }
  const mark = (p: typeof host | typeof fan) => ({ id: p.id, ...p._bundle, pose: rotorTrialPose(p.rig.info) })
  const coolerSurvey: CoolerSurvey & Required<Pick<CoolerSurvey, 'rotorTrials'>> = {
    board: 'board',
    chassis: 'case',
    runs: {},
    rotorTrials: {
      version: 1,
      reportSha256: 'd'.repeat(64),
      trials: 4,
      host: mark(host),
      fans: [mark(fan)],
      sites: [{ id: site.id, pose: rotorTrialSeat(site) }],
    },
  }
  return { host: { ...host, coolerSurvey }, fan, site }
}

function load({ host, fan }: ReturnType<typeof source>) {
  const index = inventory([host, fan])
  const site = required(fanSites(lookup(index, 'cooler', host.id).info)[0])
  return { site, row: lookup(index, 'fan', fan.id) }
}

test('lead-only changes on either product preserve all measured turns including a blocked exit', () => {
  const data = source()
  data.host._bundle.version = '2.0.0'
  const hostInfo: CoolerInfo = data.host.rig.info
  hostInfo.fanLeads = [{ id: 'pwm', wireLength: 450, origin: [30, 60, 60], axis: [0, 1, 0], radius: 1.5 }]
  data.site.label = 'Front'
  data.fan._bundle.version = '2.0.1'
  const fanInfo: FanInfo = data.fan.rig.info
  fanInfo.lead = { length: 440, exit: [55, 52, 3] }
  fanInfo.exitAxis = [0, -1, 0]
  data.fan.rig.info.fitHidden.reverse()
  assert.ok(data.fan.rig.info.rotors[0] != null)
  data.fan.rig.info.rotors[0].rpm = 1800
  const { site, row } = load(data)
  assert.equal(data.site.trialProof, undefined)
  assert.ok(row != null)
  assert.deepEqual(required(verifiedRotorTrial(site, row)).turns, [0, 1, 3])
  for (const quarter of [0, 1, 3]) assert.ok(replacement(site, row, { quarter }).verified)
  assert.match(required(replacement(site, row, { quarter: 2 }).reason), /相交/)
  assert.equal(verifiedRotorTrial(site, row, { reverse: true }), undefined)
  assert.equal(verifiedRotorTrial(site, row, { bare: true }), undefined)
  assert.equal(replacement(site, row, { bare: true }).verified, false)
})

test('any change to either mechanical frame, tested geometry, or recorded turns invalidates the proof', () => {
  for (const mutate of [
    (s) => (s.host._bundle.geometrySha256 = 'c'.repeat(64)),
    (s) => (s.fan._bundle.geometrySha256 = 'c'.repeat(64)),
    (s) => (s.fan.rig.info.diameter = 140),
    (s) => s.fan.rig.info.thickness++,
    (s) => (s.fan.rig.info.pitch += 0.01),
    (s) => (s.fan.rig.info.inlet[2] = -1),
    (s) => s.fan.rig.info.center[2]++,
    (s) => required(s.fan.rig.info.holes[0])[1]++,
    (s) => Object.assign(s.fan.rig.info, { guard: { ids: ['guard'], depth: 2 } }),
    (s) => s.fan.rig.info.fitHidden.pop(),
    (s) => s.fan.rig.info.padIds.pop(),
    (s) => (required(s.fan.rig.info.rotors[0]).axis[2] = -1),
    (s) => s.host.rig.info.contact[0]++,
    (s) => s.host.rig.info.fixedParts.pop(),
    (s) => (s.site.up[2] = -1),
    (s) => s.site.at[0]++,
    (s) => required(s.site.holes[0])[0]++,
    (s) => (s.site.flow[0] = 1),
    (s) => s.site.cover.pop(),
    (s) => s.site.fanParts.pop(),
    (s) => required(s.site.samples[0]).turns.push(2),
    (s) => s.host.coolerSurvey.rotorTrials.version++,
    (s) => s.host.coolerSurvey.rotorTrials.fans.pop(),
    (s) => s.host.coolerSurvey.rotorTrials.sites.pop(),
    (s) => Object.assign(s.host.coolerSurvey, { rotorTrials: null }),
  ] satisfies Array<(s: ReturnType<typeof source>) => void>) {
    const fixture = source()
    mutate(fixture)
    const { site, row } = load(fixture)
    assert.ok(row != null)
    assert.equal(verifiedRotorTrial(site, row), undefined, mutate.toString())
  }
})

test('legacy trials require the exact original release; unmarked fans cannot inherit another release', () => {
  for (const legacyHost of [false, true]) {
    const fixture = source()
    if (legacyHost) {
      Reflect.deleteProperty(fixture.host, 'coolerSurvey')
      Reflect.deleteProperty(fixture.host._bundle, 'geometrySha256')
    }
    Reflect.deleteProperty(fixture.fan._bundle, 'geometrySha256')
    const { site, row } = load(fixture)
    assert.ok(row != null)
    assert.ok(verifiedRotorTrial(site, row))
    assert.ok(row.product != null)
    row.product._bundle.version = '1.0.1'
    assert.equal(verifiedRotorTrial(site, row), undefined)
    assert.equal(replacement(site, row).verified, false)
  }
})

test('turns remain bound to the actual guard thickness and are never guessed for a different fan', () => {
  const fixture = source()
  const info: FanInfo = fixture.fan.rig.info
  info.guard = { ids: ['guard'], depth: 5 }
  info.nominal = 27
  info.thickness = 32
  required(fixture.host.coolerSurvey.rotorTrials.fans[0]).pose = rotorTrialPose(info)
  const { site, row } = load(fixture)
  assert.ok(row != null)
  assert.equal(verifiedRotorTrial(site, row), undefined)
  assert.ok(verifiedRotorTrial(site, row, { bare: true }))
  assert.deepEqual(replacement(site, row, { bare: true }).hub, [43.5, 0, 60])
  assert.equal(verifiedRotorTrial(site, { ...row, id: 'other' }, { bare: true }), undefined)
})
