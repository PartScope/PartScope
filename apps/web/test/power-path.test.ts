import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { powerStep, powerPose } from '@partscope/renderer/power-path'
const graph = {
  nodes: ['input', 'aux', 'pfc', 'regulate', 'low', 'dc', 'out'].map((id) => ({ id, parts: [id] })),
  links: [
    { from: 'input', to: 'aux' },
    { from: 'input', to: 'pfc' },
    { from: 'pfc', to: 'dc' },
    { from: 'dc', to: 'low' },
    { from: 'low', to: 'out' },
    { from: 'dc', to: 'out' },
    { from: 'aux', to: 'out' },
    { from: 'aux', to: 'regulate' },
    { from: 'regulate', to: 'dc', kind: 'control' },
  ],
}
test('电源端子保持不同上游支路，反馈未串入 +12V 供电级', () => {
  const step = powerStep(graph, 'out', true)
  assert.ok(step != null)
  assert.equal(step.routes.length, 3)
  assert.equal(step.parts.includes('regulate'), false)
  assert.equal(step.parts.filter((k) => k === 'input').length, 1)
  assert.ok(
    step.routes.every((list) =>
      list.every((k, i) => i === 0 || graph.links.some((l) => l.from === list[i - 1] && l.to === k)),
    ),
  )
  assert.deepEqual(required(powerStep(graph, 'dc')).parts, ['dc'])
  assert.equal(powerStep(graph, 'absent'), null)
  const pose = powerPose(step, { views: { inside: { hidden: ['shell', 'out'] } } }, [1, 2, 3, 4], false)
  assert.deepEqual([...pose.hidden], ['shell'])
  assert.deepEqual([...pose.lit], step.parts)
})
test('循环的测控节点不引起递归溢出', () => {
  const cyclic = {
    nodes: graph.nodes,
    links: [
      { from: 'pfc', to: 'aux' },
      { from: 'aux', to: 'pfc' },
    ],
  }
  assert.deepEqual(required(powerStep(cyclic, 'pfc', true)).parts.sort(), ['aux', 'pfc'])
})
