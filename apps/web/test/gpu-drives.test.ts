import type { BuildConfig, AssemblyAssets, CardDrive } from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { readInstalled } from '@partscope/store'
import products from '../src/platform/data.ts'
import { inventory } from '@partscope/fit/inventory'
import { decode, encode, evaluate, replace } from '@partscope/fit/selection'
import { exportDrives, gpuDrivePort } from '@partscope/fit/storage'
import { reviseGpu } from '@partscope/fit/expansion'
import { plan } from '@partscope/fit/placement'
import { bayCatalog, isBay, installedBay, locateTray } from '../src/features/atlas/bay-picker.ts'

const board = 'mpg-z890i-edge-ti-wifi'
const drive = 's990-2tb-bare'
const gpu = 'fixture-dual-storage'
const bare = products.find((p) => p.id === 'geforce-rtx-5070-fe')
const main = products.find((p) => p.id === board)
const port = {
  id: 'm2-1',
  label: 'M.2',
  formats: [2280],
  noSink: true,
  sata: false,
  gen: 5,
  width: 4,
  at: [35, 22, -6],
  along: [0, -1, 0],
  normal: [0, 0, -1],
  hide: ['pad-film'],
  members: ['backdoor'],
  requiredHostLanes: 16,
  bifurcation: ['x8/x8', 'x8/x4/x4'],
} satisfies CardDrive
assert.ok(bare != null)
const info = { ...required(bare.rig).info, mechanical: 16, lanes: 8, gen: 4, drives: [port] }
const card = { ...bare, id: gpu, rig: { ...required(bare.rig), info } }
const lib = [...products, card]
const index = inventory(lib)
const config = { board, gpu, drive, driveSlot: 'gpu/gpu/1' }
const check = (c: BuildConfig) => evaluate(index, c)

function variant(disk = {}, slot = {}) {
  const items = lib.map((p) => {
    if (p !== main && p.id !== drive) return p
    const info = required(p.rig).info
    const change =
      p === main
        ? { expansionSlots: required(required(info).expansionSlots).map((s) => ({ ...s, ...slot })) }
        : disk
    return { ...p, rig: { ...required(p.rig), info: { ...info, ...change } } }
  })
  return evaluate(inventory(items), config)
}

test('graphics and onboard NVMe have independent links on one mechanical ×16 edge', () => {
  const r = variant({ gen: 5, bus: 'PCIe 5.0 ×4' })
  assert.ok(r.fit.expansion.gpu != null)
  assert.equal(r.fit.expansion.gpu.link, 'Gen 4 ×8')
  const [d] = exportDrives(r)
  assert.ok(d != null)
  assert.equal(d.slot, 'gpu/gpu/1')
  assert.ok('connection' in d && d.connection)
  assert.match(d.connection, /Gen 5 ×4.*待核/)
  assert.ok(d.steps != null)
  assert.match(d.steps, /BIOS.*x8\/x8/)
  const disk = required(exportDrives(check(config))[0])
  assert.ok('connection' in disk && disk.connection)
  assert.match(disk.connection, /Gen 4 ×4/)
  const short = variant({}, { lanes: 8, linkModes: [] })
  assert.equal(required(exportDrives(short)[0]).installed, false)
  assert.ok(short.fit.storage.units[0]?.reason != null)
  assert.match(short.fit.storage.units[0].reason, /×8.*×16/)
  const split = variant({}, { linkModes: [[4, 4, 4, 4]] })
  assert.ok(split.fit.storage.units[0]?.install != null)
  assert.match(split.fit.storage.units[0].install, /不匹配/)
})

test('the plug, flipped face, protective film and explosion follow the installed adapter', () => {
  assert.ok(main != null)
  const refs: AssemblyAssets = {
    board: JSON.parse(readInstalled(required(main.viewerUrl)).toString('utf8')),
    gpu: { data: { components: [] }, anchors: { pegTip: new Vector3(...required(info.edge?.tip)) } },
    drive: { data: { components: [] } },
  }
  const p = plan(check(config), refs, config).plan
  const host = required(p.gpu?.[0]),
    disk = required(p.drive?.[0])
  assert.ok(host.center && host.datum && host.rot && host.shift && host.hide)
  assert.ok(disk.center && disk.shift && disk.rot)
  const vec = (a: number[]) => new Vector3(...a)
  assert.equal(disk.face, 'plug')
  assert.ok(
    disk.center.distanceTo(vec(port.at).sub(host.datum).applyQuaternion(host.rot).add(host.center)) < 1e-6,
  )
  const normal = vec(port.normal).applyQuaternion(host.rot)
  assert.ok(vec([0, 0, 1]).applyQuaternion(disk.rot).distanceTo(normal) < 1e-6)
  assert.ok(disk.shift.distanceTo(normal.multiplyScalar(40).add(host.shift)) < 1e-6)
  assert.ok(host.hide.includes('pad-film'))
})

test('builder and atlas reject incompatible or unregistered sockets', () => {
  for (const mismatch of [{ heatsink: true }, { format: 2242, length: 42 }, { sata: true, bus: 'SATA' }])
    assert.ok(required(variant(mismatch).fit.storage.units[0]).reason)
  assert.equal(isBay(bare), false)
  assert.equal(isBay(card), true)
  for (const invalid of [
    { normal: port.along },
    { along: [0, 0, 0] },
    { at: [NaN, 0, 0] },
    { formats: [] },
  ] satisfies Partial<CardDrive>[])
    assert.equal(gpuDrivePort({ ...port, ...invalid }), false)
  const atlas = bayCatalog(card, lib)
  assert.equal(required(locateTray(atlas, 'backdoor')).key, port.id)
  const { tray } = required(installedBay(atlas, [{ tray: port.id, drive }])[0])
  assert.ok('m2' in tray)
  assert.equal(tray.m2, true)
  assert.equal(installedBay(atlas, [{ tray: port.id, drive: '9550-pro' }]).length, 0)
})

test('sharing, promotion and replacement preserve the disk on its own GPU instance', () => {
  const two = { ...config, gpus: [{ key: 'g1', id: gpu }], second: drive, secondSlot: 'gpu/g1/1' }
  assert.deepEqual(decode(encode(two).slice('#build/list/'.length)), two)
  assert.ok(bare != null)
  assert.equal(replace(two, 'gpu', bare.id, index).driveSlot, 'pending')
  assert.equal(reviseGpu(two, 'g1').secondSlot, 'pending')
  const next = replace(two, 'gpu', undefined, index)
  assert.equal(next.secondSlot, config.driveSlot)
  assert.equal(next.driveSlot, 'pending')
})
