import type { AssemblyAsset, ModelComponent } from '@partscope/fit/types'
import { product, asset as emptyAsset } from './fixtures/hardware.ts'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { inventory, resolveConfig } from '@partscope/fit/inventory'
import { evaluate, decode, encode } from '@partscope/fit/selection'
import { plan } from '@partscope/fit/placement'
import { topOffset } from '@partscope/fit/case-fit'
import { packagePlanes, seatOffset, socketCovers } from '@partscope/fit/cpu-seat'

const cpu = (id: string, name: string, socket: string, brand = 'Intel') => ({
  ...product(1, id),
  name,
  id,
  brand,
  rig: { name, info: { socket, power: 350, contactZ: -2, ihsZ: 2.4 } },
})
const chip = cpu('model-86', 'Xeon 698X', 'LGA4710-2')
const server = cpu('model-256', 'EPYC 9996', 'SP7', 'AMD')
const board = (socket: string) => ({
  ...product(0, 'board'),
  rig: { name: 'Test', info: { socket, w: 240, h: 300 } },
})

test('Installing an exact CPU resolves dimension-only presets and links without duplicates', () => {
  const config = Object.freeze({ board: 'board', cpu: '698x', count: 2 })
  const index = inventory([chip, board('LGA4710-2')])
  const result = evaluate(index, config)
  assert.ok(result.rows.cpu != null)
  assert.equal(result.rows.cpu.product, chip)
  assert.equal(result.unplaced.size, 0)
  assert.equal(index.groups.cpu.filter((r) => r.name === chip.rig.name).length, 1)
  const modern = resolveConfig(index, required(decode(encode(config).split('/').pop())))
  assert.deepEqual(modern, { ...config, cpu: chip.id })
  assert.equal(resolveConfig(index, modern), modern)
  assert.equal(config.cpu, '698x')
  const empty = inventory([])
  assert.equal(resolveConfig(empty, config), config)
  assert.equal(evaluate(empty, modern).rows.cpu, undefined)
  assert.equal(required(empty.lookup.get('698x')).product, undefined)
  for (const pair of [
    [{ ...chip, draft: true }],
    [cpu('other', 'Xeon 698X', 'LGA4677')],
    [{ ...chip, brand: 'Other' }],
    [chip, { ...chip, id: 'another' }],
  ]) {
    assert.equal(required(inventory(pair).lookup.get('698x')).product, undefined)
  }
})

test('Server socket isolation applies with incompatible, missing and matching boards', () => {
  const i = inventory([board('SP3'), server])
  const bad = evaluate(i, { board: 'board', cpu: server.id })
  assert.ok(bad.issues.some((x) => x.level === 'bad' && x.text.includes('SP7') && x.text.includes('SP3')))
  assert.ok(bad.unplaced.has('cpu') && bad.unplaced.has('cooler'))
  const missing = evaluate(i, { cpu: server.id })
  assert.ok(missing.issues.some((x) => x.level === 'check' && x.label.includes('SP7')))
  assert.ok(missing.unplaced.has('cpu'))
  const ok = evaluate(inventory([board('SP7'), server]), { board: 'board', cpu: server.id })
  assert.ok(!ok.unplaced.has('cpu'))
  assert.ok(ok.issues.some((x) => x.level === 'check' && x.label.includes('CPU')))
})

test('Paired assembly references the contact crest, top of IHS and every removable owner', () => {
  const s: ModelComponent = { id: 'AM5', size: [51, 52.5, 4.77], center: [120, 133, 3] }
  const am5 = board('AM5'),
    component = cpu('part', 'Test CPU', 'AM5', 'AMD')
  const index = inventory([am5, component]),
    config = { board: am5.id, cpu: component.id }
  const asset: AssemblyAsset = {
    profile: { targets: { cpu: s.id } },
    data: {
      components: [{ id: 'pcb', size: [240, 300, 2], center: [120, 150, -1] }, s],
      dimensions: { width: 240, height: 300 },
      skill: {
        boardPoses: {
          sockets: {
            AM5: {
              detail: { hidden: ['cover', 'decal', 'other'] },
              covered: { hidden: ['other'] },
            },
          },
        },
      },
    },
  }
  const view = plan(evaluate(index, config), { board: asset, cpu: emptyAsset() }, config)
  assert.ok(view.center != null)
  assert.ok(view.plan.cpu != null)
  const bottom = required(view.plan.cpu[0]?.center).z - view.center.z
  assert.ok(Math.abs(bottom - (3 + 4.77 / 2 - 1.35)) < 1e-8)
  assert.equal(required(view.plan.cpu[0]).face, 'bottom')
  assert.ok(view.hidden.has('cover') && view.hidden.has('decal') && !view.hidden.has('other'))
  assert.ok(!plan(evaluate(index, config), { board: asset }, config).hidden.has('decal'))
  assert.ok(Math.abs(topOffset(component.rig.info, am5.rig.info, s) - (4.4 - 1.35)) < 1e-6)
  assert.equal(seatOffset({ socket: 'AM5', w: 240, h: 300 }, { ...s, size: [48, 49, 5] }), 0)
  assert.equal(seatOffset({ socket: 'AM5', w: 240, h: 300, rules: { frame: { contactOffset: -0.2 } } }), -0.2)
  assert.equal(packagePlanes({ contactZ: 3, ihsZ: 0 }), undefined)
  assert.equal(packagePlanes({ ihsZ: 1 }), undefined)
  assert.ok(socketCovers().includes('cpu-warning'))
})
