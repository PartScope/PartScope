import type { AssemblyAssets, RigFields, HardwareProduct } from '@partscope/fit/types'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { inventory } from '@partscope/fit/inventory'
import { evaluate } from '@partscope/fit/selection'
import { plan } from '@partscope/fit/placement'
import { inspectChassis } from '../tools/ps/chassis.ts'

// A non-centred fixture with an intentionally stale nominal board Z.
// The top of each standoff is at -2, so the 1.8 mm PCB face sits at -0.2 mm.
const owners = { components: ['tray', 'panel'].map((id) => ({ id })) }
const shell = {
  version: 1,
  layout: 'direct',
  revision: 'test',
  center: [0, 0, 0],
  size: [360, 340, 160],
  maxAir: 70,
  maxGpu: 240,
  gpuH: 120,
  gpuD: 40,
  formats: ['Micro-ATX'],
  power: ['SFX'],
  maxPsu: 125,
  topRad: 0,
  fanSizes: [],
  fanPos: '无',
  desc: '',
  manual: 'https://example.test/case',
  groups: { open: ['panel'], frame: ['panel'] },
  sideInnerZ: { positive: 72, negative: -40 },
  mounts: {
    board: {
      at: [-120, 121, 1],
      owner: 'tray',
      trayZ: -8,
      holes: [
        [-110, 111, -2],
        [80, 111, -2],
        [-110, -65, -2],
      ],
      io: { min: [-125, -30, 0], max: [-120, 100, 42] },
      trayWindows: [{ id: 'top', min: [-103, 88], max: [-90, 101] }],
    },
    gpu: { at: [-118, 10, 8], slots: 4 },
    psu: { at: [118, 120, 0], into: [0, -1, 0], across: [1, 0, 0] },
    fans: [],
  },
}
const parsed = required(inspectChassis(shell, owners).body)
type RearHeader = NonNullable<NonNullable<RigFields['rules']>['frame']['rearConnectors']>[number]
const header: RearHeader = {
  id: 'PWR24',
  pins: 24,
  source: 'Fixture',
  at: [22.5, 25, -14],
  out: [0, 0, -1],
  box: { min: [17, 20, -14], max: [30, 33, -1.8] },
  straight: { grade: 'verified', inferred: false, min: [16, 19, -38.4], max: [31, 34, -14] },
}
const board = {
  shape: 'Micro-ATX',
  w: 244,
  h: 244,
  mount: {
    cpu: { min: [80, 80, 0], max: [115, 115, 8] },
    thickness: 1.8,
    width: 244,
    height: 244,
    holes: [
      [10, -10],
      [200, -10],
      [10, -186],
    ],
    outliers: [{ id: 'PWR24', min: [17, -33, -14], max: [30, -20, -1.8] }],
  },
  rules: {
    frame: {
      rearConnectors: [header],
      trayWindows: [
        { key: 'template', label: 'Template', ids: ['PWR24'], min: [0, 0, 0], max: [244, 244, 0] },
      ],
    },
  },
} satisfies RigFields
type Shell = typeof parsed
type Mount = Shell['mounts']['board']
type Aperture = NonNullable<Mount['trayWindows']>[number]
type Edit = (mount: Mount, header: RearHeader, shell: Shell, draft: typeof board) => void
type EditWindow = (mount: Mount, aperture: Aperture) => void
function run(edit: Edit = () => {}, chassis = 'case') {
  const h = structuredClone(parsed),
    b = structuredClone(board)
  edit(h.mounts.board, required(b.rules.frame.rearConnectors[0]), h, b)
  const defaults = { tags: [], specs: [], parts: [], _bundle: { source: 'fixture', version: '1.0.0' } }
  const catalog: HardwareProduct[] = [
    { ...defaults, id: 'main', type: 0, brand: 'Fixture', name: 'Board', rig: { name: 'Board', info: b } },
    { ...defaults, id: 'case', type: 7, brand: 'Fixture', name: 'Shell', chassis: h },
  ]
  const config = { board: 'main', chassis }
  const index = inventory(catalog),
    result = evaluate(index, config)
  const assets = {
    board: {
      data: {
        dimensions: { width: 244, height: 244 },
        components: [{ id: 'PCB', center: [122, 122, -0.9], size: [244, 244, 1.8] }],
      },
    },
  } satisfies AssemblyAssets
  const layout = plan(result, assets, config)
  const info = result.fit.rearConnectors
  return {
    result,
    info,
    layout,
    first: info?.ports[0],
    issues: result.issues.filter((q) => q.label.includes('背插')),
  }
}

test('A chassis declaration survives the workshop parser and rejects unusable aperture records', () => {
  const parse = (edit: EditWindow) => {
    const h = structuredClone(parsed)
    edit(h.mounts.board, required(h.mounts.board.trayWindows?.[0]))
    return inspectChassis(h, owners)
  }
  assert.deepEqual(required(parse((_, w) => (w.backZ = -35)).body).mounts.board.trayWindows, [
    { id: 'top', min: [-103, 88], max: [-90, 101], backZ: -35 },
  ])
  assert.equal('trayWindows' in required(parse((m) => delete m.trayWindows).body).mounts.board, false)
  assert.deepEqual(required(parse((m) => (m.trayWindows = [])).body).mounts.board.trayWindows, [])
  for (const edit of [
    (m) => delete m.trayZ,
    (m, w) => required(m.trayWindows).push(w),
    (_: unknown, w) => (w.max[1] = w.min[1]),
    (_: unknown, w) => (w.min[0] = NaN),
    (_: unknown, w) => (w.min[0] = -250),
    (_: unknown, w) => (w.backZ = -8),
    (_: unknown, w) => (w.backZ = -95),
  ] satisfies EditWindow[])
    assert.ok(parse(edit).issues.length)
})

test('XY inversion, real PCB thickness, latch width and axial clearance are measured separately', () => {
  const { result, info, first, layout } = run()
  assert.ok(info != null)
  assert.equal(info.opening, 'ok')
  assert.equal(info.straight, 'ok')
  assert.ok(first != null)
  assert.deepEqual(first.body.min.slice(0, 2), [-103, 88])
  assert.deepEqual(first.body.max.slice(0, 2), [-90, 101])
  assert.deepEqual(first.straight, {
    inferred: false,
    obstructed: false,
    available: 25.8,
    required: 24.4,
    free: 1.4,
    backZ: -40,
  })
  assert.ok(layout.plan.board)
  assert.ok(result.fit.case != null)
  assert.equal(result.fit.case.trayGap, undefined)
  const local = run((m) => (required(m.trayWindows?.[0]).backZ = -36))
  assert.equal(required(local.info).straight, 'bad')
  assert.equal(required(required(local.first).straight).free, -2.6)
  assert.ok(local.layout.plan.board)
  assert.match(required(local.issues.find((q) => q.level === 'bad')).text, /PWR24.*不足 2.6 mm/)
  const exact = run((m) => (required(m.trayWindows?.[0]).backZ = -38.6))
  assert.equal(required(exact.info).straight, 'ok')
  assert.equal(required(required(exact.first).straight).free, 0)
  const clipped = run((m) => (required(m.trayWindows?.[0]).backZ = -70))
  assert.equal(required(required(clipped.first).straight).backZ, -40)
})

test('The aperture contains the whole footprint, including corners and internal webs', () => {
  for (const edit of [
    (m) => (m.trayWindows = []),
    (m) => (required(m.trayWindows?.[0]).min[0] += 0.01),
    (m) => (required(m.trayWindows?.[0]).min[1] += 1),
    (m) => (required(m.trayWindows?.[0]).max[0] -= 1),
    (m) => (required(m.trayWindows?.[0]).max[1] -= 1),
    (m) =>
      (m.trayWindows = [
        { id: 'a', min: [-103, 88], max: [-96, 101] },
        { id: 'b', min: [-95.9, 88], max: [-90, 101] },
      ]),
    (m) =>
      (m.trayWindows = [
        { id: 'a', min: [-103, 88], max: [-90, 92] },
        { id: 'b', min: [-103, 93], max: [-90, 101] },
      ]),
  ] satisfies Edit[]) {
    const { info, layout, result } = run(edit)
    assert.equal(required(info).opening, 'bad')
    assert.ok(result.unplaced.has('board'))
    assert.equal(layout.plan.board, undefined)
  }
  const joined = run(
    (m) =>
      (m.trayWindows = [
        { id: 'b', min: [-96, 88], max: [-90, 101] },
        { id: 'a', min: [-103, 88], max: [-96, 101] },
      ]),
  )
  assert.equal(required(joined.info).opening, 'ok')
})

test('A shallow body can clear solid metal while its mating plug still needs an opening', () => {
  const edit: Edit = (m, s) => {
    s.box.min[2] = s.at[2] = s.straight.max[2] = -6
    s.straight.min[2] = -25
    m.trayWindows = []
  }
  const { info, first } = run(edit)
  assert.ok(info != null)
  assert.equal(info.opening, 'ok')
  assert.equal(info.straight, 'bad')
  assert.equal(required(required(first).straight).obstructed, true)
  assert.equal(
    required(
      run((m, s, h, b) => {
        edit(m, s, h, b)
        s.straight.inferred = true
      }).info,
    ).straight,
    'check',
  )
  const admitted = run((m, s, h, b) => {
    edit(m, s, h, b)
    m.trayWindows = [{ id: 'wide', min: [-104, 87], max: [-89, 102] }]
  })
  assert.equal(required(admitted.info).straight, 'ok')
  const panel = run((m, s, h) => (required(h.sideInnerZ).negative = -11))
  assert.equal(required(panel.first).panel, true)
  assert.ok(panel.result.unplaced.has('board'))
})

test('A board template, missing depth and simulated plugs do not constitute verified evidence', () => {
  for (const edit of [
    (m) => delete m.trayWindows,
    (m) => delete m.trayZ,
    (_: unknown, s) => (s.out = [1, 0, 0]),
    (_: unknown, s) => (s.box.max[0] = NaN),
  ] satisfies Edit[]) {
    const { result, info, issues } = run(edit)
    assert.equal(required(info).opening, 'check')
    assert.ok(issues.some((q) => q.level === 'check' && q.label.includes('开窗')))
    assert.ok(!result.unplaced.has('board'))
  }
  assert.equal(required(run(() => {}, 'northxl').info).opening, 'check')
  assert.equal(required(run((m, s, h) => delete h.sideInnerZ).info).straight, 'check')
  assert.equal(
    required(
      run((m, s, h) => {
        delete h.sideInnerZ
        m.trayWindows = [{ id: 'a', min: [-110, 80], max: [-80, 110], backZ: -60 }]
      }).info,
    ).straight,
    'ok',
  )
  assert.equal(required(run((m, s) => Reflect.deleteProperty(s, 'straight')).info).straight, 'check')
  const trial = run((m, s) => {
    s.straight.grade = 'inferred'
    required(m.trayWindows?.[0]).backZ = -32
  })
  assert.equal(required(trial.info).straight, 'check')
  assert.ok(trial.issues.some((q) => q.level === 'check' && q.text.includes('不足')))
  assert.ok(!trial.result.unplaced.has('board'))
})

test('Only matching backside sockets leave the generic plane test. Normal boards keep their result', () => {
  const missing = run((m) => delete m.trayWindows)
  assert.equal(
    missing.result.issues.filter((q) => q.text.includes('PWR24') && q.text.includes('平面 6.2 mm')).length,
    1,
  )
  assert.equal(
    missing.result.issues.some((q) => q.label === '背面净空临界'),
    false,
  )
  const front = run((m, s, h, b) => {
    Reflect.deleteProperty(b.rules.frame, 'rearConnectors')
    m.trayWindows = []
  })
  assert.equal(front.info, undefined)
  assert.equal(front.issues.length, 0)
  assert.ok(front.result.fit.case != null)
  assert.equal(front.result.fit.case.trayGap, -6.2)
  assert.ok(front.layout.plan.board)
  const backplate = run((m, s, h, b) =>
    b.mount.outliers.push({ id: 'plate', min: [45, -95, -7.4], max: [50, -88, -1.8] }),
  )
  assert.ok(backplate.result.fit.case != null)
  assert.equal(backplate.result.fit.case.trayGap, 0.4)
  assert.ok(backplate.result.issues.some((q) => q.text.includes('plate')))
  const wrong = run((m, s, h) => (h.formats = ['Mini-ITX']))
  assert.equal(wrong.info, undefined)
  assert.ok(wrong.result.unplaced.has('board'))
})

test('Each plug uses its own local stop and a hard failure cites the measured plug', () => {
  const pair: Edit = (m, s, h, b) => {
    s.straight.grade = 'inferred'
    required(m.trayWindows?.[0]).backZ = -28
    const other = structuredClone(s)
    other.id = 'USB'
    other.at[0] += 40
    for (const point of [other.box.min, other.box.max, other.straight.min, other.straight.max]) point[0] += 40
    other.straight.grade = 'verified'
    b.rules.frame.rearConnectors.push(other)
    required(m.trayWindows).push({ id: 'edge', min: [-63, 88], max: [-50, 101], backZ: -36 })
  }
  const two = run(pair)
  assert.ok(two.info != null)
  assert.equal(two.info.opening, 'ok')
  assert.equal(two.info.straight, 'bad')
  assert.deepEqual(
    two.info.ports.map((q) => required(q.straight).free),
    [-10.6, -2.6],
  )
  assert.match(required(two.issues.find((q) => q.level === 'bad')).text, /USB.*不足 2.6 mm/)
  const one = run((m, ...args) => {
    pair(m, ...args)
    required(m.trayWindows).pop()
  })
  assert.deepEqual(
    required(one.info).ports.map((q) => q.blocked),
    [false, true],
  )
  assert.ok(one.result.unplaced.has('board'))
})
