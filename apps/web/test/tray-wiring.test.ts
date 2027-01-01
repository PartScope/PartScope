import { chassis, caseFit, evaluation, psu } from './fixtures/hardware.ts'
import type {
  Pair,
  ChassisInfo,
  MountedChassis,
  BoardInfo,
  BuildConfig,
  FanMount,
} from '@partscope/fit/types'
import { required } from './check.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encode, decode, sanitize } from '@partscope/fit/selection'
import { boardSlideMoves, slideKeepouts } from '../../../packages/fit/src/case-adjustments.ts'

import { fanLeadLines } from '../../../packages/fit/src/fan-leads.ts'
function hubLines(fans: Pair[], maxOutputWatts = 30) {
  const base = chassis()
  const mounts = {
    ...base.mounts,
    fans: fans.map(([pins, ratedAmps], i): FanMount => ({
      owner: 'frame' + i,
      size: 120,
      at: [20 * i, 30, 0],
      into: [0, 1, 0],
      id: 'f' + i,
      label: 'Fan ' + i,
      installed: ['frame' + i],
      lead: {
        source: 'https://example.org/fan',
        pins,
        ratedAmps,
        axis: [0, 1, 0],
        at: [20 * i, 30, 0],
        wireLength: 500,
      },
    })),
  }
  const fanHub: NonNullable<ChassisInfo['fanHub']> = {
    owner: 'bank',
    source: 'https://example.org/hub',
    control: { at: [0, 120, 0], axis: [0, 0, 1] },
    power: { at: [50, 120, 0], axis: [0, 0, 1] },
    id: 'built-in',
    label: 'Hub',
    requiresPwmTach: true,
    maxOutputWatts,
    ports: ([4, 3, 3, 4] as const).map((pins, i) => ({
      id: 'port-' + i,
      slots: [],
      pins,
      label: (pins === 3 ? 'DC' : 'PWM') + i,
      tach: i === 0,
      at: [i * 10, 120, 0],
      axis: [0, 0, 1],
      up: [0, 1, 0],
    })),
  }
  // The hub has no registered control exit. Its four-pin lead must remain visible as unavailable.
  Reflect.deleteProperty(fanHub, 'control')
  // Keep the load test on the hub. Automatic wiring can fall back to a board header.
  const targets = Object.fromEntries(mounts.fans.map((f) => [f.id, 'hub']))
  const wires = fanLeadLines(
    {
      ...evaluation(),
      v: { chassis: { ...base, mounts, fanHub } },
      fit: { ...evaluation().fit, case: caseFit() },
    },
    { plan: {}, hidden: new Set() },
    {},
    { routing: { targets } },
  )
  const uplink = wires.filter((w) => w.slot === 'hub/built-in')
  assert.equal(uplink.length, 1)
  assert.equal(required(uplink[0]).cores, 4)
  assert.match(required(uplink[0]?.unavailable), /缺少风扇出线口/)
  return wires.filter((w) => w.slot !== 'hub/built-in')
}

test('三针集线器按座型、测速信号与合计功率分配，三针母头在四针座按键偏移', () => {
  const both = hubLines([
    [3, 0.2],
    [4, 0.3],
  ])
  assert.deepEqual(
    both.map((w) => [w.header, w.cores]),
    [
      ['Hub DC1', 3],
      ['Hub PWM0', 4],
    ],
  )
  assert.deepEqual(
    both.map((w) => w.feedback),
    [false, true],
  )
  assert.match(required(both[0]?.note), /6 \/ 30 W/)
  const dc = hubLines([
    [3, 0.2],
    [3, 0.2],
    [3, 0.2],
    [3, 0.2],
  ])
  assert.deepEqual(
    dc.slice(0, 3).map((w) => w.header),
    ['Hub DC1', 'Hub DC2', 'Hub PWM3'],
  )
  assert.equal(required(dc[2]?.to)[0], 28.73)
  assert.match(required(dc[0]?.note), /测速/)
  assert.ok(required(dc[3]).unavailable)
  const limited = hubLines(
    [
      [3, 0.2],
      [4, 0.3],
    ],
    3,
  )
  assert.equal(required(limited[0]).header, 'Hub DC1')
  assert.match(required(limited[1]?.unavailable), /合计负载超过 0\.25 A/)
})
test('线窗、滑盖、板宽共同决定滑轨预设，手动位置随分享恢复', () => {
  const key = 'cover',
    board: BoardInfo = {
      socket: 'AM5',
      h: 305,
      w: 244,
      headers: [
        {
          id: 'ATX',
          source: 'https://example.org/board',
          out: [0, 0, 1],
          up: [0, 1, 0],
          type: 'atx',
          pins: 24,
          at: [238, 82, 13],
        },
      ],
    }
  const base = chassis()
  const h: MountedChassis & Required<Pick<ChassisInfo, 'keepouts'>> = {
    ...base,
    mounts: { ...base.mounts, board: { ...base.mounts.board, at: [-256, 188, -102] } },
    boardSlides: [
      {
        id: key,
        label: 'Shield',
        source: 'https://example.org/shield',
        owners: ['shield'],
        baseWidth: 244,
        travel: 66,
        axis: [1, 0, 0],
      },
    ],
    keepouts: [{ owner: 'shield', label: 'Shield', min: [-12.3, 39, -48.8], max: [71.7, 180, -47] }],
    routing: {
      version: 1,
      sources: [],
      patterns: [
        {
          id: 'atx',
          label: 'ATX',
          family: 'atx',
          via: ['gate'],
          steps: ['Connect ATX'],
          evidence: ['cover'],
        },
      ],
      zones: [
        {
          id: 'gate',
          owner: 'shield',
          label: 'Gate',
          role: 'window',
          axis: 2,
          at: [31, 37, -110],
          size: [72, 305, 26],
        },
      ],
    },
  }
  const power = psu(),
    boardLead = { radius: 4, overallLength: 510, source: 'https://example.org/atx' }
  const preset = (n: number): BuildConfig => ({ chassis: 'x', slideOffsets: [[key, n]] })
  const [a] = boardSlideMoves(h, board, power)
  assert.ok(a != null)
  assert.equal(a.offset, 19)
  assert.equal(a.manual, false)
  assert.equal(required(slideKeepouts(h.keepouts, [a])[0]).min[0], -12.3 + 19)
  assert.ok(h.keepouts[0] != null)
  assert.equal(h.keepouts[0].min[0], -12.3)
  assert.equal(required(boardSlideMoves(h, board)[0]).offset, 0)
  assert.equal(required(boardSlideMoves(h, board, { ...power, boardLead })[0]).offset, 17)
  assert.equal(required(boardSlideMoves(h, { ...board, w: 275 }, power, preset(5))[0]).offset, 31)
  assert.equal(required(boardSlideMoves(h, board, power, preset(95))[0]).offset, 66)
  assert.equal(required(boardSlideMoves(h, board, power, preset(0))[0]).offset, 0)
  assert.equal(required(boardSlideMoves(h, { ...board, headers: [] }, power)[0]).offset, 0)
  const read = decode(encode(preset(25.5)).split('/').at(-1))
  assert.equal(required(boardSlideMoves(h, board, power, required(read))[0]).offset, 25.5)
  assert.ok(!sanitize(preset(Infinity)).slideOffsets)
  assert.ok(!sanitize(preset(-1)).slideOffsets)
})
