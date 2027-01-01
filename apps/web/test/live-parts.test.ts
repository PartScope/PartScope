import { required } from './check.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  liveEdition,
  partLink,
  readPartLink,
  candidates,
  partPlan,
  stageView,
  origins,
  travels,
  resolvePart,
  coverFor,
  packagedChip,
} from '../src/features/live/LivePartView.ts'

test('camera-only resubmission updates the frame without changing the asset', () => {
  const base = { hash: 'same', skill: {}, components: [] }
  const prev = liveEdition(base, 37),
    next = liveEdition({ ...base, skill: { boardPoses: {} } }, 38)
  assert.equal(prev.hash, next.hash)
  assert.notEqual(prev.edition, next.edition)
  assert.equal(next.components, base.components)
  assert.equal('edition' in base && base.edition !== undefined, false)
  const release = { hash: 'mesh', edition: 'display' }
  assert.equal(liveEdition(release, 4), release)
})

// Measured dimensions of a 113-group uncommitted frame. Only a compact
// synthetic subset is needed for the camera and routing test.
const panel = {
  id: 'IO_SHIELD',
  label: '后方 I/O 挡板',
  kind: 'guard',
  role: '机箱后窗随附件 ×1',
  side: 'front',
  center: [1.912, 83.915, 0.7745],
  size: [3.77, 158.2, 43.56],
  hotspot: true,
  explode: [-64, 0, 0],
}
const socket = {
  id: 'KB_MS',
  label: '键盘与鼠标',
  kind: 'socket',
  side: 'front',
  center: [13.568, 33.635, -4.7095],
  size: [18.54, 15.7993, 31.102],
  explode: [0, 0, 0],
}
const lid = {
  id: 'VRM_LID',
  kind: 'guard',
  side: 'front',
  center: [68.1935, 89.1025, 21.9965],
  size: [134.847, 177.677, 1.21],
}
const model = { dimensions: { width: 267, height: 305 }, components: [lid, socket, panel] }
test('frame links preserve hash, selected part, view and exact sequence', () => {
  const hash = 'b'.repeat(64)
  const url = partLink('tachyon-ice', 'IO_SHIELD', 'pull', 5, hash)
  assert.deepEqual(readPartLink(url), {
    id: 'tachyon-ice',
    part: 'IO_SHIELD',
    seq: 5,
    view: 'pull',
    frame: hash,
  })
  assert.equal(required(readPartLink('#progress/current/part/KB_MS')).view, 'detail')
  assert.equal(required(readPartLink(partLink('live-v2', '上盖', 'solo'))).part, '上盖')
  for (const key of [
    '#live/x/bom/A',
    '#live/x/part/fake/other',
    '#live/x/part/%zz',
    '#live/x/part/%2F',
    '#live/x/part/X?view=unknown',
    '#live/x/part/X?step=2.5',
    '#live/x/part/X?frame=test',
  ]) {
    assert.equal(readPartLink(key), null)
  }
})
test('a partial follow-up cannot hide the most recent view for an existing part or mix model hashes', () => {
  const h = 'c'.repeat(64),
    v = 'd'.repeat(64)
  const step = { hash: h, seq: 1 }
  const s = {
    id: 'tachyon-ice',
    model: { components: [socket], hash: 'a'.repeat(64) },
    steps: [step],
    partFrames: { IO_SHIELD: 1 },
    saved: { hash: v, components: [panel] },
  }
  const follow = required(readPartLink(partLink(s.id, panel.id, 'pull')))
  assert.deepEqual(resolvePart(s, follow), { step })
  assert.deepEqual(resolvePart(s, { ...follow, frame: v, seq: 1 }), { stale: true })
  assert.deepEqual(resolvePart(s, { ...follow, frame: h, seq: 1 }), { step })
  assert.deepEqual(resolvePart(s, { ...follow, id: 'other' }), undefined)
  const pinned = readPartLink(partLink(s.id, panel.id, 'detail', null, v, true))
  assert.ok(pinned != null)
  assert.equal(pinned.saved, true)
  assert.deepEqual(resolvePart(s, pinned), { saved: true })
  assert.deepEqual(resolvePart(s, { ...pinned, frame: h }), { stale: true })
  assert.deepEqual(resolvePart({ ...s, partFrames: {} }, follow), { saved: true })
  assert.equal(resolvePart({ ...s, model: { components: [panel] } }, follow), undefined)
  assert.equal(readPartLink('#live/a/part/b?source=saved&step=4'), null)
})
test('shield opens to exterior with upper lip up and seven ports remain in place on separation', () => {
  const setup = {
    ...model,
    components: [
      panel,
      lid,
      ...Array.from({ length: 7 }, (_, i) => ({ ...socket, id: 'PORT_' + i, center: [11, 15 + i * 21, -3] })),
    ],
  }
  const before = JSON.stringify(setup)
  const plan = partPlan(setup, panel)
  assert.equal(plan.target, 'IO_SHIELD')
  assert.deepEqual(plan.up, [0, 0, 1])
  assert.deepEqual(required(plan.direction), [-1, 0, 0.018])
  assert.equal(required(plan.hidden).size, 0)
  const pull = partPlan(setup, panel, 'pull')
  assert.deepEqual(pull.offset, { IO_SHIELD: [-64, 0, 0] })
  assert.equal(required(pull.hidden).size, 0)
  assert.equal(required(pull.frame).length, 8)
  assert.ok(!required(pull.frame).includes('VRM_LID'))
  assert.ok(required(pull.direction)[2] > 0.7)
  const remove = partPlan(setup, panel, 'remove')
  assert.deepEqual([...required(remove.hidden)], ['IO_SHIELD'])
  assert.equal(required(remove.frame).length, 7)
  const solo = partPlan(setup, panel, 'solo')
  assert.equal(required(solo.hidden).size, 8)
  assert.equal(required(solo.hidden).has('IO_SHIELD'), false)
  assert.equal(JSON.stringify(setup), before)
})
test('opposite short axis, absent release vectors and part filters are handled without guessing', () => {
  const alt = { ...panel, size: [140, 2, 40], center: [102, 298, 4], explode: [0, 43, 0] }
  const setup = { ...model, components: [alt, socket] }
  assert.deepEqual(partPlan(setup, alt).direction, [0, -1, 0.018])
  assert.equal(travels(socket), false)
  assert.throws(() => partPlan(model, socket, 'pull'), /分离向量/)
  assert.throws(() => partPlan(model, alt), /未找到/)
  assert.deepEqual(candidates(model, 'io shield'), [panel])
  assert.deepEqual(candidates(model, '', 'movable'), [panel])
  assert.equal(candidates(model, '后窗')[0], panel)
  const test: { call: ReturnType<typeof partPlan> | null; arrange(v: ReturnType<typeof partPlan>): void } = {
    call: null,
    arrange(v) {
      this.call = v
    },
  }
  stageView(test, setup, alt, 'solo', { instant: true })
  assert.ok(test.call != null)
  assert.equal(test.call.target, alt.id)
  assert.equal(test.call.instant, true)
})
test('explicit sample and mixed origin metadata never label target material as measured internal proof', () => {
  const stream = { id: 'module', name: 'Trident Z5 Royal DDR5 金色', label: '银色样板参照' }
  const mixed = {
    components: [
      { id: 'face', kind: 'spreader' },
      { id: 'EDGE_PCB', kind: 'base', source: { kind: 'donor-overlay' } },
      { id: 'DNR_PCB', kind: 'base', source: { kind: 'donor' } },
      { id: 'U1', kind: 'ic', source: { kind: 'donor', stockKey: 'local.package@1' } },
      { id: 'DNR_A4', kind: 'ic', source: { kind: 'donor', stockKey: 'local.package@1' } },
    ],
  }
  assert.equal(origins(stream, model), null)
  assert.deepEqual(origins(stream, mixed), {
    total: 4,
    layout: 2,
    overlay: 1,
    remaining: 1,
    target: '金色实物外观',
    donor: '银色样板内构',
    stock: 1,
  })
  assert.equal(candidates(mixed, '', 'relative').length, 4)
  assert.deepEqual(
    candidates(mixed, '', 'target').map((p) => p.id),
    ['face'],
  )
  assert.equal(required(origins({ name: 'Other' }, mixed)).donor, '样板内部布局')
  assert.equal(required(origins({ name: 'Trident Z5 Royal DDR5' }, mixed)).target, '目标实物外观')
  const back = { id: 'U1', size: [10, 12, 0.9], side: 'back', center: [51, 29, -1.065], kind: 'ic' }
  assert.ok(required(partPlan({ components: [back] }, back).direction)[2] < 0)
})

import {
  defaultIssueRole,
  deliveryText,
  issueActivity,
  issueDraft,
  issueTasks,
  packIssue,
} from '../src/features/live/LiveIssue.ts'

test('feedback chooses the selected source, with an explicit restart only for an editable stage', () => {
  const phases = { donorModel: { partial: true }, prepModel: { partial: true }, model: { partial: false } }
  const sample = {
    id: 'sample',
    state: 'sample',
    tasks: {
      identify: { state: 'done' },
      official: { state: 'done' },
      handoff: { state: 'queued' },
      prepModel: { state: 'done', attempts: 4 },
      donorModel: { state: 'done', attempts: 2 },
      model: { state: 'queued', attempts: 0 },
    },
  }
  const tasks = issueTasks(sample, phases)
  const edge = { id: 'EDGE_PCB', source: { kind: 'donor-overlay' } },
    chip = { id: 'DNR_U1', source: { kind: 'donor' } },
    front = { id: 'face' }
  const frame = { components: [front, chip, edge] }
  for (const part of [edge, chip]) {
    assert.equal(defaultIssueRole(tasks, { frame, source: 'prefab', part }), 'donorModel')
  }
  assert.equal(defaultIssueRole(tasks, { frame, source: 'prefab', pose: { view: 'inside' } }), 'donorModel')
  assert.equal(defaultIssueRole(tasks, { frame, source: 'prefab', part: front }), 'prepModel')
  assert.equal(issueActivity(sample.state, tasks[0]), 'restart')
  assert.deepEqual(issueTasks({ ...sample, state: 'signed' }, phases), [])
  const busy = { id: 'test', state: 'running', tasks: { model: { state: 'running' } } }
  assert.equal(defaultIssueRole(issueTasks(busy, phases), { source: 'live', part: panel }), 'model')
  assert.equal(issueActivity(busy.state, busy.tasks.model), 'running')
  assert.equal(issueActivity('running', { state: 'done' }), 'restart')
  assert.equal(issueActivity('queued', { state: 'queued' }), 'queued')
  assert.match(deliveryText({ delivery: 'queued' })[0], /等待/)
  assert.match(deliveryText({ delivery: 'confirm' })[0], /确认/)
  assert.match(deliveryText({ delivery: 'sent' })[0], /已接收/)
  assert.match(deliveryText({ delivery: 'checked' })[0], /待复验/)
  assert.doesNotMatch(deliveryText({ delivery: '' })[0], /接收/)
})
test('same draft survives retry, changed messages are distinct, and the little-endian byte sizes include UTF-8 notes', async () => {
  const context = {
    id: 'demo',
    rev: 4,
    source: 'prefab',
    seq: 7,
    hash: 'd'.repeat(64),
    pose: { view: 'detail', eye: [1, 0, 0], up: [0, 0, 1], aim: [0, 0, 0] },
    part: 'U1',
    point: [0.43, 0.67],
  }
  const body = { target: 'donorModel', note: ' 请核对这里的开孔。 ', context }
  const blob = new Blob([new Uint8Array(751).fill(125)])
  const draft = issueDraft(null, body, blob)
  const repeat = issueDraft(draft, structuredClone(body), blob)
  assert.equal(draft, repeat)
  for (const d of [
    issueDraft(draft, { ...body, note: '修正' }, blob),
    issueDraft(draft, { ...body, target: 'prepModel' }, blob),
    issueDraft(draft, { ...body, context: { ...context, point: [0.43, 0.65] } }, blob),
  ]) {
    assert.notEqual(draft.data.nonce, d.data.nonce)
  }
  const packed = packIssue(draft)
  assert.equal(packed.type, 'application/octet-stream')
  assert.ok(packed.body instanceof Blob)
  const bytes = Buffer.from(await packed.body.arrayBuffer()),
    n = bytes.readUInt32LE(0)
  const json: unknown = JSON.parse(bytes.subarray(4, n + 4).toString('utf8'))
  assert.deepEqual(json, {
    nonce: draft.data.nonce,
    target: body.target,
    mode: 'edit',
    restart: true,
    note: body.note.trim(),
    lengths: [blob.size],
    context,
  })
  assert.deepEqual(bytes.subarray(n + 4), Buffer.from(await blob.arrayBuffer()))
  const plain = packIssue(
    issueDraft(draft, { target: 'model', note: '孔径待核对', context: undefined }, null),
  )
  assert.equal(plain.type, 'application/json')
  assert.ok(typeof plain.body === 'string')
  assert.deepEqual(JSON.parse(plain.body).lengths, [])
  assert.ok(!('context' in JSON.parse(plain.body)))
})

test('a soldered chipset stays on board while its own spreader lifts and seats', () => {
  const chip = {
    id: 'ABC_PCH',
    kind: 'ic',
    side: 'front',
    parent: 'PCB',
    center: [15, 40, 1.5],
    size: [10, 12, 2],
    explode: [0, 0, 0],
  }
  const cover = {
    id: 'ABC',
    kind: 'spreader',
    side: 'front',
    parent: 'PCB',
    center: [14, 42, 6],
    size: [24, 24, 6],
    explode: [1, 2, 30],
  }
  const ret = { id: 'ABC_RETAINERS', kind: 'fastener', parent: 'PCB', explode: [0, 0, -10] }
  const frame = { ...model, components: [...model.components, chip, cover, ret] }
  const before = JSON.stringify(frame)
  assert.equal(coverFor(frame, chip), cover)
  assert.equal(packagedChip(frame, cover), chip)
  for (const [view, n] of [
    ['detail', 2],
    ['covered', 0],
    ['lift', 0],
  ] as const) {
    assert.ok(view != null)
    const plan = partPlan(frame, chip, view)
    assert.equal(plan.target, chip.id)
    assert.equal(required(plan.hidden).size, n)
    assert.ok(!required(plan.hidden).has('IO_SHIELD') && !required(plan.hidden).has('VRM_LID'))
    assert.equal(required(readPartLink(partLink('board', chip.id, view))).view, view)
    if (view === 'covered') assert.equal(required(plan.frame), cover.id)
    if (view === 'detail') assert.deepEqual([...required(plan.hidden)], [cover.id, ret.id])
    if (view === 'lift') {
      assert.deepEqual(plan.offset, { ABC: cover.explode, ABC_RETAINERS: ret.explode })
      assert.deepEqual(required(plan.frame), [cover.id, chip.id])
      assert.equal(plan.offset[chip.id], undefined)
    }
  }
  assert.equal(JSON.stringify(frame), before)
  for (const changed of [{ side: 'back' }, { center: [140, 42, 6] }, { parent: 'other' }, { id: 'XYZ' }]) {
    const unrelated = { components: [chip, { ...cover, ...changed }] }
    assert.equal(coverFor(unrelated, chip), undefined)
    assert.throws(() => partPlan(unrelated, chip, 'lift'), /对应/)
  }
  assert.throws(
    () => partPlan({ components: [chip, { ...cover, explode: [0, 0, 0] }] }, chip, 'lift'),
    /方向/,
  )
})

test('a seated cartridge lifts with all children and leaves the fixed socket behind', () => {
  const socket = { id: 'DIMM2', kind: 'socket', center: [253.19, 93.705, -11.89], size: [11.47, 145.9, 15.6] }
  const root = {
    id: 'DIMM2_CARD',
    parent: socket.id,
    kind: 'base',
    center: [253.19, 93.5, 10.585],
    size: [1.602, 129, 44],
    explode: [0, 0, 57],
  }
  const cover = { id: 'DIMM2_SINK_1', kind: 'spreader', parent: root.id, explode: [-24, 0, 0] }
  const drive = { id: 'DIMM2_CARD_2', kind: 'socket', parent: root.id, explode: [12, 0, 0] }
  const post = { id: 'post', parent: drive.id, explode: [0, 2, 0] }
  const pcb = { id: 'PCB', kind: 'board' }
  const model = { components: [pcb, socket, root, cover, drive, post] }
  for (const selected of [socket, root]) {
    const rigid = partPlan(model, selected, 'pull')
    assert.deepEqual(rigid.offset, {
      DIMM2_CARD: [0, 0, 57],
      DIMM2_SINK_1: [0, 0, 57],
      DIMM2_CARD_2: [0, 0, 57],
      post: [0, 0, 57],
    })
    const taken = partPlan(model, selected, 'remove')
    assert.deepEqual(taken.hidden, new Set([root.id, cover.id, drive.id, post.id]))
    assert.equal(taken.frame, socket.id)
    assert.deepEqual(partPlan(model, selected, 'detail').hidden, new Set())
    const outer = partPlan(model, selected, 'uncover'),
      inner = partPlan(model, selected, 'reverseCard')
    assert.equal(required(outer.direction)[0], -required(inner.direction)[0])
    assert.deepEqual(outer.offset, inner.offset)
    assert.equal(required(outer.hidden).has(cover.id), true)
    assert(!required(inner.hidden).has(drive.id))
  }
  assert.deepEqual(partPlan(model, root, 'solo').hidden, new Set(['PCB', 'DIMM2']))
  assert.deepEqual(
    partPlan(model, socket, 'solo').hidden,
    new Set(['PCB', root.id, cover.id, drive.id, post.id]),
  )
  assert.equal(required(readPartLink(partLink('board', root.id, 'reverseCard'))).view, 'reverseCard')
  root.parent = ''
  assert.throws(() => partPlan(model, root, 'uncover'), /未包含/)
})

import { backAssembly, bareParts } from '../src/features/live/LivePartView.ts'
test('fitted label travels with the rear plate, but remains independently selectable', () => {
  const root = {
    id: 'cover',
    kind: 'spreader',
    role: 'exterior-spreader',
    side: 'back',
    center: [64, 22, -3],
    size: [129, 32, 1],
    explode: [0, 0, -31],
  }
  const label = {
    id: 'label',
    kind: 'label',
    role: 'exterior-label',
    side: 'back',
    center: [111, 21, -3.6],
    size: [34, 7, 0.1],
    explode: [0, 0, -48],
  }
  const base = { id: 'DNR_PCB', kind: 'base', side: 'back' },
    guide = { id: 'crown', kind: 'light', side: 'top', role: 'exterior-light' }
  const other = { ...label, id: 'DNR_chip', source: { kind: 'donor' } }
  const asset = { components: [base, root, label, guide, other, { id: 'EDGE', kind: 'contact' }] }
  assert.deepEqual(required(backAssembly(asset)).ids, ['cover', 'label'])
  assert.deepEqual([...bareParts(asset)], ['cover', 'label', 'crown'])
  const pull = partPlan(asset, root, 'pull')
  assert.deepEqual(pull.offset, { cover: root.explode, label: root.explode })
  assert.ok(required(pull.frame).includes(base.id))
  assert.deepEqual(partPlan(asset, root, 'remove').hidden, new Set(['cover', 'label']))
  assert.deepEqual(partPlan(asset, label, 'pull').offset, { label: label.explode })
  assert.equal(backAssembly({ components: [root, { ...root, id: 'second' }] }), undefined)
})

test('folded returns follow each plate and stationary board markings survive opening the covers', () => {
  const front = { id: 'face', side: 'front', kind: 'spreader', explode: [0, 0, 23] }
  const back = { id: 'back', side: 'back', kind: 'spreader', role: 'exterior-spreader', explode: [0, 0, -29] }
  const type = { kind: 'trim', role: 'exterior-trim' }
  const a = { ...front, id: 'edge-a', ...type },
    b = { ...back, id: 'edge-b', ...type }
  const mark = { ...type, id: 'point', side: 'front', explode: [0, 0, 0] }
  const model = { components: [front, back, a, b, mark] }
  assert.deepEqual(partPlan(model, front, 'pull').offset, { face: front.explode, 'edge-a': front.explode })
  assert.deepEqual(partPlan(model, back, 'remove').hidden, new Set(['back', 'edge-b']))
  assert.deepEqual(partPlan(model, front, 'solo').frame, ['face', 'edge-a'])
  assert.equal(bareParts(model).has('point'), false)
  assert.equal(bareParts(model).has('edge-a'), true)
})
