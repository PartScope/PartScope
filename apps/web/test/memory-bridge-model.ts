// Run from the project root with a workstation product.json. This test reads
// both GLBs in memory without publishing a model or touching the model store.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Group, Vector3, type InstancedMesh } from 'three'
import type { StationProduct } from '../../workshop/tools/ps/station.ts'
import type {
  MemoryInfo,
  MemorySeats,
  MemoryBridge,
  AssemblyAsset,
  HardwareProduct,
  BuildConfig,
} from '@partscope/fit/types'
import { product as fixtureProduct } from './fixtures/hardware.ts'
import { required } from './check.ts'
import { inventory } from '@partscope/fit/inventory'
import { evaluate } from '@partscope/fit/selection'
import { plan } from '@partscope/fit/placement'
import { readModel } from '@partscope/renderer/assembly/models'
import { memorySection } from '@partscope/renderer/assembly/memory'
import { motorSet, visibleBounds } from '@partscope/renderer/assembly/flow'
import { readInstalled } from '@partscope/store'
import { buildFitAsset } from '../../workshop/engine/stock/fit-asset.ts'
import products from '../src/platform/data.ts'

const path = process.argv[2]
if (!path) throw Error('请提供双条内存工位的 product.json 路径')
const local = (file: string) => readFileSync(join(dirname(path), file))
const product: StationProduct = JSON.parse(readFileSync(path, 'utf8'))
const rig: { name: string; info: MemoryInfo } = JSON.parse(local('rig.json').toString('utf8'))
const info = rig.info
assert.ok(info.rotors && info.bridge && info.modules && info.thickness)
const raw = local('product.glb')
const source = { ...product, rotors: info.rotors, spin: info.rotors.flatMap((r) => r.ids) }
const { asset: packed, stats } = await buildFitAsset(raw, 'ram', info, [], source)
const { lighting: _stationLighting, ...data } = source
const ram: HardwareProduct = {
  ...fixtureProduct(3, product.id),
  name: product.name,
  brand: product.brand,
  rig,
  data,
  modelUrl: 'kit.glb',
  fitUrl: 'kit.glb.gz',
}
const catalog = inventory([...products.filter((p) => p.id !== ram.id), ram])

// Geometry, owner transforms and shaft motion are tested here. Decoding
// material pixels belongs to the WebGL test and requires an actual browser.
Object.defineProperties(globalThis, {
  self: { configurable: true, value: globalThis },
  location: { configurable: true, value: { href: 'http://localhost/' } },
})
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} })
const original = globalThis.fetch
globalThis.fetch = async (url, init) =>
  url === ram.modelUrl
    ? new Response(raw)
    : url === ram.fitUrl
      ? new Response(new Uint8Array(packed))
      : original(url, init)
type BoardSummary = Pick<MemoryBridge, 'pitch' | 'estimated' | 'height' | 'reason' | 'removed'> & {
  board: string
  offset?: number
  slots?: number[]
  obstacles?: string[]
  warnings: string[]
  options: Pick<MemoryBridge['options'][number], 'slots' | 'offset' | 'hits'>[]
}
const boards: BoardSummary[] = []
const report = { id: ram.id, owners: product.components.length, stats, boards }
const expected = product.components
  .map((p) => p.id)
  .filter((id) => !info.fitHidden?.includes(id))
  .sort()
const loaded: Awaited<ReturnType<typeof readModel>>[] = []
try {
  for (const compact of [false, true]) {
    const asset = await readModel(ram, new AbortController().signal, () => {}, { compact })
    loaded.push(asset)
    assert.equal(asset.reduced, compact)
    for (const { id } of product.components) assert.ok(asset.parts.has(id.toLowerCase()), id)
    for (const { id, product: p } of catalog.groups.board) {
      assert.ok(p)
      const board: AssemblyAsset = p.viewerUrl
        ? JSON.parse(readInstalled(p.viewerUrl).toString('utf8'))
        : { profile: p.profile, data: required(p.data) }
      const current = { board: id, memory: ram.id }
      const trial = plan(evaluate(catalog, current), { board, memory: asset }, current)
      if (!trial.plan.memory) continue
      const seats: MemorySeats | undefined = trial.memorySeats ? JSON.parse(trial.memorySeats) : undefined
      const check = evaluate(catalog, current, seats)
      const initial = required(check.fit.memoryBridge)
      if (!compact)
        report.boards.push({
          board: id,
          pitch: initial.pitch,
          estimated: initial.estimated,
          height: initial.height,
          offset: initial.selected?.offset,
          options: initial.options.map((o) => ({ slots: o.slots, offset: o.offset, hits: o.hits })),
          warnings: check.issues
            .filter((o) => o.level === 'warn' && o.keys.includes('memory'))
            .map((o) => o.label),
          slots: initial.selected?.slots,
          obstacles: initial.selected?.hits,
          reason: initial.reason,
          removed: initial.removed,
        })
      for (const memoryBridge of [undefined, 'off', ...initial.options.map((o) => o.index)] as const) {
        const config: BuildConfig = { ...current, memoryBridge }
        const result = evaluate(catalog, config, seats)
        const state = required(result.fit.memoryBridge)
        const places = plan(result, { board, memory: asset }, config).plan.memory
        assert.ok(places != null)
        assert.equal(places.length, state.active ? 3 : 2, id)
        const seen: string[] = [],
          motors: Parameters<typeof motorSet>[1] = [],
          clones: InstancedMesh[] = []
        let shafts = 0
        for (const placement of places) {
          const section = memorySection(asset, required(placement.memoryIds), clones, [])
          const wrap = new Group(),
            anchor = new Group()
          assert.ok(placement.datum != null)
          anchor.position.copy(placement.datum).negate()
          assert.ok(section != null)
          anchor.add(section)
          wrap.add(anchor)
          assert.ok(placement.center != null)
          wrap.position.copy(placement.center)
          assert.ok(placement.rot != null)
          wrap.quaternion.copy(placement.rot)
          const box = visibleBounds(wrap)
          const size = box.getSize(new Vector3())
          if (!placement.memoryBridge)
            assert.ok(Math.abs(Math.min(size.x, size.y) - info.thickness) < 0.1, id)
          else assert.ok(Math.abs(box.max.z - placement.center.z - info.bridge.top) < 0.1, id)
          wrap.traverseVisible((n) => {
            if (typeof n.userData.partscopeId === 'string') seen.push(n.userData.partscopeId)
          })
          shafts += motorSet(wrap, motors)
        }
        assert.equal(shafts, state.active ? info.rotors.length : 0)
        assert.deepEqual(seen.sort(), state.active ? expected : info.modules.flatMap((m) => m.ids).sort())
        for (const motor of motors) {
          const center = motor.node.getWorldPosition(new Vector3())
          const before = motor.node.quaternion.clone()
          motor.node.rotateOnAxis(motor.axis, motor.rate / 30)
          assert.ok(before.angleTo(motor.node.quaternion) > 0)
          assert.ok(center.distanceTo(motor.node.getWorldPosition(new Vector3())) < 1e-6)
        }
        for (const mesh of clones) mesh.dispose()
      }
    }
  }
  assert.ok(
    report.boards.some((b) => b.offset != null),
    '没有成功落位的跨架',
  )
  console.log(JSON.stringify(report, null, 2))
} finally {
  for (const asset of loaded) asset.dispose()
  globalThis.fetch = original
}
