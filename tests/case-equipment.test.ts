import {
  boardInfo,
  caseMounts,
  fanMount,
  sampleBoardFrame,
  sampleCase,
  sampleEvaluation,
  sampleInventory,
  terminalWire,
  xy,
  xyz,
} from './fit-fixtures.ts'
import type { CaseFit } from '@partscope/fit/types'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
const { Vector3: V, Quaternion } = await import('three')
const { caseEquipment, displayLeads, leadRoot } = await import('../packages/fit/src/case-equipment.ts')
const { powerPosition, matchesPowerPosition, mountFor } = await import('../packages/fit/src/case-fit.ts')
const { fanLeadLines } = await import('../packages/fit/src/fan-leads.ts')
const { frontLines } = await import('../packages/fit/src/front-io.ts')
const { replace } = await import('../packages/fit/src/selection.ts')
const { solveFlexible } = await import('../packages/fit/src/flex.ts')
type Circuit = { header?: string; control?: boolean; unassessed?: boolean }

const small = { watts: 750, factor: 'SFX', size: xyz(100, 63.5, 125) }
const large = { watts: 850, factor: 'ATX', size: xyz(150, 86, 150) }
const psu = {
  at: xyz(1, 2, 3),
  into: xyz(1, 0, 0),
  across: xyz(0, 0, 1),
  positions: [
    { offset: xyz(0, 0, 0), id: 'full', label: 'Full', factors: ['ATX'], depth: xy(120, 160) },
    { offset: xyz(0, 0, 0), id: 'slim', label: 'Slim', factors: ['SFX', 'SFX-L'], depth: xy(90, 130) },
  ],
}
test('explicit PSU replacement releases only incompatible pins and never edits the saved snapshot', () => {
  const frame = {
    ...sampleCase(),
    layout: 'direct' as const,
    power: ['ATX', 'SFX', 'SFX-L'],
    mounts: { ...caseMounts(), psu },
  }
  const index = sampleInventory([
    { id: 'case', type: 7, chassis: frame },
    { id: 'small', type: 6, rig: { info: small } },
    { id: 'large', type: 6, rig: { info: large } },
  ])
  const saved = { chassis: 'case', psu: 'large', psuMount: 'full' }
  const choice = replace(saved, 'psu', 'small', index)
  assert.equal(choice.psuMount, undefined)
  assert.equal(required(powerPosition(frame, choice, small)).id, 'slim')
  assert.equal(required(powerPosition(frame, saved, small)).id, 'full')
  assert(!matchesPowerPosition(powerPosition(frame, saved, small), small))
  assert.equal(replace({ ...saved, psuMount: 'slim' }, 'psu', 'small', index).psuMount, 'slim')
  assert.equal(replace({ ...choice, psuMount: 'slim' }, 'psu', 'large', index).psuMount, undefined)
})

test('ATX conversion previews are scoped to ordinary rear mounts and known revisions', () => {
  const h = {
    ...sampleCase(),
    power: ['ATX'],
    mounts: {
      ...caseMounts(),
      psu: {
        ...psu,
        positions: [
          { ...required(psu.positions[0]), depth: xy(1, 200) },
          { offset: xyz(0, 0, 0), id: 'side', label: 'Side', into: xyz(0, 0, 1), factors: ['ATX'] },
        ],
      },
    },
  }
  assert.strictEqual(caseEquipment(h, 'unknown', small), h)
  const frame = caseEquipment(h, 'v-13bf6afcc2c247', small)
  assert.equal(required(powerPosition(frame, {}, small)).adapter, true)
  assert.deepEqual(mountFor(frame, {}, small).at, [2.5, 2, 3])
  assert(!matchesPowerPosition(powerPosition(frame, { psuMount: 'side' }, small), small))
  assert.deepEqual(h.mounts.psu.positions[0]?.factors, ['ATX'])
  assert.ok(frame.frontIO != null)
  assert.equal(frame.frontIO.length, 5)
  assert(displayLeads(frame).has('front-wires'))
})

test('Torrent Nano + SF1000 uses the included plate on each ATX stop with both hole patterns open', async () => {
  const frame = {
    ...sampleCase(),
    power: ['ATX'],
    mounts: {
      ...caseMounts(),
      psu: {
        ...psu,
        at: xyz(-203.4, 136, 0),
        owner: 'psu-window',
        fasteners: {
          length: 6,
          sheet: 1.5,
          points: [xy(45, 37), xy(-69, 27), xy(69, -37), xy(-69, -37)],
        },
        positions: ['atx', 'near', 'clear'].map((id) => ({
          id,
          offset: xyz(0, 0, 0),
          label: id,
          factors: ['ATX'],
          depth: xy(1, id === 'near' ? 172 : 200),
        })),
      },
    },
  }
  const source = structuredClone(frame)
  const sf = {
    ...small,
    screwChecks: {
      sha256: '6be692362b611813136f32aae4cf87e4f0b3efc159256e73548220f04b1cfec7',
      holes: [-56.5, 56.5].flatMap((u) => [-25.75, 0, 25.75].map((v) => ({ u, v }))),
    },
  }
  for (const hash of ['v-fb6e952e326f40', 'v-84503bbbe7b80c']) {
    const fitted = caseEquipment(frame, hash, sf)
    for (const id of ['atx', 'near', 'clear']) {
      const mount = mountFor(fitted, { psuMount: id }, small)
      assert.equal(required(mount.position).id, id)
      assert.equal(required(mount.position).adapter, true)
      assert.equal(required(mount.position).estimatedFace, true)
      assert.equal(required(mount.position?.adapterSpec).sku, 'CP-9020257')
      assert.deepEqual(mount.at, [-201.9, 136, 0])
      assert.deepEqual(required(mount.position).factors, ['ATX', 'SFX'])
    }
    for (const other of [
      small,
      { ...sf, factor: 'SFX-L' },
      { ...sf, screwChecks: { ...sf.screwChecks, sha256: 'unknown' } },
    ]) {
      const power = { ...small, factor: other.factor }
      assert(!matchesPowerPosition(powerPosition(caseEquipment(frame, hash, other), {}, power), power))
    }
  }
  const hash = 'v-84503bbbe7b80c'
  for (const override of [{ into: xyz(0, 0, 1) }, { adapter: false }]) {
    const no = {
      ...frame,
      mounts: {
        ...frame.mounts,
        psu: {
          ...frame.mounts.psu,
          positions: [{ ...required(frame.mounts.psu.positions[0]), ...override }],
        },
      },
    }
    assert(!matchesPowerPosition(powerPosition(caseEquipment(no, hash, sf), {}, small), small))
  }
  assert.deepEqual(frame, source)
  const { adapterPlateShape } = await import('../packages/renderer/src/assembly/psu-adapter.ts')
  const { Raycaster, ExtrudeGeometry, Mesh, MeshBasicMaterial, DoubleSide } = await import('three')
  const { adapterSpec } = required(powerPosition(caseEquipment(frame, hash, sf), {}, small))
  const shape = adapterPlateShape(adapterSpec)
  assert.equal(shape.holes.length, 11)
  assert.equal(adapterPlateShape().holes.length, 1)
  const mesh = new Mesh(
    new ExtrudeGeometry(shape, { depth: 1.5, bevelEnabled: false }),
    new MeshBasicMaterial({ side: DoubleSide }),
  )
  const solid = (x: number, y: number) =>
    new Raycaster(new V(x, y, 3), new V(0, 0, -1)).intersectObject(mesh).length > 0
  for (const [u, v] of [
    ...frame.mounts.psu.fasteners.points,
    ...sf.screwChecks.holes.map((h): [number, number] => [h.u, h.v]),
  ] as [number, number][]) {
    assert(!solid(-u, -v))
    assert(solid(-u + 2.5, -v))
  }
  assert(!solid(-50.75, -26.23))
  assert(!solid(-51.41, 13.76))
  mesh.geometry.dispose()
  mesh.material.dispose()
})

const vec: [number, number, number] = [0, 0, 1]
const layout = {
  plan: {},
  b: { ...sampleBoardFrame(), valid: true, q: new Quaternion(), point: (p: number[]) => new V(...p) },
  hidden: new Set<string>(),
  center: new V(),
}
const head = {
  id: 'SYS',
  seat: new V(70, 10, 0),
  axis: new V(0, 0, 1),
  up: new V(0, 1, 0),
  usage: 'chassis',
  pins: 4,
  amps: 1,
}
const chassis = {
  mounts: {
    fans: [
      {
        id: 'stock',
        label: 'Front',
        installed: ['motor'],
        lead: {
          at: xyz(0, 0, 0),
          fixed: [xyz(0, 0, -10), xyz(0, 0, 0)],
          axis: vec,
          pins: 4,
          amps: 0.35,
          wireLength: 500,
        },
      },
    ],
  },
}
function state<C>(h: C, c: Partial<CaseFit> = {}) {
  return { ...sampleEvaluation({ board: boardInfo() }, c), v: { board: boardInfo(), chassis: h } }
}
test('a stock motor takes a real PWM socket, reserves its captive lead, and disappears on removal', () => {
  const fans = fanLeadLines(state(chassis), layout, {}, {}, [head])
  assert.equal(fans.length, 1)
  assert.equal(required(fans[0]).header, 'SYS')
  assert.equal(required(fans[0]).budget, 477.3)
  assert.equal(required(solveFlexible(fans)[0]).report.ok, true)
  assert.equal(fanLeadLines(state(chassis, { removedFans: ['stock'] }), layout, {}, {}, [head]).length, 0)
  assert.equal(
    fanLeadLines(
      state(chassis, {
        fans: [
          {
            ...fanMount('stock'),
            installed: required(chassis.mounts.fans[0]).installed,
            center: vec,
            extent: vec,
            hub: vec,
            exhaust: false,
            box: { min: vec, max: vec },
          },
        ],
      }),
      layout,
      {},
      {},
      [head],
    ).length,
    0,
  )
  assert.equal(
    required(fanLeadLines(state(chassis), layout, {}, {}, [{ ...head, amps: 0.1 }])[0]).header,
    undefined,
  )
  assert.equal(required(fanLeadLines(state(chassis), layout)[0]).unassessed, true)
  assert.equal(
    leadRoot({
      at: [0, 0, 1],
      fixed: [
        [0, 0, 1],
        [1, 1, 1],
      ],
    }),
    undefined,
  )
})

test('an occupied controller reserves one board return and moves a surviving fan to the feedback socket', () => {
  const hub = {
    label: 'PWM hub',
    id: 'hub',
    ports: [
      { label: 'FG', at: xyz(0, 50, 0), axis: vec, up: xyz(0, 1, 0), tach: true },
      { label: 'Free', slots: ['stock'], at: xyz(0, 40, 0), axis: vec, up: xyz(0, 1, 0) },
    ],
    control: { at: xyz(50, 40, 0), axis: vec },
  }
  const h = { ...chassis, fanHub: hub }
  const lines = fanLeadLines(state(h), layout, {}, {}, [head])
  assert.deepEqual(lines.map((l: Circuit) => l.header).sort(), ['PWM hub FG', 'SYS'])
  assert.equal(lines.filter((l: Circuit) => l.control).length, 1)
  assert.equal(fanLeadLines(state(h, { removedFans: ['stock'] }), layout, {}, {}, [head]).length, 0)
})

test('stock plugs stay in their documented socket and use a rechecked route, even with a spare tach port', () => {
  const hub = {
    label: 'Fan bank',
    id: 'bank',
    ports: [
      { label: 'FG', at: xyz(50, 20, 0), axis: vec, up: xyz(0, 1, 0), tach: true },
      {
        label: 'Two',
        at: xyz(0, 80, 0),
        axis: vec,
        up: xyz(0, 1, 0),
        factory: {
          slot: 'stock',
          grade: 'inferred',
          via: [
            [0, 0, 60],
            [0, 79.64, 60],
          ],
        },
      },
    ],
    control: { at: xyz(120, 100, 0), axis: vec, hide: ['sync'] },
  }
  const h = { ...chassis, fanHub: hub }
  const lines = fanLeadLines(state(h), layout, {}, {}, [head])
  assert.equal(lines.length, 2)
  const branch = required(lines.find((l: Circuit) => !l.control))
  assert.equal(branch.header, 'Fan bank Two')
  assert.equal(lines.filter((l: Circuit) => l.control).length, 1)
  assert(displayLeads(h).has('sync'))
  const row = required(solveFlexible([branch])[0]).report
  assert(row.ok && row.factoryRoute && row.prewired)
  const intruded = required(
    solveFlexible([branch], {
      obstacles: [{ min: [-6, 35, 50], max: [6, 45, 70], label: 'strap' }],
    })[0],
  ).report
  assert(!intruded.factoryRoute && intruded.prewired)
  assert(intruded.ok)
  assert.equal(fanLeadLines(state(h, { removedFans: ['stock'] }), layout, {}, {}, [head]).length, 0)
  const failed = fanLeadLines(state(h), layout, {}, {}, [])
  assert(failed.some((l: { unavailable?: string }) => l.unavailable))
})
test('only an empty tray on the active mount can be released for the cable bend, with explicit refit', async () => {
  const { adjustChassis } = await import('../packages/fit/src/case-adjustments.ts')
  const h = {
    ...sampleCase(),
    removable: [
      {
        id: 'tray',
        label: 'Tray',
        source: 'https://example.org/tray',
        note: 'Removable',
        owners: ['tray'],
        bays: ['disk'],
        cableClearance: { mount: 'normal', bodyLimit: 130 },
      },
    ],
  }
  const check = (mount = 'normal', depth = 150, config = {}, slots: string[] = []) =>
    required(
      adjustChassis(h, { chassis: 'case', ...config }, new Set(slots), () => {}, { mount, depth }).caseParts,
    ).removed.length
  assert.equal(check(), 1)
  assert.equal(check('normal', 130), 0)
  assert.equal(check('other'), 0)
  assert.equal(check('normal', 150, { removedTrays: [] }), 0)
  assert.equal(check('normal', 150, {}, ['case/disk']), 0)
})

test('panel circuits cannot borrow reserved or hidden ports, 12 V RGB or a different USB type', () => {
  const frontIO = ['typeE', 'usb3', 'usb2', 'audio', 'argb', 'panel', 'panel'].map((type) => ({
    type,
    at: xyz(0, 90, 0),
    axis: vec,
  }))
  const port = { ...head, at: head.seat }
  const ports = {
    'type-e': [{ ...port, id: 'C', pins: 20 }],
    usb2: [{ ...port, id: 'hub', pins: 9 }],
    audio: [{ ...port, id: 'A', pins: 9 }],
    rgb: [port],
    panel: [{ ...port, id: 'FP', pins: 9 }],
  }
  const rows = frontLines(
    state({ frontIO }),
    { ...layout, hidden: new Set(['A']) },
    {},
    {},
    ports,
    new Set(['hub']),
    terminalWire,
  )
  assert.deepEqual(
    rows.map((l: Circuit) => l.header),
    ['C', undefined, undefined, undefined, undefined, 'FP', undefined],
  )
  assert.equal(rows.filter((l: Circuit) => l.unassessed).length, 5)
})

test('mount-only board revisions keep their measured panel housings and still respect card removal', async () => {
  const { chassisCircuits } = await import('../packages/fit/src/chassis-leads.ts')
  const ports = [
    { id: 'FU3A_5G', size: xyz(8.83, 23.41, 15.335) },
    { id: 'FU3C_10G', size: xyz(6.905, 14.29, 11.17) },
    { id: 'F_AUDIO', size: xyz(14.362, 7.383, 11.4724) },
    { id: 'FUSB_1', size: xyz(14.362, 7.383, 11.4724) },
    { id: 'USBC4', size: xyz(6.1005, 10.19, 11.71) },
  ]
  const components = ports.map((p, i) => ({ ...p, center: xyz(i * 20, 35, 2) }))
  const sockets = (hash: string, hidden: string[] = []) => {
    const frontIO = ['usb3', 'typeE', 'audio', 'usb2'].map((type) => ({ type, at: xyz(0, 90, 0), axis: vec }))
    const matches = chassisCircuits(
      state({ frontIO }),
      { ...layout, hidden: new Set(hidden) },
      { board: { data: { hash, components } } },
      {},
      [],
      [],
      { wire: terminalWire },
    )
    return matches.map((c: Circuit) => c.header)
  }
  const expected = ['FU3A_5G', 'FU3C_10G', 'F_AUDIO', 'FUSB_1']
  assert.deepEqual(sockets('v-21affb6816414d'), expected)
  assert.deepEqual(sockets('v-145140d9375980'), expected)
  assert.equal(sockets('v-54d775f3486b28')[0], 'USBC4')
  assert.equal(sockets('v-54d775f3486b28', ['USBC4'])[0], undefined)
  assert.deepEqual(sockets('v-unverified'), Array(4).fill(undefined))
})

test('a registered horizontal 19-pin socket faces the board edge, not the GPU', () => {
  const h = { frontIO: [{ type: 'usb3', at: xyz(100, 20, 0), axis: vec }] }
  const data = {
    hash: 'v-62b4d476063349',
    components: [{ id: 'U32G1_1011', center: xyz(10, 20, 3), size: xyz(15.62, 23.41, 12.425) }],
  }
  const rows = frontLines(state(h), layout, { board: { data } }, {}, {}, new Set(), terminalWire)
  assert.deepEqual(required(rows[0]).toAxis, [1, 0, 0])
})

test('straight opposing ports with a tray use the direct early exit safely', () => {
  const wire = {
    owner: 'chassis',
    kind: 'wire',
    family: 'panel',
    usage: 'chassis',
    id: 'PWR SW',
    radius: 1.5,
    length: 150,
    lengthMode: 'maximum',
    from: xyz(0, 0, 0),
    fromAxis: xyz(1, 0, 0),
    to: xyz(100, 0, 0),
    toAxis: xyz(-1, 0, 0),
  }
  const [result] = solveFlexible([wire], {
    tray: {
      windows: [],
      anchors: [],
      passages: [],
      channels: [],
      channel: { size: [40, 40, 20], depth: 20, at: [0, 0, -20] },
      plane: -10,
    },
  })
  assert.ok(result != null)
  assert.equal(result.report.ok, true)
})
