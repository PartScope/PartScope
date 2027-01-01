import { design } from '../engine/project.ts'
import type {
  BomPart,
  Category,
  Project,
  ProjectModel,
  Source,
  Fact,
  PhysicalGroup,
  InspectedModel,
  StockLock,
  ProjectStock,
} from '../engine/project-types.ts'

// Use complete revision records when exercising the real SQLite boundary.
export function sampleProject(id: string, sku: string, category: Category = 'ram'): Project {
  return design({ id, category, identity: { sku, name: sku } })
}

export function sampleModel(hash: string, changes: Partial<ProjectModel> = {}): ProjectModel {
  return {
    hash,
    data: '',
    name: 'fixture.glb',
    bytes: 0,
    summary: {
      version: '2.0',
      center: [0, 0, 0],
      size: [1, 1, 1],
      vertices: 0,
      triangles: 0,
      nodes: 0,
      materials: [],
      noPBR: 0,
      normalMissing: 0,
      images: 0,
      validator: 'fixture',
      messages: [],
    },
    ...changes,
  }
}

export function sampleInspection(changes: Partial<InspectedModel> = {}): InspectedModel {
  const { nodes: _nodes, ...summary } = sampleModel('').summary
  return { ...summary, center: [0, 0, 0], size: [1, 1, 1], meshNodes: [], ...changes }
}

export function sampleLock(key: string, changes: Partial<StockLock> = {}): StockLock {
  return {
    key,
    model: key,
    source: '',
    credit: 'Fixture',
    datum: [0, 0, 0],
    footprint: '',
    license: 'author',
    origin: 'fixture',
    pins: null,
    pitch: null,
    revision: '1',
    size: [1, 1, 1],
    url: '',
    ...changes,
  }
}

export function sampleStock(locks: StockLock[], changes: Partial<ProjectStock> = {}): ProjectStock {
  return {
    locks,
    count: locks.length,
    digest: 'fixture',
    placements: '',
    format: 'fixture',
    owners: [],
    ...changes,
  }
}

export function samplePart(id: string, changes: Partial<BomPart> = {}): BomPart {
  return {
    id,
    name: id,
    kind: 'base',
    parent: '',
    role: '',
    ref: '',
    x: 0,
    y: 0,
    z: 0,
    w: 1,
    h: 1,
    d: 1,
    angle: 0,
    level: 'observed',
    proof: '',
    material: '',
    description: '',
    detail: '',
    side: 'front',
    marking: '',
    physical: true,
    hotspot: false,
    explode: [0, 0, 0],
    ...changes,
  }
}

export function sampleSource(hash: string, changes: Partial<Source> = {}): Source {
  return {
    id: 'test',
    url: '',
    role: '',
    view: '',
    owner: '',
    revision: '',
    boardNo: '',
    note: '',
    hash,
    label: 'Fixture',
    format: '',
    bytes: 0,
    added: '',
    batch: '',
    origin: '',
    terms: '',
    ...changes,
  }
}

export function sampleFact(id: string, changes: Partial<Fact> = {}): Fact {
  return {
    id,
    field: id,
    source: '',
    value: '',
    status: 'accepted',
    page: 1,
    quote: '',
    level: 'observed',
    reason: '',
    batch: '',
    method: '',
    created: '',
    ...changes,
  }
}

export function samplePhysical(changes: Partial<PhysicalGroup> = {}): PhysicalGroup {
  return {
    min: [0, 0, 0],
    max: [1, 1, 1],
    size: [1, 1, 1],
    meshes: 1,
    metal: [],
    known: true,
    print: 0,
    coated: 0,
    art: 0,
    springSites: 0,
    emissive: 0,
    polished: 0,
    colors: new Set(),
    finish: new Set(),
    records: [],
    ...changes,
  }
}
