import { product, chassis } from './fixtures/hardware.ts'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { demoForProduct, installedDemos } from '@partscope/fit/demos'

const parts = ['board', 'cpu', 'gpu', 'memory', 'drive', 'fan', 'psu', 'chassis', 'cooler']
const config = Object.fromEntries(parts.map((name) => [name, 'part-' + name]))
const inventory = () =>
  parts.map((name, type) => ({
    ...product(type, required(config[name])),
    name,
    type,
    id: required(config[name]),
    rig: { name, info: {}, ...(name === 'cooler' ? { example: { ...config } } : {}) },
    ...(name === 'chassis' ? { chassis: chassis() } : {}),
  }))

test('主板、处理器和内存沿用同一套整机演示，装机菜单不重复', () => {
  const products = inventory()
  for (const id of Object.values(config))
    assert.equal(required(demoForProduct(products, id)).demo, config.cooler)
  assert.equal(installedDemos(products).length, 1)
  assert.equal(demoForProduct(products, undefined), undefined)
  assert.equal(demoForProduct(products, 'board'), undefined)
})
test('独立示例优先级高于参与的示例，缺少配件或未交付时不显示入口', () => {
  const products = inventory().reverse()
  required(products.find((d) => d.type === 2)).rig.example = { ...config }
  assert.equal(required(demoForProduct(products, config.gpu)).demo, config.gpu)
  const cpu = products.find((d) => d.type === 1)
  assert.ok(cpu != null)
  cpu.draft = true
  assert.equal(demoForProduct(products, config.gpu), undefined)
  assert.equal(
    demoForProduct(
      inventory().filter((p) => p.type !== 3),
      config.board,
    ),
    undefined,
  )
})
