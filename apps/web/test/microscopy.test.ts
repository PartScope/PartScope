import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { microscope, chipIndex, chipName } from '@partscope/renderer/microscopy'
import { opticsSources } from '../src/features/atlas/assembly-catalog.ts'
test('显卡模型带有空装配记录时仍可从显微资料打开核心', () => {
  const optics = { dies: [{ id: 'coreShot', area: 'core', part: 3 }] }
  const p = { assembly: { areas: [], dies: [] }, optics }
  assert.equal(microscope(p), optics)
  assert.equal(chipIndex(p, 'coreShot'), 3)
  assert.equal(chipIndex(p, 'noSuch'), -1)
})
test('同名介质按模型分件名区别两面和位号', () => {
  const dies = ['a', 'b'].map((area) => ({ area, name: 'XPoint', id: 'chip-' + area }))
  const p = { parts: [['正面 1'], ['反面 1']], assembly: { areas: [{ id: 'a' }, { id: 'b' }], dies } }
  assert.equal(chipName(p, required(dies[1])), '反面 1')
  assert.equal(chipIndex(p, 'chip-b'), 1)
})
test('独立发布页不访问本机库，工坊用同源路径绑定对应版本', () => {
  const p = { id: 'card' },
    rec = {
      microscopy: [],
      sources: [
        { localRef: { sheet: 'ink-a0000000000000', index: 2 } },
        { image: './map.webp' },
        { localRef: { sheet: '../invalid', index: 3 } },
      ],
    }
  const s = opticsSources(p, rec, true).sources
  assert.equal(required(s[0]).image, '/api/crew/card/ink?sheet=ink-a0000000000000&image=2')
  assert.equal(required(s[1]).image, './map.webp')
  assert.equal(required(s[2]).image, undefined)
  assert.equal(required(opticsSources(p, rec, false).sources[0]).image, undefined)
})
