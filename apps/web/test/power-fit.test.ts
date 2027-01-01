import type { PsuInfo, HardwareProduct } from '@partscope/fit/types'
import { sku, product } from './fixtures/hardware.ts'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { inventory, resolveConfig, names, exampleFor } from '@partscope/fit/inventory'
import { evaluate } from '@partscope/fit/selection'
import products from '../src/platform/data.ts'
const base = products.filter((p) => p.type !== 6)
const shared: PsuInfo = {
  size: [100, 63.5, 125],
  factor: 'SFX',
  watts: 1000,
  eps: 2,
  gpu16: 1,
  gpu16Type: '12V-2x6',
  gpu16Ports: 2,
  shared8: 6,
}
const psu = (info: PsuInfo, id = 'sample-psu') => sku(6, id, info)
const simulated = (info: PsuInfo, board: string = names.edge) => {
  const ix = inventory([...base, psu(info)])
  return evaluate(ix, { board, psu: 'sample-psu', gpu: '5070fe' })
}
test('机箱预设可选已装的同规格 SFX；已保存的配置和明确选件不换型号', () => {
  const ix = inventory([
    ...base,
    psu(shared),
    psu({ ...shared, size: [130, 63.5, 125] }, 'long'),
    psu({ ...shared, watts: 600 }, 'weak'),
  ])
  const draft = exampleFor(ix, names.t1)
  assert.ok(draft != null)
  assert.equal(draft.psu, 'sample-psu')
  const saved = { ...draft, psu: 'sf750' }
  assert.deepEqual(resolveConfig(ix, saved), saved)
  assert.equal(required(exampleFor(inventory(base), names.t1)).psu, 'sf750')
})
test('显卡端 16 针线、模组端 8 针共用口以及 EPS 分别计数', () => {
  const result = simulated(shared)
  assert.ok(result.v.board != null)
  const eps = result.v.board.eps
  assert.ok(eps)
  assert.deepEqual(result.fit.gpuCable, { demand: 1, ports: 2, shared: true, need8: 2 + eps, supplied: 1 })
  assert.equal(
    simulated({ ...shared, shared8: 1 + eps }).issues.find((i) => i.label === '共用模组口不足')?.level,
    'check',
  )
  const direct = simulated({
    ...shared,
    gpu16Ports: 1,
    gpu16Sockets: 2,
    gpu16Minimum: true,
    shared8: 4,
    eps: undefined,
  })
  assert.ok(direct.fit.gpuCable != null)
  assert.equal(direct.fit.gpuCable.need8, 0)
  assert.ok(direct.issues.some((i) => i.label === 'CPU 供电线材待核' && i.level === 'check'))
  assert.ok(direct.issues.some((i) => /至少 1 条/.test(i.text) && /2 个独立/.test(i.text)))
  assert.ok(
    simulated({ ...shared, gpu16: 0 }).issues.some((i) => i.level === 'check' && /16 针/.test(i.label)),
  )
})
test('旧版显卡包只识别明示的接口数量，不通过功耗猜测', () => {
  const card = (field: string): HardwareProduct => ({
    ...product(2, 'sample'),
    rig: { name: 'sample', info: { size: [310, 116, 45], tgp: 550 } },
    specs: [['连接', [['供电接口', field]]]],
  })
  for (const [raw, expected] of [
    ['1 × 16 针', 1],
    ['1 × 16-pin', 1],
    ['PCIe 5.0', undefined],
    ['1 × 16-pin 或 8-pin', undefined],
  ] as const)
    assert.equal(
      required(inventory([card(raw)]).groups.gpu.find((r) => r.id === 'sample')).info.gpu16,
      expected,
    )
})
