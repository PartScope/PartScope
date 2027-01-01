import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fanFaceName, stockFanAt, toggleStockFan } from '../src/features/builder/fan-face.ts'

test('FLP02 前、后扇同向安装时仍按机箱分组区分两个安装面', () => {
  const front = { id: 'in-a', owner: 'intake-frame', group: 'front', into: [1, 0, 0] }
  const rear = { id: 'out', owner: 'tail', group: 'rear', into: [1, 0, 0] }
  assert.equal(fanFaceName(front), '前部')
  assert.equal(fanFaceName({ ...front, id: 'in-b' }), '前部')
  assert.equal(fanFaceName(rear), '后部')
  assert.equal(fanFaceName({ ...front, into: [-1, 0, 0] }), '前部')
})

test('装机台保留顶、底、侧板名称和散热器下置位', () => {
  for (const [group, label] of [
    ['top', '顶部'],
    ['roof', '顶部'],
    ['bottom', '底部'],
    ['side', '侧面'],
  ] as const) {
    assert.equal(fanFaceName({ id: 'test', group, into: [0, 0, 1] }), label)
  }
  assert.equal(fanFaceName({ id: 'cooler', group: 'bottom' }), '下置')
})

test('旧安装座和自定义分组沿用方向判断，斜向安装保留原标签', () => {
  for (const [into, label] of [
    [[1, 0, 0], '后部'],
    [[-1, 0, 0], '前部'],
    [[0, 1, 0], '底部'],
    [[0, -1, 0], '顶部'],
    [[0, 0, 1], '背侧'],
    [[0, 0, -1], '侧面'],
  ] as const) {
    assert.equal(fanFaceName({ id: 'test', into }), label)
    assert.equal(fanFaceName({ id: 'test', group: 'bracket-a', into }), label)
  }
  assert.equal(fanFaceName({ id: 'test', label: '斜置', into: [0.8, 0.6, 0] }), '斜置')
  assert.equal(fanFaceName({ id: 'test', label: '专用风道' }), '专用风道')
})

test('同一面两把原装扇各自显示、拆卸、复装，保留其他位置状态', () => {
  const front = { owner: 'intake-frame', group: 'front', size: 120 }
  const upper = { ...front, id: 'in-a', installed: ['in-a-frame', 'in-a-rotor'] }
  const lower = { ...front, id: 'in-b', installed: ['in-b-frame', 'in-b-rotor'] }
  const initial = Object.freeze(['out'])
  assert.deepEqual(stockFanAt(upper), { id: 'in-a', removed: false })
  assert.deepEqual(stockFanAt(lower), { id: 'in-b', removed: false })
  const lowerOff = toggleStockFan(lower, initial)
  assert.deepEqual(lowerOff, ['out', 'in-b'])
  assert.equal(required(stockFanAt(lower, lowerOff)).removed, true)
  assert.equal(required(stockFanAt(upper, lowerOff)).removed, false)
  const bothOff = toggleStockFan(upper, lowerOff)
  assert.deepEqual(bothOff, ['out', 'in-b', 'in-a'])
  assert.deepEqual(toggleStockFan(lower, bothOff), ['out', 'in-a'])
  assert.deepEqual(toggleStockFan(lower, lowerOff), initial)
})

test('空挂位和同组备选尺寸不借用邻座原装扇', () => {
  const rear = { group: 'rear', id: 'out', size: 120, installed: ['out-frame'] }
  const spare = { group: 'rear', id: 'out140', size: 140, hide: rear.installed }
  assert.equal(stockFanAt(spare), undefined)
  assert.equal(stockFanAt({ ...spare, installed: [] }), undefined)
  assert.deepEqual(toggleStockFan(spare, ['out']), ['out'])
  assert.deepEqual(toggleStockFan(rear), ['out'])
})
