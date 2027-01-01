import { z } from 'zod'
import { required } from '../../assertions.ts'
import type { Article } from './reference.ts'
import type { Call } from './protocol.ts'
const str = z.string(),
  num = z.number()
const templateData = z.looseObject({
  sku: str,
  parts: z.array(z.looseObject({ id: str, trace: str })),
  catalog: z.object({ url: str, specs: z.array(z.tuple([str, z.array(z.unknown())])) }),
  shots: z.record(
    str,
    z.looseObject({ main: z.looseObject({ hidden: z.array(str) }), route: z.unknown().optional() }),
  ),
  views: z.object({ bare: z.looseObject({ hidden: z.array(str) }) }),
  edges: z.record(str, z.unknown()),
  memory: z.object({ slots: z.array(str) }),
})
export const committed = z.object({
  ok: z.boolean(),
  stamp: str,
  asset: str,
  issues: z.array(str),
  metrics: z.object({
    profileRequired: z.boolean().optional(),
    profileImported: z.boolean().optional(),
    progress: num,
  }),
})
const step = z.object({ stamp: str, cursor: str })
// All pin routing in this invented teaching board is illustrative. A
// single serial signal goes to one of two headers through the same switch.
// Both topology variants run through the web viewer's own route evaluator.
import assert from 'node:assert/strict'
export function channels({ parts, shots, views }: z.output<typeof templateData>, source: string) {
  for (const part of parts) {
    if (!['J1', 'J2', 'U1', 'U2'].includes(part.id)) continue
    part.trace = part.id === 'U1' ? 'cpu' : 'ram'
    const pose = required(shots[part.id])
    pose.route = { ...views.bare, frame: ['U1', 'U2', 'J1', 'J2'] }
    if (part.id === 'U1') pose.main.hidden = ['HS1']
  }
  const keys = ['first', 'second']
  const edge = (part: string) => ({
    part,
    parent: 'cpu',
    title: part,
    speed: 'aux',
    gate: 'selector',
    inferred: true,
  })
  const mode = (selection: string) => ({
    when: { selection },
    allocation: { first: { off: selection !== 'first' }, second: { off: selection !== 'second' } },
  })
  const logic = {
    platform: 'MUX47',
    parts,
    shots,
    targets: { cpu: 'U1', ram: 'J1' },
    absent: {
      pch: '逻辑集成于 U1',
      peg: '校验件无 PEG',
      m2all: '原理无 M.2',
      sata: '原理无 SATA',
      usb4: '无 USB4 端口',
      lan: '无以太网控制器',
      wifi: '无无线收发组件',
    },
    hubs: [{ key: 'cpu', part: 'U1', label: 'U1', parent: '' }],
    edges: { first: edge('J1'), second: edge('J2') },
    routes: { cpu: keys, ram: keys },
    memory: {
      slots: ['J1', 'J2'],
      parts: ['J1', 'J2'],
      channels: ['S'],
      topologies: ['single'],
      description: '合成串行校验样件，开关每次仅连接一个端点。图示流向为推定。',
    },
    controls: [
      {
        key: 'selection',
        label: '端点',
        scopes: ['cpu', 'ram'],
        options: [
          ['first', 'J1'],
          ['second', 'J2'],
        ],
      },
    ],
    defaults: { selection: 'first' },
    variants: keys.map(mode),
    budgets: [{ keys, width: 1, exclusive: true }],
    muxes: {
      selector: {
        part: 'U2',
        title: 'FK48 校验开关',
        source,
        side: 'front',
        inferred: true,
        width: 1,
        root: 'cpu',
        packages: [{ lanes: 1, center: [60.2, 11.5, -2], size: [7, 7] }],
        branches: { first: { 1: [0] }, second: { 1: [0] } },
      },
    },
  }
  const wire = (x: number, y: number) => [
    {
      paths: [
        [
          [44, 27, -2],
          [50, 21, -2.76],
          [60.2, 11.5, -2],
          [x, y, -2.76],
        ],
      ],
      hops: [{ gate: 'selector', lane: 0, package: 0, pin: 0, input: 0, at: 2 }],
    },
  ]
  return [logic, { wires: { first: wire(72, 20) } }, { wires: { second: wire(72, 10) } }]
}
export async function bindBoard(call: Call, model: z.output<typeof committed>, product: Article) {
  assert.ok(!model.ok && model.metrics.profileRequired && !model.metrics.profileImported)
  assert.ok(model.issues.some((issue) => issue.includes('BoardUX')))
  let expected = model.stamp
  const template = await call('geometry_profile', step.extend({ data: templateData }), {
    action: 'template',
    expected,
  })
  assert.equal(template.data.sku, product.sku)
  assert.equal(template.data.catalog.url, product.url)
  assert.equal(template.data.parts.length, 9)
  assert.deepEqual(template.data.edges, {})
  assert.deepEqual(template.data.memory.slots, [])
  assert.equal(required(template.data.catalog.specs[0])[1].length, 5)
  let cursor = template.cursor
  for (const patch of channels(template.data, product.url)) {
    const stage = await call('geometry_profile', step, {
      action: 'stage',
      expected,
      cursor,
      patch: JSON.stringify(patch),
    })
    assert.notEqual(cursor, stage.cursor)
    expected = stage.stamp
    cursor = stage.cursor
  }
  const row = await call(
    'geometry_profile',
    z.object({ total: num, next: num, data: z.array(z.array(num)) }),
    { action: 'template', path: ['wires', 'second', '0', 'paths', '0'], expected, offset: 1, limit: 2 },
  )
  assert.equal(row.total, 4)
  assert.equal(row.next, 3)
  assert.deepEqual(row.data[1], [60.2, 11.5, -2])
  const edit = await call('geometry_profile', step, {
    action: 'stage',
    path: ['wires', 'second', '0', 'paths', '0'],
    offset: 3,
    remove: 1,
    patch: JSON.stringify([
      [68, 10, -2.76],
      [72, 10, -2.76],
    ]),
    cursor,
    expected,
  })
  expected = edit.stamp
  cursor = edit.cursor
  const progress = await call(
    'geometry_state',
    z.object({ metrics: z.object({ progress: num, profileDraft: z.object({ wired: num }) }) }),
  )
  assert.equal(progress.metrics.profileDraft.wired, 2)
  assert.ok(progress.metrics.progress > model.metrics.progress && progress.metrics.progress < 1)
  const resumed = await call(
    'geometry_profile',
    step.extend({ data: z.object({ wires: z.record(str, z.unknown()) }) }),
    { action: 'template', expected, fields: ['memory', 'wires'] },
  )
  assert.equal(resumed.cursor, cursor)
  assert.deepEqual(Object.keys(resumed.data.wires), ['first', 'second'])
  const { checked } = await call(
    'geometry_profile',
    step.extend({ checked: z.object({ modes: num, muxes: num, blob: str }) }),
    { action: 'check', expected, cursor },
  )
  assert.equal(checked.modes, 2)
  assert.equal(checked.muxes, 1)
  const saved = await call(
    'geometry_profile',
    z.object({
      ok: z.boolean(),
      profile: z.object({ blob: str }),
      metrics: z.object({ profileImported: z.boolean() }),
      issues: z.array(str),
    }),
    { action: 'commit', expected, cursor, validated: checked.blob },
  )
  assert.equal(saved.profile.blob, checked.blob)
  assert.ok(saved.ok && saved.metrics.profileImported, JSON.stringify(saved.issues))
}
