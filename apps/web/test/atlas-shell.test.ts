import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPath, buildRoute, catalogShellOff } from '../src/features/atlas/case-profile.ts'
import { atlasShell } from '../src/features/atlas/shell.ts'
import { shellView } from '@partscope/renderer/boards/shell-view'

const fixture = () => {
  const owners = ['bracket', 'housing', 'pcb', 'impeller', 'socket', 'plate']
  const areas = owners.map((part, i) => ({ id: 'area-' + i, part }))
  const shellOff = {
    ids: ['housing', 'plate', 'impeller'],
    length: 175.93843,
    note: 'Fit a separate heatsink and support.',
  }
  return {
    parts: owners.map((id) => [id]),
    assembly: { areas },
    rig: { info: { shellOff, length: 238.02 } },
  }
}

test('bare and stock layouts keep the original part numbers and the replaceable bracket', () => {
  const product = fixture()
  const stock = atlasShell(product)
  const bare = atlasShell(product, true)
  assert.ok(stock != null)
  assert.equal(stock.bare, false)
  assert.equal(stock.currentLength, 238.02)
  assert.equal(stock.count, 6)
  assert.equal(stock.hidden.size, 0)
  assert.equal(stock.step(0, 1), 1)
  assert.ok(bare != null)
  assert.equal(bare.bare, true)
  assert.equal(bare.currentLength, 175.93843)
  assert.equal(bare.stockLength, stock.currentLength)
  assert.equal(bare.note, product.rig.info.shellOff.note)
  assert.equal(bare.count, 3)
  assert.equal(bare.blocked(0), false)
  assert.equal(bare.blocked(1), true)
  assert.equal(bare.blocked(3), true)
  assert.equal(bare.blocked(-1), false)
  assert.equal(bare.step(0, 1), 2)
  assert.equal(bare.step(0, -1), 4)
  assert.equal(bare.step(4, 1), 0)
  assert.equal(required(atlasShell(product, false)).count, 6)
})

test('viewer shell data overrides catalog defaults and resolves aliases against GLB owners', () => {
  const base = fixture()
  const detail = base.assembly.areas
  const p: Parameters<typeof atlasShell>[0] = {
    ...base,
    detail,
    data: { components: detail.map(({ part: id }) => ({ id })) },
    scene: { shellOff: { ids: ['housing'], length: 180.25, stockLength: 240, note: 'Viewer' } },
  }
  const bare = atlasShell(p, true)
  assert.ok(bare != null)
  assert.equal(bare.count, 5)
  assert.equal(bare.stockLength, 240)
  assert.equal(bare.length, 180.25)
  assert.equal(bare.note, 'Viewer')
  assert.equal(bare.blocked(1), true)
  assert.equal(bare.blocked(3), false)
  delete p.rig
  assert.equal(required(atlasShell(p, true)).count, 5)
})

test('legacy, incomplete and invalid packages do not expose a shell control', () => {
  const p = fixture()
  assert.equal(atlasShell({ ...p, rig: undefined }, true), null)
  assert.equal(atlasShell({ ...p, parts: [] }, true), null)
  for (const ids of [null, [], ['Housing'], p.assembly.areas.map(({ part }) => part)]) {
    assert.equal(atlasShell({ ...p, scene: { shellOff: { ids, length: 155 } } }, true), null)
  }
  assert.equal(atlasShell({ ...p, scene: { shellOff: { ids: ['plate'], length: NaN } } }, true), null)
})

test('shell masks compose with every shot without changing its hidden parts, explosion or camera', () => {
  const p = fixture()
  const bare = atlasShell(p, true)
  for (const view of ['angle', 'inside', 'back', 'explode', 'detail']) {
    const hidden = new Set(view === 'inside' ? ['bracket', 'housing'] : ['socket'])
    const shot = { view, hidden, amount: view === 'explode' ? 1 : 0, direction: [1, 0, 0] }
    const snapshot = structuredClone(shot)
    assert.ok(bare != null)
    const stripped = shellView(shot, bare.hidden)
    assert.deepEqual(stripped, { ...shot, hidden: new Set([...hidden, ...bare.hidden]) })
    assert.equal(stripped.hidden.has('bracket'), view === 'inside')
    assert.deepEqual(shot, snapshot)
    assert.equal(shellView(shot, required(atlasShell(p, false)).hidden), shot)
    assert.equal(shellView(shot), shot)
  }
  assert.ok(bare != null)
  assert.deepEqual(shellView({}, bare.hidden).hidden, bare.hidden)
})

test('a shell-off link reaches the add-to-builder route with or without a separate finish', () => {
  assert.equal(catalogShellOff('#sample/part/3/shell/off'), true)
  assert.equal(catalogShellOff('#sample/shell/off/finish/white'), true)
  assert.equal(catalogShellOff('#sample/inside'), false)
  assert.equal(catalogShellOff('#sample/shell/office'), false)
  for (const finish of ['', 'white']) {
    const hash = buildPath('add', 'sample', finish, null, true)
    assert.equal(hash, '#build/add/sample/' + finish + '/shell/off')
    const route = buildRoute(...hash.split('/').slice(1))
    assert.deepEqual(route, {
      area: 'build',
      id: 'add',
      tab: 'sample',
      ...(finish && { finish }),
      bare: true,
    })
  }
  assert.equal(buildPath('add', 'sample', '', null, false), '#build/add/sample')
})
