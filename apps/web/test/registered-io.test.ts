import type {
  IoLayer,
  HardwareProduct,
  BoardProfile,
  ModelData,
  TraceLink,
  Triple,
  TracePlan,
  BoardPhysical,
  BoardHub,
  ActiveEdge,
} from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { bindIoLayer } from '@partscope/renderer/boards/io-evidence'
import { planForView, chainLabels } from '@partscope/renderer/boards/trace-layout'
import { sessionFor, routePlan, validateProfile } from '@partscope/renderer/boards/board'
type BoardFixture = Omit<HardwareProduct, '_bundle' | 'profile' | 'data'> & {
  profile: BoardProfile
  data: ModelData & BoardPhysical
}
const { p: raw, layer }: { p: BoardFixture; layer: IoLayer } = JSON.parse(
  fs.readFileSync(new URL('./fixtures/edition20-io.json', import.meta.url), 'utf8'),
)
const p = { ...raw, _bundle: { version: '1.0.0', source: 'fixture' } }
assert.equal(bindIoLayer(p, layer), true)
const d = p.profile,
  s = sessionFor(d, {})
const draw = (kind: string, key?: string) => {
  const view = planForView(s, kind, 0, key)
  assert.ok('chain' in view)
  return view
}
const trace = (kind: string, key?: string) =>
  draw(kind, key).links.map((l) => [l.key, l.pcie ? l.paths.length : l.speed])
test('EDITION 20 • E28013 p.86 的双桥级联与切换器', () => {
  assert.deepEqual(validateProfile(d, p.data), [])
  assert.equal(bindIoLayer(p, layer), false)
  assert.deepEqual(trace('pch'), [
    ['up', 4],
    ['down', 4],
  ])
  for (const [id, width] of [
    ['lan', 1],
    ['lan2', 1],
    ['wifi', 1],
    ['d2', 2],
  ] as const) {
    assert.deepEqual(trace('pch', id), [
      ['up', 4],
      ['down', 4],
      [id, width],
    ])
  }
  for (const id of ['m3', 'd1'])
    assert.deepEqual(trace('pch', id), [
      ['up', 4],
      ['sw1', 4],
      [id, 4],
    ])
  for (const id of ['m4', 'm5'])
    assert.deepEqual(trace('pch', id), [
      ['up', 4],
      ['down', 4],
      ['sw2', 4],
      [id, 4],
    ])
  assert.deepEqual(trace('cpu', 'peg'), [['peg', 16]])
  assert.equal(required(required(draw('cpu', 'peg').links[0]).hops).length, 8)
  assert.equal(required(draw('cpu', 'peg').gates[0]).side, 'back')
  assert.equal(required(draw('cpu', 'peg').gates[0]).slots.length, 4)
  assert.equal(required(required(draw('cpu', 'usb4').links[0]).hops).length, 4)
  assert.deepEqual(trace('pch', 'lower'), [
    ['up', 4],
    ['lower', 4],
  ])
  assert.ok(chainLabels(s, draw('pch', 'lower').chain).includes('Q-SW'))
  assert.deepEqual(draw('pch', 'lower').gates, [])
  assert.equal(
    draw('pch', 'lower').tags.some((t) => t.label.includes('Q-SW')),
    false,
  )
  assert.equal(draw('pch', 'm4').tags.filter((t) => t.inferred).length, 3)
  assert.equal(required(s.edges.sw1).inferred, false)
  assert.equal(required(s.edges.usb16).inferred, true)
  assert.deepEqual(planForView(s, 'ram').links, routePlan(s, 'ram').links)
})
const distance = (a: Triple, b: Triple, o: Triple) => {
  const x = b[0] - a[0],
    y = b[1] - a[1]
  const t = Math.min(1, Math.max(0, ((o[0] - a[0]) * x + (o[1] - a[1]) * y) / (x * x + y * y || 1)))
  return Math.hypot(a[0] + t * x - o[0], a[1] + t * y - o[1])
}
const det = (a: Triple, b: Triple, c: Triple) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
test('所有平台及分配模式分别验证 Lane 数、封装必经点与禁布区', () => {
  const unique = new Map<Triple[][], TraceLink>()
  for (const { when } of d.variants) {
    const session = sessionFor(d, { values: when })
    for (const kind of Object.keys(d.routes)) {
      const initial = planForView(session, kind)
      assert.ok('choices' in initial)
      for (const value of new Set(['', ...(initial.choices || []).map((o) => o.value)])) {
        const view: TracePlan = value ? planForView(session, kind, 0, value) : initial
        for (const link of view.links) {
          const e: ActiveEdge | BoardHub | undefined =
            session.edges[link.key] || d.hubs.find((h) => h.key === link.key)
          assert.ok(e && !e.off)
          if (link.pcie) assert.equal(link.paths.length, e.lanes)
          if ('mux' in e && e.mux && link.pcie) assert.equal(required(link.hops).length, e.mux.sw)
          if (link.spaced) unique.set(link.paths, link)
          for (const hop of link.hops || []) {
            const gate = required(d.muxes[hop.gate]),
              slot = required(gate.packages[required(hop.package)])
            const path = required(link.paths[hop.lane]),
              pt = required(path[required(hop.at)])
            assert.ok(required(hop.at) > 0 && required(hop.at) < path.length - 1)
            for (const i of [0, 1] as const) assert.ok(Math.abs(pt[i] - slot.center[i]) <= slot.size[i] / 2)
            assert.equal(pt[2], slot.center[2])
          }
        }
      }
    }
  }
  for (const [paths, l] of unique) {
    for (const [i, path] of paths.entries())
      for (let j = 1; j < path.length; j++) {
        const a = required(path[j - 1]),
          b = required(path[j]),
          dx = Math.abs(a[0] - b[0]),
          dy = Math.abs(a[1] - b[1])
        assert.ok(Math.min(dx, dy, Math.abs(dx - dy)) < 1e-5, l.key)
        for (const { origin } of required(d.mounts)) assert.ok(distance(a, b, origin) > 4.6, l.key)
        for (const [k, q] of paths.entries())
          if (i !== k)
            for (let m = 0; m < q.length; m++) {
              assert.ok(distance(a, b, required(q[m])) > 0.9, l.key + ' ' + i + '/' + k)
              if (!m) continue
              const c = required(q[m - 1]),
                v = required(q[m])
              assert.ok(
                det(a, b, c) * det(a, b, v) >= 0 || det(c, v, a) * det(c, v, b) >= 0,
                l.key + ' 线束自交',
              )
            }
      }
  }
  assert.ok(unique.size >= 40)
})
test('长槽 ×8/×8 与 USB4 平分、强制磁盘 ×4 的两种路径', () => {
  const split = sessionFor(d, {
    values: { platform: 'full', graphics: 'dual', storage: 'split', limit: 'auto' },
  })
  const route = (key: string) => required(planForView(split, 'cpu', 0, key).links[0])
  assert.equal(required(route('peg').hops).length, 0)
  assert.equal(required(route('peg2').hops).length, 8)
  assert.equal(required(route('usb4').hops).length, 2)
  assert.equal(required(route('m2').hops).length, 2)
  assert.ok(chainLabels(split, required(split.edges.peg2).chain).includes('Q-SW'))
  const disk = sessionFor(d, { values: { ...split.values, storage: 'disk' } })
  assert.equal(required(required(planForView(disk, 'cpu', 0, 'm2').links[0]).hops).length, 4)
  assert.ok(planForView(disk, 'usb4').links.every((l) => !['usb4', 'ec1', 'ec2'].includes(l.key)))
})
