import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { conductor, studioPreset, lightDevice, driverPreset } from '@partscope/renderer/assembly/sync'
import { preset } from '@partscope/renderer/studio/rgb-preset'
import { atlas } from '@partscope/renderer/studio/rgb-atlas'
test('同步时钟不因异步加载、重复插条、暂停或后台休眠而重新开始或快进', () => {
  const s = studioPreset({ mode: 'flow', speed: 100 })
  const clock = conductor(s)
  const values: number[][] = [[], []]
  const device = (i: number) => ({
    step: (s: ReturnType<typeof studioPreset>, _time: number, phase: number) => {
      required(values[i]).push(phase)
      return { play: !s.paused, on: s.power }
    },
  })
  const one = device(0),
    two = device(1)
  clock.install([one, one, undefined])
  clock.frame(1000)
  clock.frame(2000)
  clock.install([one, two])
  clock.frame(2400)
  assert.ok(values[0] != null)
  assert.equal(values[0].length, 3)
  assert.ok(values[1] != null)
  assert.equal(values[0][2], values[1][0])
  assert.ok(required(values[1][0]) > 0)
  clock.suspend()
  clock.frame(92900)
  clock.configure({ ...s, paused: true })
  clock.frame(93700)
  clock.configure(s)
  clock.frame(129000)
  assert.equal(new Set(values[1]).size, 1)
  clock.configure({ ...s, reverse: true })
  clock.frame(129010)
  assert.ok(required(values[1].at(-1)) < required(values[1][0]))
})
test('独立灯效与全局同步隔离，未提供灯位的器件不会自动发光', () => {
  atlas.unit = { groups: [{ id: 'front', count: 8 }], inks: ['#010101', '#222222'] }
  try {
    const original = preset('unit', { groups: { front: { paint: { 3: '#ff1122' } } } })
    const prior = structuredClone(original)
    const master = studioPreset({ mode: 'flow', brightness: 72 })
    const joined = driverPreset(master, 'psu', 'unit', original)
    assert.ok(joined != null)
    assert.equal(required(joined.groups.front).mode, 'flow')
    assert.deepEqual(required(joined.groups.front).paint, {})
    assert.deepEqual(original, prior)
    const local = driverPreset({ ...master, devices: { psu: 'local' } }, 'psu', 'unit', original)
    assert.ok(prior != null)
    assert.ok(local != null)
    assert.deepEqual(required(local.groups.front).paint, required(prior.groups.front).paint)
    assert.equal(
      required(driverPreset({ ...master, devices: { psu: 'off' } }, 'psu', 'unit', original)).power,
      false,
    )
    assert.equal(
      lightDevice('psu', 'missing-profile', () => {}),
      undefined,
    )
    assert.equal(lightDevice('psu', 'unit', null), undefined)
  } finally {
    delete atlas.unit
  }
})
