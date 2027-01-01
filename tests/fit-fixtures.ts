import assert from 'node:assert/strict'
import { inventory } from '@partscope/fit/inventory'
import { evaluate } from '@partscope/fit/selection'
import { boardFrame } from '@partscope/fit/placement'
import type {
  BoardInfo,
  CaseFit,
  ChassisInfo,
  Evaluation,
  HardwareProduct,
  HardwareRole,
  Inventory,
  InventoryRow,
  MakeWire,
  Triple,
  Pair,
  PsuInfo,
  Wire,
  ProposedWire,
  FitState,
  RiserFit,
  MountedRadiator,
  Bounds,
} from '@partscope/fit/types'
import { required } from './assertions.ts'

type ProductFixture = Pick<HardwareProduct, 'id' | 'type'> &
  Partial<Omit<HardwareProduct, 'rig'>> & { rig?: Partial<NonNullable<HardwareProduct['rig']>> }

export function sampleProduct({ id, name = id, rig, ...properties }: ProductFixture): HardwareProduct {
  return {
    id,
    name,
    brand: 'Test',
    tags: [],
    parts: [],
    specs: [],
    _bundle: { source: 'test', version: '1.0.0' },
    ...properties,
    ...(rig && { rig: { name, ...rig } }),
  }
}

type SampleRow = {
  [K in HardwareRole]: Pick<InventoryRow<K>, 'role' | 'id' | 'info'> & Partial<InventoryRow<K>>
}[HardwareRole]

// Physical fit tests edit a part between evaluations. Keep the original object
// references and restrict the inventory to exactly the rows under test.
export function sampleIndex(samples: SampleRow[]): Inventory {
  const rows: InventoryRow[] = samples.map((row) => ({ name: row.id, brand: 'Test', ...row }))
  const group = <R extends HardwareRole>(role: R) =>
    rows.filter((row): row is Extract<InventoryRow, { role: R }> => row.role === role)
  return {
    lookup: new Map(rows.map((row) => [row.id, row])),
    groups: {
      board: group('board'),
      cpu: group('cpu'),
      cooler: group('cooler'),
      gpu: group('gpu'),
      psu: group('psu'),
      memory: group('memory'),
      chassis: group('chassis'),
      fan: group('fan'),
      drive: group('drive'),
      second: group('drive'),
      aic: group('aic'),
      bay: group('bay'),
      support: group('support'),
    },
    demos: [],
  }
}

export function sampleInventory(products: ProductFixture[]) {
  return inventory(products.map(sampleProduct))
}

export function hardware<R extends HardwareRole>(index: Inventory, id: string, role: R) {
  const row = required(index.lookup.get(id), id)
  const hasRole = (entry: InventoryRow): entry is Extract<InventoryRow, { role: R }> => entry.role === role
  assert.ok(hasRole(row), id + ' must be a ' + role)
  return row
}

export function boardInfo(): BoardInfo {
  return { socket: 'AM5', w: 170, h: 170 }
}

export function sampleBoardFrame() {
  return boardFrame({}, boardInfo())
}

export function supply(): PsuInfo {
  return { size: [150, 86, 150], factor: 'ATX', watts: 750 }
}

export function sampleCase(): ChassisInfo {
  return {
    size: [300, 260, 220],
    formats: ['Mini-ITX'],
    maxAir: 135,
    maxGpu: 260,
    gpuH: 133,
    gpuD: 54,
    power: ['ATX'],
    maxPsu: 160,
    fanSizes: [],
    fanPos: 'Front',
    topRad: 0,
  }
}

export function caseGroups(): NonNullable<ChassisInfo['groups']> {
  return {
    open: ['panel'],
    frame: ['tray'],
    sideBracket: [],
    rearBracket: [],
    top: [],
    front: [],
    bottom: [],
    power: [],
    back: [],
    looseCable: [],
  }
}

export function caseMounts(): NonNullable<ChassisInfo['mounts']> {
  return {
    board: {
      at: [10, 110, 6],
      holes: [
        [10, 110, 4.4],
        [170, 110, 4.4],
        [170, -50, 4.4],
      ],
      io: { min: [0, 0, 0], max: [10, 110, 40] },
    },
    gpu: { slots: 0 },
    fans: [],
    psu: { at: [20, 50, -25], into: [1, 0, 0], across: [0, 0, 1] },
  }
}

export function fanMount(id: string): NonNullable<ChassisInfo['mounts']>['fans'][number] {
  return { id, label: id, owner: id, at: [0, 0, 0], into: [0, 0, 1], size: 120 }
}

export function caseFit(override: Partial<CaseFit> = {}): CaseFit {
  return { origin: [0, 0, 0], fans: [], metrics: [], gpus: [], ...override }
}

// Start each isolated routing test with a fresh, empty selection and real fit ledgers.
export function sampleEvaluation(v: Evaluation['v'] = {}, mount: Partial<CaseFit> = {}): Evaluation {
  const result = evaluate(inventory([]), {})
  result.v = v
  result.fit.case = caseFit(mount)
  return result
}

export function assertConnected(line: ProposedWire | undefined): asserts line is Wire {
  assert.ok(line?.from && line.to && line.fromAxis && line.toAxis && line.radius != null)
}

export function sampleWire(): Wire {
  return {
    kind: 'wire',
    radius: 1.5,
    from: [0, 0, 0],
    to: [120, 0, 0],
    fromAxis: [1, 0, 0],
    toAxis: [-1, 0, 0],
  }
}

export const terminalWire: MakeWire = (family, id, source, dest, rule) => ({
  kind: 'wire',
  family,
  id,
  radius: rule.radius,
  length: rule.length ?? source.at.distanceTo(dest.at),
  from: source.at.toArray(),
  to: dest.at.toArray(),
  fromAxis: source.axis.toArray(),
  toAxis: dest.axis.toArray(),
  plugs: [],
})

export function xy(x: number, y: number): Pair {
  return [x, y]
}

export function xyz(x: number, y: number, z: number): Triple {
  return [x, y, z]
}

export function sampleFit(): FitState {
  return sampleEvaluation().fit
}

export function riserFit(host: RiserFit['host']): RiserFit {
  return {
    owner: 'seat',
    face: 'pegTip',
    host,
    gen: 4,
    lanes: 16,
    capacity: 1,
    firstSlot: 0,
    at: [0, 0, 0],
    corner: [0, 0, 0],
    axes: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
  }
}

export function rearLock(screw: string, move?: Triple): NonNullable<CaseFit['rearLocks']>[string] {
  const at: Triple = [0, 0, 0]
  return {
    first: 0,
    seated: true,
    lift: 0,
    depth: 0,
    target: 0,
    proven: true,
    limited: false,
    obstacles: [],
    at,
    locks: [{ position: 0, at, clearance: 0, below: 0, above: 0, seated: true, screws: [screw], move }],
  }
}

export function fittedRadiator(box: Bounds): MountedRadiator {
  const at: Triple = [0, 0, 0],
    into: Triple = [0, 0, -1]
  return {
    id: 'roof',
    label: 'Radiator',
    at,
    into,
    along: [1, 0, 0],
    owner: 'roof',
    axes: [[1, 0, 0], [0, 1, 0], into],
    center: at,
    size: [240, 120, 25],
    box,
    fixture: { ok: true, at, into, ranges: [], slide: 0, screws: [] },
    solids: [{ ...box, label: 'Radiator' }],
    fanIds: [],
    flip: false,
    ports: [],
  }
}
