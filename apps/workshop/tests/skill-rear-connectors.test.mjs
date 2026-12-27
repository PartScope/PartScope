import assert from 'node:assert/strict'
import test from 'node:test'
import { inventory } from '@partscope/fit/inventory'
import { evaluate } from '@partscope/fit/selection'
import { plan } from '@partscope/fit/placement'
import { inspectChassis } from '../tools/ps/chassis.mjs'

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
const header = {
  id: 'PWR24',
  at: [22.5, 25, -14],
  out: [0, 0, -1],
  box: { min: [17, 20, -14], max: [30, 33, -1.8] },
  straight: { min: [16, 19, -38.4], max: [31, 34, -14] },
}
const board = {
  shape: 'Micro-ATX',
  w: 244,
  h: 244,
  mount: {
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
    frame: { rearConnectors: [header], trayWindows: [{ key: 'template', min: [0, 0], max: [244, 244] }] },
  },
}
function run(edit = () => {}, chassis = 'case') {
  const h = structuredClone(shell),
    b = structuredClone(board)
  edit(h.mounts.board, b.rules.frame.rearConnectors[0], h, b)
  const catalog = [
    { id: 'main', type: 0, brand: 'Fixture', name: 'Board', rig: { info: b } },
    { id: 'case', type: 7, brand: 'Fixture', name: 'Shell', chassis: h },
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
  }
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
  const parse = (edit) => {
    const h = structuredClone(shell)
    edit(h.mounts.board, h.mounts.board.trayWindows[0])
    return inspectChassis(h, owners)
  }
  assert.deepEqual(parse((_, w) => (w.backZ = -35)).body.mounts.board.trayWindows, [
    { id: 'top', min: [-103, 88], max: [-90, 101], backZ: -35 },
  ])
  assert.equal('trayWindows' in parse((m) => delete m.trayWindows).body.mounts.board, false)
  assert.deepEqual(parse((m) => (m.trayWindows = [])).body.mounts.board.trayWindows, [])
  for (const edit of [
    (m) => delete m.trayZ,
    (m, w) => m.trayWindows.push(w),
    (_, w) => (w.max[1] = w.min[1]),
    (_, w) => (w.min[0] = NaN),
    (_, w) => (w.min[0] = -250),
    (_, w) => (w.backZ = -8),
    (_, w) => (w.backZ = -95),
  ])
    assert.ok(parse(edit).issues.length)
})

test('XY inversion, real PCB thickness, latch width and axial clearance are measured separately', () => {
  const { result, info, first, layout } = run()
  assert.equal(info.opening, 'ok')
  assert.equal(info.straight, 'ok')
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
  assert.equal(result.fit.case.trayGap, undefined)
  const local = run((m) => (m.trayWindows[0].backZ = -36))
  assert.equal(local.info.straight, 'bad')
  assert.equal(local.first.straight.free, -2.6)
  assert.ok(local.layout.plan.board)
  assert.match(local.issues.find((q) => q.level === 'bad').text, /PWR24.*不足 2.6 mm/)
  const exact = run((m) => (m.trayWindows[0].backZ = -38.6))
  assert.equal(exact.info.straight, 'ok')
  assert.equal(exact.first.straight.free, 0)
  const clipped = run((m) => (m.trayWindows[0].backZ = -70))
  assert.equal(clipped.first.straight.backZ, -40)
})

test('The aperture contains the whole footprint, including corners and internal webs', () => {
  for (const edit of [
    (m) => (m.trayWindows = []),
    (m) => (m.trayWindows[0].min[0] += 0.01),
    (m) => (m.trayWindows[0].min[1] += 1),
    (m) => (m.trayWindows[0].max[0] -= 1),
    (m) => (m.trayWindows[0].max[1] -= 1),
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
  ]) {
    const { info, layout, result } = run(edit)
    assert.equal(info.opening, 'bad')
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
  assert.equal(joined.info.opening, 'ok')
})

test('A shallow body can clear solid metal while its mating plug still needs an opening', () => {
  const edit = (m, s) => {
    s.box.min[2] = s.at[2] = s.straight.max[2] = -6
    s.straight.min[2] = -25
    m.trayWindows = []
  }
  const { info, first } = run(edit)
  assert.equal(info.opening, 'ok')
  assert.equal(info.straight, 'bad')
  assert.equal(first.straight.obstructed, true)
  assert.equal(
    run((m, s) => {
      edit(m, s)
      s.straight.inferred = true
    }).info.straight,
    'check',
  )
  const admitted = run((m, s) => {
    edit(m, s)
    m.trayWindows = [{ id: 'wide', min: [-104, 87], max: [-89, 102] }]
  })
  assert.equal(admitted.info.straight, 'ok')
  const panel = run((m, s, h) => (h.sideInnerZ.negative = -11))
  assert.equal(panel.first.panel, true)
  assert.ok(panel.result.unplaced.has('board'))
})

test('A board template, missing depth and simulated plugs do not constitute verified evidence', () => {
  for (const edit of [
    (m) => delete m.trayWindows,
    (m) => delete m.trayZ,
    (_, s) => (s.out = [1, 0, 0]),
    (_, s) => (s.box.max[0] = NaN),
  ]) {
    const { result, info, issues } = run(edit)
    assert.equal(info.opening, 'check')
    assert.ok(issues.some((q) => q.level === 'check' && q.label.includes('开窗')))
    assert.ok(!result.unplaced.has('board'))
  }
  assert.equal(run(() => {}, 'northxl').info.opening, 'check')
  assert.equal(run((m, s, h) => delete h.sideInnerZ).info.straight, 'check')
  assert.equal(
    run((m, s, h) => {
      delete h.sideInnerZ
      m.trayWindows = [{ id: 'a', min: [-110, 80], max: [-80, 110], backZ: -60 }]
    }).info.straight,
    'ok',
  )
  assert.equal(run((m, s) => delete s.straight).info.straight, 'check')
  const trial = run((m, s) => {
    s.straight.grade = 'inferred'
    m.trayWindows[0].backZ = -32
  })
  assert.equal(trial.info.straight, 'check')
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
    delete b.rules.frame.rearConnectors
    m.trayWindows = []
  })
  assert.equal(front.info, undefined)
  assert.equal(front.issues.length, 0)
  assert.equal(front.result.fit.case.trayGap, -6.2)
  assert.ok(front.layout.plan.board)
  const backplate = run((m, s, h, b) =>
    b.mount.outliers.push({ id: 'plate', min: [45, -95, -7.4], max: [50, -88, -1.8] }),
  )
  assert.equal(backplate.result.fit.case.trayGap, 0.4)
  assert.ok(backplate.result.issues.some((q) => q.text.includes('plate')))
  const wrong = run((m, s, h) => (h.formats = ['Mini-ITX']))
  assert.equal(wrong.info, undefined)
  assert.ok(wrong.result.unplaced.has('board'))
})

test('Each plug uses its own local stop and a hard failure cites the measured plug', () => {
  function pair(m, s, h, b) {
    s.straight.grade = 'inferred'
    m.trayWindows[0].backZ = -28
    const other = structuredClone(s)
    other.id = 'USB'
    other.at[0] += 40
    for (const point of [other.box.min, other.box.max, other.straight.min, other.straight.max]) point[0] += 40
    other.straight.grade = 'verified'
    b.rules.frame.rearConnectors.push(other)
    m.trayWindows.push({ id: 'edge', min: [-63, 88], max: [-50, 101], backZ: -36 })
  }
  const two = run(pair)
  assert.equal(two.info.opening, 'ok')
  assert.equal(two.info.straight, 'bad')
  assert.deepEqual(
    two.info.ports.map((q) => q.straight.free),
    [-10.6, -2.6],
  )
  assert.match(two.issues.find((q) => q.level === 'bad').text, /USB.*不足 2.6 mm/)
  const one = run((m, ...args) => {
    pair(m, ...args)
    m.trayWindows.pop()
  })
  assert.deepEqual(
    one.info.ports.map((q) => q.blocked),
    [false, true],
  )
  assert.ok(one.result.unplaced.has('board'))
})
