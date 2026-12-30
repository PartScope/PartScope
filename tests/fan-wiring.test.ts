import assert from 'node:assert/strict'
import test from 'node:test'

const load = (name: string) => import('../packages/fit/src/' + name + '.js')
const three = 'three'
const { Vector3: V } = await import(three)
const { fanLeadLines } = await load('fan-leads')
const { fanWiringState, serializeFanLines } = await load('fan-wiring')

const up = [0, 1, 0]
const z = [0, 0, 1]
const bank = {
  id: 'bank',
  label: 'Bank',
  ratedAmps: 1,
  ports: [
    { label: 'FG', at: [-40, 60, -55], up, axis: z, pins: 4, tach: true, slots: ['front'] },
    { label: 'Aux', at: [-10, 60, -55], up, axis: z, pins: 4, slots: ['rear'] },
  ],
  control: { at: [0, 75, -55], axis: z, cores: 2 },
}
const motor = (id: string, amps: number | null, pins = 4) => ({
  id,
  label: id,
  installed: [id + '-motor'],
  lead: { at: [0, 30, 0], axis: z, amps, pins, wireLength: 10 },
})
const fans = [motor('front', 0.3), motor('rear', 0.4)]
const headers = ['SYS1', 'SYS2'].map((id, i) => ({
  id,
  seat: new V(52, 20 + 30 * i, -5),
  axis: new V(...z),
  up: new V(...up),
  usage: 'chassis',
  amps: 1,
  pins: 4,
}))
const layout = { plan: {}, b: { valid: true }, hidden: new Set() }
const scene = () => ({
  bounds: { min: [-125, -125, -76], max: [125, 125, 125] },
  tray: { plane: -36, channel: { at: [0, 0, -50] } },
  obstacles: [] as { min: number[]; max: number[] }[],
})
function install(
  routing = {},
  fanHub: object | null = bank,
  seats: object[] = fans,
  ports = headers,
  space = scene(),
) {
  const chassis = { mounts: { fans: seats }, fanHub }
  const result = { rows: {}, v: { board: {}, chassis }, fit: { case: {} }, unplaced: new Set() }
  const lines = fanLeadLines(result, layout, {}, { routing }, ports, space)
  const ledger = JSON.parse(JSON.stringify(serializeFanLines(lines)))
  return { lines, state: fanWiringState(ledger, routing), space }
}

test('one real hub, one board return, one user-selectable RPM channel', () => {
  const original = install()
  assert.equal(original.state.needsPower, true)
  assert.equal(original.state.hubFans, 2)
  assert.equal(original.state.groups[0].amps, 0.7)
  assert.equal(original.state.groups[0].tach, 'front')
  const { lines, state } = install({ headers: { hub: 'SYS2' }, rpm: { hub: 'rear' } })
  assert.equal(lines.length, 3)
  assert.equal(lines[0].control, true)
  assert.equal(lines[0].header, 'SYS2')
  assert.equal(lines[0].cores, 2)
  assert.equal(lines[1].feedback, false)
  assert.equal(lines[2].feedback, true)
  assert.equal(lines[2].header, 'Bank FG')
  assert.deepEqual(state.errors, [])
  assert.equal(state.groups[0].tach, 'rear')
})

test('the NA-FH1 passes RPM only through its keyed first port in legacy case data', () => {
  const ports = bank.ports.map((p, i) => ({ ...p, tach: undefined, id: 'pwm-' + (i + 1) })).reverse()
  const hub = { ...bank, id: 'na-fh1', ports }
  assert.equal(install({}, hub).state.groups[0].tach, 'front')
  assert.equal(install({ rpm: { hub: 'rear' } }, hub).state.groups[0].tach, 'rear')
  assert.equal(install({}, { ...bank, ports }).state.groups[0].tach, undefined)
  assert.equal(
    install({}, { ...hub, ports: ports.map((p) => ({ ...p, tach: false })) }).state.groups[0].tach,
    undefined,
  )
})

test('unregistered blowers show unknown pins without reserving any socket', () => {
  const seats = [1, 2, 3].map((n) => ({
    id: 'top-' + n,
    label: 'Blower ' + n,
    installed: ['blower-' + n],
    lead: n === 3 ? { pins: 3 } : { note: 'Only the rack is documented' },
  }))
  const { lines, state } = install({}, bank, seats)
  assert.deepEqual(
    lines.map((l: { cores: number | null }) => l.cores),
    [null, null, 3],
  )
  assert.deepEqual(
    state.fans.map((f: { pins: number | null }) => f.pins),
    [null, null, 3],
  )
  for (const l of lines) {
    assert.equal(l.unassessed, true)
    assert.equal(l.header, undefined)
  }
  assert.equal(state.needsPower, false)
  assert.equal(state.hubFans, 0)
})

test('moving all fans off the hub releases its motherboard and power connections', () => {
  const targets = { front: 'direct', rear: 'direct' }
  const { lines, state } = install({ targets, headers: { rear: 'SYS1' } })
  assert.equal(lines.length, 2)
  assert.equal(lines[0].header, 'SYS2')
  assert.equal(lines[1].header, 'SYS1')
  assert.equal(state.needsPower, false)
  const collision = install({ targets, headers: { front: 'SYS1', rear: 'SYS1' } })
  assert.match(collision.state.errors[0], /重复/)
  assert.ok(collision.lines[1].unavailable)
  assert.equal(collision.lines[1].header, undefined)
  assert.ok(install({ targets: { front: 'hub' } }, null).state.errors.length)
})

test('a two-way splitter uses one header and reserves its housing only when selected', () => {
  const config = { targets: { front: 'B', rear: 'B' }, rpm: { B: 'rear' }, headers: { B: 'SYS1' } }
  const { lines, state, space } = install(config, null, fans, [headers[0]!])
  assert.deepEqual(state.errors, [])
  assert.equal(lines.length, 3)
  assert.equal(lines[0].feedback, false)
  assert.equal(lines[1].feedback, true)
  assert.equal(lines[2].adapter, 'B')
  assert.equal(lines[2].header, 'SYS1')
  assert.equal(lines[2].amps, 0.7)
  assert.equal(lines[2].splitter.ends.length, 2)
  assert.deepEqual(space.obstacles, [lines[2].splitter.volume])
  assert.equal(install({}, null).space.obstacles.length, 0)
  const closed = scene()
  closed.obstacles.push(closed.bounds)
  const failed = install(config, null, fans, headers, closed)
  assert.match(failed.lines[0].unavailable, /净空/)
  assert.equal(failed.lines.length, 2)
})

test('known current limits, unknown loads and passive branch counts are distinct', () => {
  const targets = { front: 'A', rear: 'A', spare: 'A' }
  const excess = install({ targets }, null, fans, [{ ...headers[0]!, amps: 0.6 }])
  assert.match(excess.state.errors[0], /0.7 A/)
  assert.equal(excess.space.obstacles.length, 0)
  const third = install({ targets }, null, [...fans, motor('spare', 0.1)])
  assert.match(third.state.errors[0], /两个/)
  assert.equal(third.lines.length, 3)
  const unknown = install({ targets }, null, [motor('rear', null), motor('front', 0.3)])
  assert.equal(unknown.lines[2].amps, null)
  assert.match(unknown.state.alerts[0], /电流/)
  const limited = install({}, { ...bank, maxOutputWatts: 6 })
  assert.equal(limited.state.hubFans, 1)
  assert.equal(limited.state.used.length, 2)
  assert.equal(limited.state.groups[0].capacity, 0.5)
})

test('PWM-only feedback stays empty when only a DC motor is fitted', () => {
  const dc = { ...bank, requiresPwmTach: true }
  const { lines, state } = install({}, dc, [motor('rear', 0.2, 3)])
  assert.equal(state.groups[0].tach, undefined)
  assert.equal(lines[1].header, 'Bank Aux')
  assert.equal(lines[1].feedback, false)
  assert.match(state.alerts[0], /测速/)
})

test('a loose splitter rolls with the two leads without switching the chosen RPM signal', async () => {
  const { splitterSeat } = await load('fan-splitter')
  const a = [-85, 73, 12],
    b = [95, 17, 12]
  const seat = (list: number[][], outputs = 2) =>
    splitterSeat(scene(), { id: 'C', tach: 'second', outputs }, list, [62, -60, -15], [])
  const one = seat([a, b]),
    two = seat([b, a])
  assert.equal(one.tach, two.tach)
  assert.deepEqual(one.volume, two.volume)
  assert.deepEqual(one.ends, [...two.ends].reverse())
  assert.equal(one.up[2], -two.up[2])
  const cost = (x: number[], y: number[]) => x.reduce((n, s, i) => n + (s - y[i]!) ** 2, 0)
  const [left, right] = one.ends
  assert.ok(cost(a, left) + cost(b, right) < cost(a, right) + cost(b, left))
  assert.deepEqual(seat([a, b], 3).ends, seat([b, a], 3).ends)
  assert.deepEqual(seat([a]).up, [0, 0, 1])
})
