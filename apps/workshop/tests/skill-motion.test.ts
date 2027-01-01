import { required } from './assertions.ts'
import type { StudyComponent } from '@partscope/renderer/studio/types'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { displacements } from '../lib/motion-space.ts'
import { partPlan, bareParts } from '../../web/src/features/live/LivePartView.ts'
import { inspect } from '../tools/ps/inspect.ts'
import { checkTravel } from '../tools/ps/clearance.ts'
test('world and drawing axes stay distinct, child releases compose once', () => {
  const components: StudyComponent[] = [
    { id: 'fork', explode: [-2, 4, 9] },
    { id: 'insert', parent: 'fork', explode: [3, -1, 7] },
  ]
  assert.deepEqual(displacements({ components }).get('insert'), [1, -3, 16])
  assert.deepEqual(displacements({ components, skill: { explodeSpace: 'world' } }).get('insert'), [1, 3, 16])
})
const file = fileURLToPath(new URL('../products/03-arcana/product.json', import.meta.url))
test(
  'optical carrier clears PCB throughout explosion, pull and bare use the same definition',
  { skip: !existsSync(file) },
  async () => {
    const { p, meta } = await inspect(file)
    const spec = [{ axis: 'Y', low: 'pcb', high: 'guide', min: 0, open: 24 }]
    const [gap] = checkTravel(p, meta, spec)
    assert.ok(gap?.ok && 'samples' in gap, JSON.stringify(gap))
    assert.ok(gap.samples.every((q, i, l) => q > 0 && (!i || q > required(l[i - 1]))))
    assert.equal(required(checkTravel({ ...p, explodeSpace: 'drawing' }, meta, spec)[0]).ok, false)
    const guide = p.components.find((q) => q.id === 'guide'),
      model = { ...p, skill: { explodeSpace: 'world', hide: required(p.views).hide } }
    assert.ok(guide)
    const plan = partPlan(model, guide, 'pull')
    assert.equal(required(plan.offset?.guide)[1], -24)
    assert.ok(required(plan.center)[1] < guide.center[1])
    assert.ok(bareParts(model).has('guide'))
    assert.ok(!bareParts(model).has('pcb'))
  },
)
