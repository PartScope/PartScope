import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Document, NodeIO } from '@gltf-transform/core'
import { coolerSurvey } from '../tools/ps/cooler-survey.ts'

// The moving rail reaches the plate only when its translation is applied
// in the original frame, before the shell turns upside down.
async function triangles(rows: [string, [number, number, number][]][]) {
  const doc = new Document()
  const scene = doc.createScene()
  const buffer = doc.createBuffer()
  for (const [id, points] of rows) {
    const pos = doc
      .createAccessor()
      .setBuffer(buffer)
      .setType('VEC3')
      .setArray(Float32Array.from(points.flat(), (n) => n / 1000))
    const mesh = doc.createMesh().addPrimitive(doc.createPrimitive().setAttribute('POSITION', pos))
    scene.addChild(doc.createNode(id).setMesh(mesh))
  }
  return new NodeIO().writeBinary(doc)
}

test('cooler surveys retain only the selected tray and apply profile motion before case rotation', async () => {
  const mounts = {
    board: { at: [0, 0, 0], holes: [[0, 0, -1.6]] },
    gpu: { at: [0, 0, 0], slots: 2 },
    fans: [],
    psu: { at: [0, 0, 0], into: [1, 0, 0], across: [0, 0, 1] },
  }
  const shell = {
    layout: 'direct',
    size: [400, 400, 220],
    center: [0, 0, 0],
    formats: ['Mini-ITX'],
    maxAir: 120,
    maxGpu: 280,
    maxPsu: 150,
    power: ['SFX'],
    fanSizes: [],
    groups: { sideBracket: [] },
    mounts,
  }
  const chassis = {
    ...shell,
    profiles: {
      version: 1,
      default: 'flat',
      options: [
        { id: 'flat', label: 'Flat', rotation: [0, 0, 0], hide: ['rail', 'spare'] },
        {
          id: 'inverted',
          label: 'Inverted',
          rotation: [180, 0, 0],
          hide: ['spare'],
          moves: [{ ids: ['rail'], translation: [80, 30, 0] }],
          spec: shell,
        },
      ],
    },
  }
  const board = {
    socket: 'AM5',
    shape: 'Mini-ITX',
    w: 170,
    h: 170,
    type: 'DDR5',
    one: ['DIMMA1'],
    rules: { frame: { contactOffset: -1, seats: { DIMMA1: { at: [95, 85, 10], axis: [1, 0, 0] } } } },
    mount: {
      width: 170,
      height: 170,
      thickness: 1.6,
      outliers: [],
      cpu: { min: [52, -105, 0], max: [108, -55, 5] },
    },
  }
  const host = {
    data: {
      dimensions: { width: 170, height: 170 },
      components: [
        { id: 'PCB', center: [85, 85, -0.8], size: [170, 170, 1.6] },
        { id: 'AM5', center: [80, 80, 2.5], size: [56, 50, 5] },
        { id: 'DIMMA1', center: [95, 85, 4], size: [130, 7, 8] },
      ],
    },
  }
  const cpu = { socket: 'AM5', contactZ: -3, ihsZ: 3 }
  const products = [
    { id: 'board', type: 0, rig: { info: board }, viewerUrl: 'host', modelUrl: 'board' },
    { id: 'case', type: 7, chassis, viewerUrl: 'labels', modelUrl: 'shell' },
    { id: 'cpu', type: 1, rig: { info: cpu } },
    { id: 'ram', type: 3, modelUrl: 'ram', rig: { info: { type: 'DDR5', gb: 16, kit: 1, height: 4 } } },
  ].map((p) => ({ ...p, name: p.id, _bundle: { version: '1.0.0' } }))
  const rail: [number, number, number][] = [
    [0, 47, -5],
    [0, 53, -5],
    [0, 50, -15],
  ]
  const files: Record<string, Uint8Array | string> = {
    board: await triangles([
      [
        'PCB',
        [
          [0, 0, 0],
          [1, 0, 0],
          [0, 1, 0],
        ],
      ],
    ]),
    ram: await triangles([
      [
        'edge',
        [
          [-1, 0, 0],
          [1, 0, 0],
          [0, 4, 0],
        ],
      ],
    ]),
    host: JSON.stringify(host),
    shell: await triangles([
      ['rail', rail],
      ['spare', rail.map(([x, y, z]: [number, number, number]) => [x + 80, y + 30, z])],
    ]),
    labels: JSON.stringify({ data: { components: [] } }),
  }
  const bytes = await triangles([
    [
      'base',
      [
        [-5, -5, 0],
        [5, -5, 0],
        [0, 5, 0],
      ],
    ],
  ])
  const measure = (caseProfile?: string) =>
    coolerSurvey(
      { catalog: () => ({ products }) },
      { type: 8, id: 'cooler', name: 'Cooler' },
      {
        example: {
          caseProfile,
          board: 'board',
          cpu: 'cpu',
          cooler: 'cooler',
          chassis: 'case',
          memory: 'ram',
          count: 1,
        },
        info: { contact: [0, 0, 0], sockets: ['AM5'], mountTurns: [0, 2], size: [10, 10, 10] },
      },
      bytes,
      (id: string) => {
        const data = required(files[id])
        return Buffer.from(typeof data === 'string' ? new TextEncoder().encode(data) : data)
      },
    )
  const flat = await measure()
  const other = await measure('inverted')
  assert.ok(flat != null)
  assert.equal(flat.caseProfile, 'flat')
  assert.ok(other != null)
  assert.equal(other.caseProfile, 'inverted')
  assert.ok(other.runs[0] != null)
  const slot = required(other.runs[0].dimms?.slots.DIMMA1)
  assert.equal(slot.gap, 9)
  assert.deepEqual(slot.span, [
    [94, -85, 10],
    [85, -85, 10],
  ])
  assert.equal(await measure('retired'), undefined)
  for (const turn of [0, 2]) {
    assert.ok(flat != null)
    assert.deepEqual(required(flat.runs[turn]).chassis, [])
    assert.ok(other != null)
    assert.deepEqual(
      required(other.runs[turn]).chassis.map((h: { host: string }) => h.host),
      ['rail'],
    )
  }
})
