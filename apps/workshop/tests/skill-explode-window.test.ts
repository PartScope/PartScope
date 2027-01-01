import type { StudyComponent, ExplodeModel } from '@partscope/renderer/studio/types'
import { sampleProject } from './project-fixtures.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { BoxGeometry } from 'three'
import { readHeader } from '../engine/glb.ts'
import { fromBOM } from '../engine/live.ts'
import { csvParts, validateBom } from '../engine/assembly.ts'
import { product as offlineProduct } from '../engine/publish.ts'
import { areaType, instanceType } from '../engine/production/contract.ts'
import { displacements, explodeTimeline, stagedExplosion, validExplodeWindow } from '../lib/motion-space.ts'
import { openProduct } from '../tools/ps-kit.ts'
import { checkTravel } from '../tools/ps/clearance.ts'
import { readContactField } from '../tools/ps/contacts.ts'
import { projectProduct } from '../tools/ps/product-view.ts'
import { checkComponents } from '../../../packages/store/src/view.ts'

const skill = { explodeSpace: 'world' }
const components: StudyComponent[] = [
  { id: 'carrier', explode: [0, 12, 0], explodeWindow: [0.25, 0.75] },
  { id: 'pin', parent: 'carrier', explode: [0, 8, 0], explodeWindow: [0, 0.25] },
  { id: 'sleeve', parent: 'pin', explode: [4, -2, -4] },
  { id: 'base', explode: [0, 0, 6], explodeWindow: [0.5, 1] },
]

test('分件的时间窗彼此独立，附属件继承上级位移，支持反向和局部展开', () => {
  const model = { components, skill }
  const motion = explodeTimeline(model)
  assert.equal(stagedExplosion(model), true)
  assert.equal(motion.staged, true)
  for (const [amount, carrier, pin, base] of [
    [0, 0, 0, 0],
    [0.125, 0, 4, 0],
    [0.25, 0, 8, 0],
    [0.5, 6, 14, 0],
    [0.75, 12, 20, 3],
    [1, 12, 20, 6],
    [0.375, 3, 11, 0],
    [0, 0, 0, 0],
  ] as const) {
    const delta = displacements(model, amount)
    assert.deepEqual(delta.get('carrier'), [0, carrier, 0])
    assert.deepEqual(delta.get('pin'), [0, pin, 0])
    assert.deepEqual(delta.get('base'), [0, 0, base])
    assert.deepEqual(delta.get('sleeve'), amount ? [4 * amount, pin - 2 * amount, -4 * amount] : [0, 0, 0])
    assert.deepEqual(motion.at('sleeve', amount), delta.get('sleeve'))
  }
  assert.deepEqual(displacements(model).get('sleeve'), [4, 18, -4])
  assert.deepEqual(displacements({ components }, 0.5).get('sleeve'), [2, -13, -2])
})

test('整程线性旧模型保留原位移，父件循环不会重复叠加', () => {
  const legacy: ExplodeModel = {
    components: [
      { id: 'root', parent: 'leaf', explode: [-3, 4, 8] },
      { id: 'leaf', parent: 'root', explode: [2, -2, 0] },
    ],
  }
  const timeline = explodeTimeline(legacy)
  assert.equal(timeline.staged, false)
  assert.equal(stagedExplosion(legacy), false)
  assert.deepEqual(timeline.breaks('leaf'), [])
  assert.deepEqual(timeline.at('leaf'), [-1, -2, 8])
  assert.deepEqual(timeline.at('leaf', 0.25), [-0.25, -0.5, 2])
})

test('分段净空检查覆盖继承的分界点，能发现首尾都安全的短时穿越', () => {
  const p: ExplodeModel = {
    components: [
      { id: 'riser', explode: [0, 2, 0], explodeWindow: [0.02, 0.08] },
      { id: 'low', parent: 'riser', explode: [0, -2, 0], explodeWindow: [0.1, 0.12] },
      { id: 'high', explode: [0, 0, 0] },
    ],
  }
  const pair = [{ low: 'low', high: 'high', axis: 'Y' }]
  const meta = {
    meshNodes: ['low', 'high'].map((name, i) => ({
      chain: [{ name }],
      min: [0, i * 2, 0],
      max: [1, i * 2 + 1, 1],
    })),
  }
  assert.deepEqual(displacements(p).get('low'), [0, 0, 0])
  const [bad] = checkTravel(p, meta, pair)
  assert.ok(bad && 'samples' in bad && bad.times)
  assert.equal(bad.closed, 1)
  assert.equal(bad.open, 1)
  assert.equal(bad.minDuring, -1)
  assert.equal(bad.samples[bad.times.indexOf(0.08)], -1)
  assert.equal(bad.ok, false)
  assert.ok(p.components[1] != null)
  p.components[1].explodeWindow = [0.02, 0.08]
  const [safe] = checkTravel(p, meta, pair)
  assert.ok(safe && 'samples' in safe)
  assert.equal(safe.ok, true)
  assert.equal(safe.minDuring, 1)
})

test('触点检查在盖板开始移动前仍能识别遮挡', () => {
  const model: ExplodeModel = {
    components: [{ id: 'bed' }, { id: 'cap', explode: [5, 0, 0], explodeWindow: [0.6, 1] }],
  }
  const meshes = ['bed', 'cap'].map((id, z) => ({
    id,
    mat: id,
    a: [0, 0, z, 1, 0, z, 0, 1, z],
    idx: [0, 1, 2],
  }))
  const spec = { owner: 'bed', material: 'bed', count: 1, faces: 1 }
  const run = readContactField(meshes, model, spec, [
    { name: 'closed', amount: 0.5, expect: 0 },
    { name: 'opening', amount: 0.8, expect: 1 },
  ])
  assert.equal(run.ok, true)
  assert.deepEqual(
    run.checks.map((q: { hits: number }) => q.hits),
    [0, 1],
  )
})

test('脚本、GLB、工坊草稿、交互试装和正式查看器保留相同时间窗', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ps-timed-parts-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const id = 'timed-parts'
  const base = { id, category: 'ram', dimensions: { width: 1, height: 1, depth: 1 } }
  const api = await openProduct(join(dir, 'build.ts'), { base })
  const part = { ...required(components[0]), name: '可动组件' }
  api.part(part)
  api.mesh(part.id, new BoxGeometry(1, 1, 1), api.doc.createMaterial('metal'))
  const product = await api.finish()
  const glb = readHeader(readFileSync(join(dir, 'product.glb'))).desc
  const node = required(glb.nodes).find((n) => n.extras?.partscopeId === part.id)
  assert.deepEqual(required(required(node).extras).explodeWindow, part.explodeWindow)
  const p = product
  assert.deepEqual(
    JSON.parse(readFileSync(join(dir, 'product.json'), 'utf8')),
    JSON.parse(JSON.stringify(product)),
  )
  assert.deepEqual(required(p.components[0]).explodeWindow, required(product.components[0]).explodeWindow)
  for (const trial of [false, true]) {
    const model = {
      id,
      skill,
      dimensions: p.dimensions,
      components: trial ? fromBOM(p.components) : p.components,
    }
    const item = await projectProduct({ dir, p, model, modelUrl: 'product.glb', trial })
    const view = checkComponents(JSON.parse(JSON.stringify(item.data)), id)
    assert.ok(view.components[0] != null)
    assert.deepEqual(view.components[0].explodeWindow, part.explodeWindow)
    assert.deepEqual(displacements(view, 0.5).get(part.id), [0, 6, 0])
  }
})

test('工坊清单、生产计划和离线查看器沿用同一可选字段，空白列按旧模型读取', () => {
  const header = 'id,name,kind,material,x,y,z,w,h,d,dx,dy,dz,explodeWindow'
  const row = 'pin,pin,ic,resin,1,1,0,1,1,1,0,10,0,'
  const parts = csvParts([header, row + '"[0.1,0.3]"', row.replace('pin,pin', 'base,base')].join('\n'))
  const bom = validateBom({ parts, zones: [] })
  const doc = { ...sampleProject('offline', 'kit'), bom }
  const view = offlineProduct(doc, '1.0.0')
  const motion = {
    components: view.components.map(({ id, parent, explode, explodeWindow }): StudyComponent => {
      assert.ok(validExplodeWindow(explodeWindow) || explodeWindow === undefined)
      assert.equal(explode.length, 3)
      return {
        id,
        parent,
        explode: [required(explode[0]), required(explode[1]), required(explode[2])],
        explodeWindow,
      }
    }),
  }
  assert.ok(view.components[0] != null)
  assert.deepEqual(view.components[0].explodeWindow, [0.1, 0.3])
  assert.ok(view.components[1] != null)
  assert.equal(Object.hasOwn(view.components[1], 'explodeWindow'), false)
  assert.deepEqual(displacements(motion, 0.05).get('pin'), [0, 0, 0])
  assert.deepEqual(displacements(motion, 0.05).get('base'), [0, -0.5, 0])
  for (const schema of [areaType, instanceType]) {
    assert.deepEqual(schema.shape.explodeWindow.parse([0.1, 0.3]), [0.1, 0.3])
    assert.throws(() => schema.shape.explodeWindow.parse([0.3, 0.1]))
  }
  assert.throws(() => csvParts(header + '\n' + row + 'broken'), /explodeWindow/)
})

test('工坊与模型包均拒绝非数值、空、倒置和越界时间窗', async () => {
  const base = { id: 'bad-time', category: 'ram', dimensions: { width: 1, height: 1, depth: 1 } }
  const api = await openProduct(import.meta.url, { base })
  assert.ok(validExplodeWindow([0, 1]))
  for (const w of [null, [], [0], [0, 1, 1], [-0.1, 1], [0.4, 0.4], [1, 0], [0, 1.1], ['0', 1], [0, NaN]]) {
    const part = { id: 'pin', center: [0, 0, 0], size: [1, 1, 1], explodeWindow: w }
    assert.equal(validExplodeWindow(w), false)
    assert.throws(() => api.part(part), /爆炸时间窗/)
    assert.throws(() => checkComponents({ ...base, components: [part] }, base.id), /爆炸时间窗/)
  }
})
