import { required } from './check.ts'
import { chassis as baseChassis, caseFit, fitState } from './fixtures/hardware.ts'
import type {
  Bounds,
  MountedChassis,
  BoardInfo,
  GpuInfo,
  CoolerInfo,
  FitState,
  CaseFit,
  IssueLevel,
} from '@partscope/fit/types'
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkRigid } from '../../../packages/fit/src/rigid-guard.ts'

function fixture() {
  const tip: [number, number, number] = [2, -3, 4]
  const frame = { base: 'edge.tip', unit: 'mm', axes: ['tail', 'awayFromBoard', 'fanSide'], tip: [...tip] }
  const boxes: NonNullable<GpuInfo['cableBounds']>['boxes'] = [
    { id: 'body', owner: 'body', min: [-10, 8, -4], max: [30, 23, 8] },
    { id: 'flange', owner: 'flange', min: [-24, 10, -1.4], max: [-21, 22, 4] },
  ]
  const grille: Bounds & { owner: string; label: string } = {
    owner: 'grille',
    label: '后格栅',
    min: [27, 37, 15],
    max: [33, 48, 24],
  }
  const rail: Bounds & { owner: string; label: string } = {
    owner: 'rail',
    label: '支撑导轨',
    min: [94, -4, -2],
    max: [98, 14, 1],
  }
  const flange: Bounds & { owner: string; label: string } = {
    owner: 'receiver',
    label: '后窗上压边',
    min: [15, 36, 12],
    max: [20, 84, 25],
  }
  const rules: NonNullable<MountedChassis['rigidGuards']>['rules'] = [
    { key: 'board', owners: ['rail'], title: '主板与支架' },
    { key: 'cooler', owners: ['grille'], title: '散热器与格栅', mode: 'block' },
    { key: 'gpu', owners: ['grille'], title: '显卡与格栅' },
    { key: 'gpu', owners: ['receiver'], title: '显卡锁耳与上折边', solids: [flange] },
  ]
  const chassis: MountedChassis = {
    ...baseChassis(),
    rigidGuards: { version: 1, coolerCard: 'block', tolerance: 0.1, rules },
    keepouts: [
      grille,
      rail,
      { owner: 'receiver', label: '包含开口的整扇外廓', min: [0, 0, 0], max: [90, 90, 90] },
    ],
  }
  const board = {
    peg: 'primary',
    socket: 'AM5',
    w: 100,
    h: 100,
    mount: { width: 100, height: 100, thickness: 2, cpu: { min: [0, 0, 0], max: [40, 40, 4] }, outliers: [] },
    rules: { frame: { turns: 0, seats: { primary: { at: [40, 65, 3], axis: [1, 0, 0] } } } },
  } satisfies BoardInfo
  const gpu = {
    size: [54, 15, 12],
    edge: { tip },
    cableBounds: { version: 1, frame, boxes },
  } satisfies GpuInfo
  const v = { chassis, board, gpu, cooler: { size: [25, 19, 10], sockets: ['AM5'] } satisfies CoolerInfo }
  const fit: FitState & { case: CaseFit } = {
    ...fitState(),
    case: {
      ...caseFit(),
      origin: [0, 100, 0],
      fans: [],
      rearLocks: {
        gpu: {
          at: [40, 35, 3],
          first: 0,
          locks: [],
          seated: true,
          lift: 0,
          depth: 0,
          target: 0,
          proven: true,
          limited: false,
          obstacles: [],
        },
      },
      coolerZones: [{ id: 'fins', label: '鳍片', min: [35, 36, 12], max: [60, 55, 22] }],
    },
  }
  const unplaced = new Set<string>(),
    issues: { level: IssueLevel; keys: string[]; title: string; text: string }[] = []
  const run = () => {
    checkRigid({
      v,
      fit,
      unplaced,
      add: (level, keys, title, text) => issues.push({ level, keys, title, text }),
    })
    return fit.rigidContacts || []
  }
  return { run, v, fit, unplaced, issues, board, chassis, gpu, flange }
}

test('刚体检查按最终 PCIe 锚点变换显卡，板面沿 -Y、-Z 展开', () => {
  const { run, unplaced, issues, fit } = fixture()
  const contacts = run()
  assert.deepEqual(
    contacts.map((q) => [q.a, q.b, q.overlap]),
    [
      ['fins', 'body', [25, 3, 10]],
      ['pcb', 'rail', [4, 14, 2]],
      ['body', 'grille', [3, 2, 9]],
      ['flange', 'receiver', [3, 0.4, 12]],
    ],
  )
  assert.deepEqual([...unplaced], ['cooler'])
  assert.deepEqual(
    issues.map((q) => q.level),
    ['bad', 'check', 'check', 'check'],
  )
  assert.deepEqual(required(issues[0]).keys, ['cooler', 'gpu'])
  assert.equal(fit.case.rearLocks?.gpu?.at[1], 35)
})

test('双塔中空位置避让显卡，后格栅只拦越界的散热器', () => {
  const a = fixture()
  a.fit.case.coolerZones = [
    { id: 'towerA', min: [20, 41, 12], max: [26, 55, 22] },
    { id: 'towerB', min: [71, 31, 12], max: [85, 55, 22] },
  ]
  assert.ok(!a.run().some((h) => h.key === 'cooler'))
  assert.equal(a.unplaced.size, 0)
  const b = fixture()
  b.fit.case.coolerZones = [{ id: 'towerA', min: [23, 40, 11], max: [31, 50, 23] }]
  assert.deepEqual(
    b
      .run()
      .filter((h) => h.key === 'cooler')
      .map((q) => [q.peer, q.b, q.overlap]),
    [['chassis', 'grille', [4, 8, 8]]],
  )
  assert.ok(b.unplaced.has('cooler'))
})

test('已拆分件和储物支架不参与，旋转和位移沿用实际安装变换', () => {
  for (const change of [
    (q) =>
      (q.chassis.caseParts = {
        moves: [],
        removed: [
          {
            id: 'rail',
            label: 'Support rail',
            owners: ['rail'],
            bays: ['tray'],
            note: 'Remove for drive',
            source: 'https://example.org/rail',
          },
        ],
      }),
    (q) =>
      (q.fit.case.gpuClearance = {
        removed: [{ id: 'rail', label: 'Support rail', length: 100, owners: ['rail'] }],
      }),
    (q) => (q.fit.case.powerMount = { id: 'atx', label: 'ATX', offset: [0, 0, 0], hide: ['rail'] }),
    (q) => (q.fit.case.accessoryMoves = [{ ids: ['rail'], translation: [8, 0, 0] }]),
    (q) => (q.fit.case.accessoryMoves = [{ ids: ['rail'], translation: [0, 0, 0], rotation: [0, 0, 180] }]),
    (q) =>
      (q.fit.storage = {
        ...q.fit.storage,
        units: [
          {
            key: 'd1',
            role: 'drive',
            row: null,
            choice: { id: 'disk', key: 'd1' },
            place: { hide: ['rail'] },
          },
        ],
      }),
  ] satisfies Array<(q: ReturnType<typeof fixture>) => void>) {
    const q = fixture()
    change(q)
    assert.ok(!q.run().some((e) => e.b === 'rail'))
  }
})

test('显卡切换到下槽后仅按局部窗沿实心条判断，避免整片封堵', () => {
  const q = fixture()
  required(q.fit.case.rearLocks?.gpu).at[1] -= 20.32
  assert.deepEqual(
    q.run().map((o) => o.b),
    ['rail'],
  )
  assert.equal(q.unplaced.size, 0)
})

test('只有大于公差的正体积重叠才报告，压边贴合不计入', () => {
  for (const [min, expected] of [
    [36.4, false],
    [36.3, false],
    [36.298, true],
  ] as const) {
    const q = fixture()
    q.flange.min[1] = min
    assert.equal(
      q.run().some((o) => o.b === 'receiver'),
      expected,
    )
  }
})

test('未标定机箱、转接卡和失效的插槽资料不参与显卡判断', () => {
  for (const change of [
    (q) => delete q.chassis.rigidGuards,
    (q) => (q.chassis.layout = 'riser'),
    (q) =>
      (q.fit.case.riser = {
        owner: 'riser',
        face: 'front',
        host: { owner: 'slot', at: [40, 35, 3] },
        gen: 4,
        lanes: 16,
        firstSlot: 0,
        capacity: 2,
        at: [40, 35, 3],
        corner: [40, 35, 3],
        axes: [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
      }),
    (q) => (q.board.rules.frame.turns = 1),
    (q) => q.unplaced.add('board'),
    (q) => q.unplaced.add('chassis'),
  ] satisfies Array<(q: ReturnType<typeof fixture>) => void>) {
    const q = fixture()
    change(q)
    assert.deepEqual(q.run(), [])
  }
  for (const change of [
    (q) => q.unplaced.add('gpu'),
    (q) => q.gpu.edge.tip[1]++,
    (q) => q.gpu.cableBounds.frame.axes.reverse(),
    (q) => (required(q.gpu.cableBounds.boxes[0]).min[0] = Infinity),
    (q) => (q.board.rules.frame.seats.primary.axis = [0, 1, 0]),
    (q) => delete q.fit.case.rearLocks,
  ] satisfies Array<(q: ReturnType<typeof fixture>) => void>) {
    const q = fixture()
    change(q)
    assert.deepEqual(
      q.run().map((o) => o.b),
      ['rail'],
    )
  }
})

test('检查模式提示重叠，已被其他规则拒绝的散热器保持原决定', () => {
  const q = fixture()
  required(q.chassis.rigidGuards).coolerCard = 'check'
  assert.ok(q.run().some((h) => h.key === 'cooler'))
  assert.ok(q.issues.every((i) => i.level === 'check'))
  assert.equal(q.unplaced.size, 0)
  const other = fixture()
  other.unplaced.add('cooler')
  assert.ok(!other.run().some((h) => h.key === 'cooler'))
  assert.deepEqual([...other.unplaced], ['cooler'])
})
