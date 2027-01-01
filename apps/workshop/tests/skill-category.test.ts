import test from 'node:test'
import assert from 'node:assert/strict'
import { recipes, recipeFor } from '../rules/contract.ts'
import { categories } from '../../../packages/contract/src/client.ts'

test('图鉴里的硬件品类在工坊都有可用的工单和搜索标签', () => {
  for (const id of categories) {
    const recipe = recipeFor(id)
    assert.equal('unknown' in recipe ? recipe.unknown : undefined, undefined, id)
    assert.ok(recipe.facts.length && recipe.parts.length && recipe.label && recipe.inspect, id)
  }
})
test('工单目录可以在旧的一级类别表和新工单同时存在时正常搜索', () => {
  const old = { board: recipes.board }
  const list = ['board', 'bay', 'aic', 'chassis', 'new-device', null, 'constructor', '__proto__']
  const labels = list.map((id) => recipeFor(id, old).label)
  assert.deepEqual(labels.slice(1, 4), ['光驱扩展', '扩展卡', '机箱'])
  for (const id of list.slice(4)) {
    const r = recipeFor(id, old)
    assert.ok('unknown' in r)
    assert.equal(r.unknown, true)
    assert.ok(r.label && r.inspect)
    assert.deepEqual(r.parts, [])
    assert.deepEqual(r.facts, [])
  }
  const invalid = { ...recipes.aic }
  for (const key of Object.keys(invalid)) Reflect.deleteProperty(invalid, key)
  assert.equal(recipeFor('aic', { aic: invalid }).label, '扩展卡')
  assert.deepEqual(Object.keys(old), ['board'])
})
