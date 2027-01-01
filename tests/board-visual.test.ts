import { xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
const { BoardForm, boardFit } = await import('../packages/fit/src/specs-board.ts')
const { CpuSocket, MemoryType, MemoryForm, acceptsMemory } =
  await import('../packages/fit/src/specs-platform.ts')
const { DriveSize, DriveBus, DriveForm } = await import('../packages/fit/src/specs-storage.ts')
const { inCylinder, inspectPCB } = await import('../apps/workshop/tools/ps/pcb-clearance.ts')
const { visualGate, visualIssues, checklist, regions } =
  await import('../apps/workshop/tools/ps/visual-review.ts')
const { Vector3 } = await import('three')

test('published spellings do not make distinct or unknown standards interchangeable', () => {
  for (const ns of [BoardForm, CpuSocket, MemoryType, MemoryForm, DriveSize, DriveBus, DriveForm]) {
    assert.ok(Object.isFrozen(ns))
    for (const id of ns.values) assert.equal(ns.of(id), id)
    for (const value of [undefined, 'UNKNOWN', '', [], {}]) assert.equal(ns.same(value, value), false)
  }
  assert.ok(BoardForm.same('mATX', 'Micro‑ATX'))
  assert.ok(BoardForm.same('µATX', 'micro atx'))
  assert.ok(!BoardForm.same('Mini-DTX', 'Deep Mini ITX'))
  assert.ok(!CpuSocket.same('LGA2011', 'LGA2011-3'))
  assert.ok(!MemoryForm.same('UDIMM', 'CUDIMM'))
  assert.ok(!DriveBus.same('PCIe', 'NVMe'))
  assert.ok(!acceptsMemory({ type: 'DDR5' }, { type: 'DDR5', kind: 'SO-DIMM' }))
  assert.ok(acceptsMemory({ type: 'DDR5', memoryForms: ['SODIMM'] }, { type: 'DDR5', kind: 'SO-DIMM' }))
  assert.ok(DriveSize.same(2280, '2280'))
})

function trial() {
  const holes: [number, number, number][] = [
    [10, -10, 0],
    [165, -10, 0],
    [10, -160, 0],
    [165, -160, 0],
  ]
  const io = { min: xyz(-3, -154, -3), max: xyz(0, 3, 38) }
  return {
    b: {
      shape: 'deep mini itx',
      w: 201,
      h: 170,
      mount: {
        width: 201,
        height: 170,
        holes: holes.map((h) => h.slice(0, 2)),
        outliers: [],
        thickness: 1.6,
        io,
        peg: { min: xyz(30, -164, 0), max: xyz(95, -160, 9) },
      },
    },
    h: {
      formats: ['mITX', 'miniDTX'],
      maxW: 170,
      maxH: 203,
      trialEnvelope: { width: 210, height: 175 },
      layout: 'direct',
      mounts: {
        board: { at: xyz(0, 0, 1.6), holes, trayZ: -6, io: structuredClone(io) },
        gpu: { at: xyz(0, -160, 1), slots: 2, receiver: { pitch: 20.32 } },
      },
      keepouts: [{ min: xyz(211, -100, -5), max: xyz(225, -12, 20) }],
      routing: {
        zones: [
          { id: 'edge', role: 'window', axis: 2, size: xyz(10, 20, 1), at: xyz(179, -48, -5) },
          { id: 'glass', role: 'window', axis: 2, size: xyz(10, 20, 1), at: xyz(179, -48, 90) },
        ],
      },
    },
  }
}
test('mechanical trial uses the active drilling pattern, clear volume, rear opening and PCIe datum without SKU or processor', () => {
  const { b, h } = trial()
  assert.deepEqual(boardFit(h, b).covered, ['edge'])
  assert.equal(boardFit(h, b).trial, true)
  assert.equal(boardFit({ ...h, trialEnvelope: undefined }, b).fits, false)
  assert.equal(boardFit({ ...h, layout: 'bkb' }, b).fits, false)
  assert.equal(boardFit(h, { ...b, w: 211 }).fits, false)
  assert.equal(boardFit(h, { ...b, shape: 'M-ATX' }).fits, false)
  assert.equal(boardFit({ ...h, formats: ['ATX'] }, { shape: 'ATX', w: 244, h: 305 }).fits, false)
  for (const breakDatum of [
    (c: typeof h) => (required(c.mounts.board.holes[2])[0] = 11),
    (c: typeof h) => (c.mounts.board.io.min[1] = -146),
    (c: typeof h) => (c.mounts.board.trayZ = 1),
    (c: typeof h) => (c.mounts.gpu.at[1] = -151),
    (c: typeof h) => (required(c.keepouts[0]).min[0] = 193),
    (c: typeof h) => (c.keepouts.length = 0),
  ]) {
    const altered = structuredClone(h)
    breakDatum(altered)
    assert.equal(boardFit(altered, b).fits, false)
  }
})

test('hole tests catch adjacent, enclosing and tilted components only inside the clamping volume', async () => {
  const hit = (a: number[][]) =>
    inCylinder(
      a.map((p) => new Vector3(...p)),
      0,
      0,
      1,
      0,
      2,
    )
  assert.ok(
    hit([
      [-5, -5, 1],
      [5, -5, 1],
      [0, 8, 1],
    ]),
  )
  assert.ok(
    hit([
      [0.9, 0, 1],
      [4, 3, 1],
      [4, -3, 1],
    ]),
  )
  assert.ok(
    !hit([
      [-5, -5, 3],
      [5, -5, 3],
      [0, 8, 3],
    ]),
  )
  assert.ok(
    !hit([
      [0, 0, 10],
      [3, 1, 0],
      [3, -1, 0],
    ]),
  )
  assert.ok(
    !hit([
      [1, -5, 1],
      [1, 5, 1],
      [2, 0, 1],
    ]),
  )
  for (const category of ['gpu', 'aic', 'board'])
    await assert.rejects(inspectPCB(import.meta.dirname, { category }, Buffer.alloc(0)), /pcb-keepouts/)
})

test('review table matches the guide and blocks missing, copied, failed and stale records', () => {
  const p = { id: 'sample', category: 'chassis' },
    bytes = Buffer.from('current')
  const report = checklist(p, bytes)
  assert.equal(Object.keys(regions).length, 13)
  assert.equal(report.checks.length, 21)
  for (const lang of ['', '.zh-CN']) {
    const s = readFileSync(
      new URL('../docs/partscope-modeling/references/visual-review' + lang + '.md', import.meta.url),
      'utf8',
    )
    for (const [k, values] of Object.entries(regions)) {
      const fragment = s.split(' · ' + k + '\n')[1]?.split('\n## ')[0] || ''
      assert.deepEqual(
        fragment
          .split('\n')
          .filter((t) => t.startsWith('- '))
          .map((t) => t.split('`')[1]),
        values,
      )
    }
  }
  assert.ok(visualGate(import.meta.dirname, p, bytes, true).length)
  assert.ok(visualIssues(import.meta.dirname, p, bytes, report).length > 21)
  const absent = structuredClone(report)
  for (const row of absent.checks) row.status = 'na'
  assert.ok(visualIssues(import.meta.dirname, p, bytes, absent).includes('No applicable product regions'))
  const tmp = mkdtempSync(join(tmpdir(), 'ps-evidence-'))
  try {
    const copy = structuredClone(report)
    copy.reviewer = 'test'
    for (const [i, row] of copy.checks.entries()) {
      const name = i + '.png'
      Object.assign(row, { status: 'pass', source: 'measurement', observation: row.key, images: [name] })
      const bytes = Buffer.alloc(96, i % 2)
      bytes.writeUInt32BE(0x89504e47)
      writeFileSync(join(tmp, name), bytes)
    }
    assert.match(visualIssues(tmp, p, bytes, copy).join(' '), /distinct regional view/)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  report.checks.pop()
  report.checks.push({ ...required(report.checks[0]), status: 'fail' })
  const err = visualIssues(import.meta.dirname, p, bytes, report).join(' ')
  assert.match(err, /duplicate/)
  assert.match(err, /Missing region modes/)
  assert.match(required(visualIssues(import.meta.dirname, p, Buffer.from('revised'), report)[0]), /GLB/)
})
