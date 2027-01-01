import assert from 'node:assert/strict'
import type {
  AssemblyAsset,
  CaseFit,
  Evaluation,
  FitState,
  HardwareProduct,
  Inventory,
  InventoryRow,
  HardwareRole,
  MountedChassis,
  PsuInfo,
  RigFields,
} from '@partscope/fit/types'

// Synthetic products stay independent of the installed catalog.
export function product(type: number, id: string): HardwareProduct {
  return {
    id,
    type,
    name: id,
    brand: 'Test',
    specs: [],
    parts: [],
    tags: [],
    _bundle: { version: '1.0.0', source: 'fixture' },
  }
}

export function sku<I extends RigFields>(type: number, id: string, info: I) {
  return { ...product(type, id), rig: { name: id, info } }
}

export function row<R extends HardwareRole>(index: Inventory, role: R, id: string) {
  const value = index.lookup.get(id)
  assert.ok(value && value.role === role, 'Missing ' + role + ' fixture ' + id)
  return value as InventoryRow<R>
}

export function asset(): AssemblyAsset {
  return { data: { components: [] } }
}

export function chassis(): MountedChassis {
  return {
    version: 1,
    layout: 'direct',
    revision: 'test',
    manual: 'https://example.org/chassis',
    desc: 'Test chassis',
    size: [460, 480, 220],
    center: [0, 0, 0],
    formats: ['ATX'],
    power: ['ATX'],
    maxAir: 170,
    maxGpu: 380,
    maxPsu: 200,
    gpuD: 80,
    gpuH: 165,
    gpuSupport: [],
    psuLengthBasis: 'reference',
    topRad: 360,
    sideRad: [],
    notes: [],
    fanSizes: [120],
    fanPos: 'top',
    groups: {
      open: ['panel'],
      frame: ['panel'],
      sideBracket: [],
      rearBracket: [],
      top: [],
      front: [],
      bottom: [],
      power: [],
      back: [],
      looseCable: [],
    },
    mounts: {
      board: {
        at: [-210, 170, -75],
        holes: [
          [0, 0, -77],
          [10, 0, -77],
          [0, 10, -77],
        ],
        io: { min: [0, 0, 0], max: [1, 1, 1] },
      },
      gpu: { at: [-210, 15, -65], slots: 7 },
      psu: { at: [-220, -180, 0], into: [1, 0, 0], across: [0, 0, 1] },
      fans: [],
    },
  }
}

export function caseFit(): CaseFit {
  return { origin: [0, 0, 0], fans: [], metrics: [], gpus: [] }
}

export function fitState(): FitState {
  return {
    count: 0,
    expansion: {
      boardKey: '',
      slots: [],
      cards: [],
      gpus: [],
      occupied: [],
      firstPosition: 1,
      deep: false,
      accessories: [],
    },
    storage: { units: [], positions: [], adapters: [], catalog: [], budget: [], banks: [], drivePower: 0 },
  }
}

export function evaluation(): Evaluation {
  return {
    v: {},
    rows: {},
    fit: fitState(),
    unplaced: new Set(),
    issues: [],
    missing: [],
    counts: { ok: 0, note: 0, check: 0, warn: 0, bad: 0 },
  }
}

export function psu(): PsuInfo {
  return { size: [150, 86, 160], factor: 'ATX', watts: 850 }
}
