import type { FanLines, HardwareRole, BuildConfig } from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import { splitterTrials, completeSplitterTrial } from '../src/features/builder/splitter-trial.ts'
import { wiringGaps } from '../src/features/builder/route-summary.ts'
import { mountTrials, completeTrial } from '../src/features/builder/mount-trial.ts'
import assert from 'node:assert/strict'
import { decode, encode, sanitize } from '@partscope/fit/selection'
import { fanWiringState } from '@partscope/fit/fan-wiring'
import { buildRoute } from '../src/features/atlas/case-profile.ts'
import {
  setChoice,
  sameWiring,
  readyWiring,
  wiringFailures,
  reconcileGroups,
} from '../src/features/builder/wiring-draft.ts'

const hub = {
  id: 'hub',
  label: 'PWM Hub',
  control: ['H1', 'H2'],
  ports: [{ id: 'out1', tach: true }, { id: 'out2' }],
}
const ledger = {
  hub,
  ports: ['H1', 'H2'].map((id) => ({ id, amps: 1 })),
  occupied: [],
  fans: ['f1', 'f2', 'f3'].map((slot, i) => ({
    slot,
    label: slot,
    amps: 0.2,
    pins: 4,
    board: hub.control,
    bank: hub.ports.map((p) => p.id),
    factory: i < 2,
  })),
}

test('live editor and reference deep links remain separate', () => {
  assert.equal(buildRoute('wiring').id, 'wiring')
  assert.equal(buildRoute('routes', '12').tab, '12')
})
test('per-build port, RPM and opening choices survive sharing, including explicit 0°', () => {
  const routing = {
    targets: { f1: 'A', f2: 'A', f3: 'direct' },
    headers: { A: 'H1', f3: 'H2' },
    rpm: { A: 'f2' },
    windows: { eps: 'up' },
    turns: { 'cooler/rad-1': 0 },
  }
  const cfg = sanitize({ chassis: 'case', board: 'board', cooler: 'tower', routing, freeRoute: true })
  assert.deepEqual(required(decode(encode(cfg).split('/').at(-1))).routing, routing)
  assert.ok(!sameWiring(routing, setChoice(routing, 'turns', 'cooler/rad-1', null)))
  const baseline = fanWiringState(ledger)
  assert.equal(baseline.hubFans, 2)
  const split = fanWiringState(ledger, routing)
  assert.deepEqual(split.errors, [])
  assert.equal(required(split.groups.find((g) => g.id === 'A')).tach, 'f2')
  assert.equal(required(split.fans.find((f) => f.slot === 'f3')).header, 'H2')
  const over = setChoice(routing, 'targets', 'f3', 'A')
  assert.ok(fanWiringState(ledger, over).errors.length)
  const next = setChoice(routing, 'targets', 'f2', 'hub')
  const clean = reconcileGroups(next, split, fanWiringState(ledger, next))
  assert.ok(!clean.rpm)
})
test('the editor must wait for the right run and verify actual openings before committing', () => {
  const config = {},
    previous = { config, wires: [] }
  assert.equal(readyWiring(previous, {}), false)
  assert.equal(readyWiring({ ...previous, routing: true }, config), false)
  const report = { wires: [{ connectionKey: 'eps', through: [{ id: 'roof' }], ok: true }] }
  assert.equal(required(wiringFailures(previous, report, { windows: { eps: 'right' } })[0]).code, 'opening')
  assert.deepEqual(wiringFailures(previous, report, { windows: { eps: 'roof' } }), [])
  assert.equal(
    required(wiringFailures(previous, { wires: [] }, { windows: { eps: 'right' } })[0]).code,
    'missing',
  )
  assert.equal(required(wiringFailures(previous, { error: 'timeout' }, {})[0]).code, 'error')
  assert.equal(
    required(
      wiringFailures(
        previous,
        { wires: [{ connectionKey: 'eps', ok: false }] },
        { windows: { eps: 'roof' } },
      )[0],
    ).code,
    'failed',
  )
  assert.deepEqual(wiringFailures(previous, { wires: [{ connectionKey: 'eps', ok: false }] }, {}), [])
})

function orientationRig() {
  const config = sanitize({
    chassis: 'unlisted',
    board: 'new-board',
    gpu: 'new-card',
    psu: 'other-supply',
    cooler: 'loop',
    rail: 'frame',
    railOffset: 3,
    pumpTurn: 0,
    routing: { windows: { eps: 'high' } },
  })
  const pose = (c: BuildConfig) => ({
    fit: {
      coolerTurn: c.pumpTurn,
      case: { loop: { id: c.rail, flip: !!c.flipRail, fixture: { slide: c.railOffset } } },
    },
    counts: { bad: 0 },
    v: { cooler: { mountTurns: [0, 3] } },
    unplaced: new Set<string>(),
  })
  const hoses = ['out', 'back'].map((name) => ({ name, kind: 'hose', ok: false }))
  const wires = [
    { kind: 'wire', family: 'eps', connectionKey: 'eps', through: [{ id: 'high' }], ok: true },
    { kind: 'wire', family: 'pwm', name: 'short lead', slot: 'bank/left/link', ok: true },
    { kind: 'wire', family: 'pwm', name: 'end link', slot: 'bank/right/link', ok: true },
  ]
  const report = { config, hoses, wires }
  return { config, report, pose }
}
test('mount search uses compatible orientations only, without moving the seat or committing over manual choices', () => {
  const { config, report, pose } = orientationRig(),
    before = JSON.stringify(config)
  const accepted = mountTrials(config, pose(config), report, (c) => {
    const alt = pose(c)
    if (c.pumpTurn === 3 && c.flipRail)
      alt.fit.case.loop.fixture.slide = required(alt.fit.case.loop.fixture.slide) + 1
    if (c.pumpTurn === 3 && !c.flipRail) alt.unplaced.add('gpu')
    return alt
  })
  assert.equal(accepted.length, 1)
  assert.ok(accepted[0] != null)
  assert.deepEqual(accepted[0].candidate, { ...config, flipRail: true })
  assert.equal(JSON.stringify(config), before)
  assert.deepEqual(mountTrials(config, pose(config), { ...report, config: { ...config } }, pose), [])
  assert.deepEqual(
    mountTrials(
      config,
      pose(config),
      { ...report, hoses: report.hoses.map((h) => ({ ...h, ok: true })) },
      pose,
    ),
    [],
  )
})
test('reversing a daisy chain keeps both physical slots, both hoses and every pinned cable', () => {
  const { config, report, pose } = orientationRig()
  const { candidate } = required(mountTrials(config, pose(config), report, pose)[0])
  const after = {
    config: candidate,
    hoses: report.hoses.map((h) => ({ ...h, ok: true })),
    wires: report.wires.map((w, i) => (i ? { ...w, name: required(report.wires[3 - i]).name } : w)),
  }
  assert.equal(completeTrial(report, after, candidate), true)
  for (const invalid of [
    { hoses: after.hoses.slice(1) },
    { wires: after.wires.slice(1) },
    { wires: [required(after.wires[0]), required(after.wires[1]), required(after.wires[1])] },
    { wires: [{ ...required(after.wires[0]), through: [] }, ...after.wires.slice(1)] },
    { hoses: [{ ...required(after.hoses[0]), ok: false }, required(after.hoses[1])] },
    { config },
    { routing: true },
    { screws: { checks: [{ basis: 'contact' }] } },
  ])
    assert.equal(completeTrial(report, { ...after, ...invalid }, candidate), false)
})
test('a GPU hose fault can turn its own radiator without moving the CPU loop', () => {
  const { config, report, pose } = orientationRig()
  const gpuPose = (c: BuildConfig) => {
    const p = pose(c)
    return {
      ...p,
      fit: { ...p.fit, case: { ...p.fit.case, gpuLoop: { id: 'side', flip: !!c.flipGpuRail } } },
    }
  }
  const gpuReport = { ...report, hoses: report.hoses.map((h) => ({ ...h, kind: 'gpu-hose' })) }
  const [one, ...rest] = mountTrials(config, gpuPose(config), gpuReport, gpuPose)
  assert.equal(rest.length, 0)
  assert.ok(one != null)
  assert.deepEqual(one.candidate, { ...config, flipGpuRail: true })
})

test('connection counts do not hide an omitted seat in a mixed fan bank or a missing model', () => {
  const roles = ['gpu', 'fan', 'cooler']
  const config = { fan: 'one', gpu: 'not-loaded', cooler: 'tower' }
  const rows: Partial<Record<HardwareRole, object>> = { fan: {}, cooler: {} }
  const result = {
    rows,
    fit: { fanSet: [{ row: {} }, { blocked: true }], rotors: [{ owner: 'cooler', reason: 'no match' }] },
    unplaced: new Set<string>(),
  }
  assert.deepEqual(wiringGaps(result, config, roles), ['gpu', 'fan', 'cooler'])
  result.rows.gpu = {}
  result.fit.fanSet[1] = { row: {} }
  result.fit.rotors = []
  assert.deepEqual(wiringGaps(result, config, roles), [])
  result.unplaced.add('gpu')
  assert.deepEqual(wiringGaps(result, config, roles), ['gpu'])
})

test('suggest only a spare splitter for two compatible, automatic groups, never an assigned lead', () => {
  const fanLines = { ...ledger, hub: null, fans: ledger.fans.slice(0, 2), ports: ledger.ports.slice(0, 1) }
  const options = (routing: unknown, lines: FanLines = fanLines) => {
    const config = sanitize({ board: 'swapped', chassis: 'tower', routing })
    return splitterTrials(config, { config, fanLines: lines })
  }
  const [trial] = options({ targets: { other: 'A' }, turns: { f1: 0 }, windows: { f2: 'edge' } })
  assert.ok(trial != null)
  assert.equal(trial.group.id, 'B')
  assert.equal(trial.group.header, 'H1')
  assert.equal(trial.unknown, false)
  assert.ok(trial.candidate.routing?.windows != null)
  assert.equal(trial.candidate.routing.windows.f2, 'edge')
  assert.ok(trial.candidate.routing.turns != null)
  assert.equal(trial.candidate.routing.turns.f1, 0)
  assert.equal(options({ targets: { f1: 'direct' } }).length, 0)
  assert.equal(options({ headers: { f2: 'H1' } }).length, 0)
  assert.equal(options(null, ledger).length, 0)
  assert.equal(options(null, { ...fanLines, ports: [{ id: 'H1', amps: 0.25 }] }).length, 0)
  const pair = [required(fanLines.fans[0]), { ...required(fanLines.fans[1]), amps: null }] as const
  assert.equal(required(options(null, { ...fanLines, fans: [...pair] })[0]).unknown, true)
  assert.equal(options(null, { ...fanLines, fans: [pair[0], { ...pair[1], pins: 3 }] }).length, 0)
})
test('splitter trial requires the extra trunk and every original lead, slot and hose', () => {
  const fanLines = { ...ledger, hub: null, fans: ledger.fans.slice(0, 2), ports: ledger.ports.slice(0, 1) }
  const config = { board: 'other', chassis: 'other-case' }
  const a = { kind: 'wire', family: 'pwm', slot: 'f1', slots: ['f1', 'left'], ok: true }
  const b = { kind: 'wire', family: 'pwm', slot: 'f2', ok: false }
  const before = { config, fanLines, wires: [a, b], hoses: [{ name: 'return', ok: true }] }
  const [option] = splitterTrials(config, before)
  const extra = { slot: 'adapter/A', connectionKey: 'A', header: 'H1', family: 'pwm', ok: true }
  assert.ok(option != null)
  const after = {
    ...before,
    config: option.candidate,
    wires: [a, { ...b, ok: true, connectionKey: 'f2' }, extra],
  }
  assert.ok(completeSplitterTrial(before, after, option))
  for (const change of [
    { hoses: [] },
    { wires: after.wires.slice(0, 2) },
    { wires: [{ ...a, slots: ['f1'] }, ...after.wires.slice(1)] },
    { wires: [a, b, extra] },
    { wires: [...after.wires.slice(0, 2), { ...extra, header: 'wrong' }] },
  ]) {
    assert.ok(!completeSplitterTrial(before, { ...after, ...change }, option))
  }
})
