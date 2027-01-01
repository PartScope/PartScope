import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh, Group, BoxGeometry, MeshStandardMaterial, Texture, NearestFilter, SRGBColorSpace } from 'three'
import {
  displaySpec,
  screenProgram,
  frameDelay,
  pixelTime,
  paintPixels,
} from '@partscope/renderer/studio/pixel-program'
import { pixelDisplay } from '@partscope/renderer/studio/pixel-display'

const spec = {
  version: 1,
  columns: 90,
  rows: 10,
  panels: [
    { id: 'side', label: '左侧', columns: 60, text: 'MATRIX 900' },
    { id: 'front', label: '正面', columns: 30, text: 'EVOLV' },
  ],
  materials: ['emitters', 'halo'],
}
function raster(
  patch: Parameters<typeof screenProgram>[1],
  step = 0,
  date = new Date(2025, 10, 14, 19, 37, 15),
) {
  const out = new Uint8Array(4 * 900)
  paintPixels(out, spec, screenProgram(spec, patch), step, date)
  return Array.from({ length: 900 }, (_, i) => Array.from(out.slice(4 * i, 4 * i + 3)))
}
const lit = (rgb: number[]) => rgb.some(Boolean)
test('Pixel programs validate panel geometry, reject invalid inputs and keep captions on the correct face', () => {
  for (const change of [
    { version: 2 },
    { columns: 91 },
    { rows: -1 },
    { rows: 257 },
    { rows: NaN },
    { panels: [] },
    { panels: [null] },
    { materials: [''] },
    { materials: {} },
  ])
    assert.equal(displaySpec({ ...spec, ...change }), undefined)
  assert.equal(displaySpec(spec), spec)
  const clean = screenProgram(spec, {
    ink: 'red',
    brightness: 150,
    mode: 'run',
    labels: ['A\0\tB'],
    drawing: '888',
  })
  assert.equal(clean.ink, '#f5fbff')
  assert.equal(clean.brightness, 100)
  assert.equal(clean.mode, 'caption')
  assert.deepEqual(clean.labels, ['A  B', 'EVOLV'])
  assert.equal(clean.drawing, '0'.repeat(900))
  const side = raster({ labels: ['MATRIX 900 ABC', ''] })
  const front = raster({ labels: ['', 'O'] })
  assert.ok(side.some(lit) && front.some(lit))
  for (let i = 0; i < 900; i++) assert.ok(!lit(required(i % 90 < 60 ? front[i] : side[i])))
  assert.equal(raster({ enabled: false }).some(lit), false)
  assert.equal(raster({ brightness: 0 }).some(lit), false)
  for (let i = 0; i < 64; i++) {
    const scrolled = raster({ scroll: true }, i)
    assert.ok(scrolled.some((rgb, n) => n % 90 < 60 && lit(rgb)))
    assert.ok(scrolled.some((rgb, n) => n % 90 >= 60 && lit(rgb)))
  }
})
test('Pixel clock, custom art, motion and pause are consistent across previews', () => {
  const drawing = '1' + '0'.repeat(58) + '23' + '0'.repeat(838) + '4'
  const painted = raster({ mode: 'draw', drawing })
  assert.deepEqual(
    [0, 59, 60, 899].map((i) => painted[i]),
    [
      [245, 251, 255],
      [98, 255, 219],
      [107, 202, 255],
      [133, 135, 255],
    ],
  )
  assert.equal(painted.filter(lit).length, 4)
  assert.deepEqual(raster({ mode: 'clock' }), raster({ labels: ['19:37:15', '11.14'] }))
  assert.notDeepEqual(raster({ mode: 'wave' }, 1), raster({ mode: 'wave' }, 8))
  for (const settings of [
    {},
    { mode: 'draw' },
    { mode: 'wave', paused: true },
    { mode: 'clock', enabled: false },
    { mode: 'clock', brightness: 0 },
  ]) {
    assert.equal(frameDelay(screenProgram(spec, settings)), 0)
  }
  for (const [patch, delay] of [
    [{ mode: 'wave' }, 66],
    [{ mode: 'clock' }, 1000],
    [{ scroll: true }, 120],
  ] as const) {
    assert.equal(frameDelay(screenProgram(spec, patch)), delay)
    const p = screenProgram(spec, { ...patch, paused: true, pausedAt: 70000 })
    assert.deepEqual(pixelTime(p, 1000000), pixelTime(p, 2000000))
  }
})
test('Two materials share one nearest sRGB texture, restore the archive, and leave no idle callbacks', async () => {
  const root = new Group(),
    box = new BoxGeometry(),
    texture = new Texture()
  const fixture = ['emitters', 'halo', 'unrelated'].map(
    (name) =>
      new MeshStandardMaterial({ name, emissive: 0x123456, emissiveIntensity: 2, emissiveMap: texture }),
  )
  for (const m of fixture) root.add(new Mesh(box, m), new Mesh(box, m))
  let calls = 0,
    disposed = 0
  const display = pixelDisplay(() => calls++)
  display.install(root, spec)
  assert.equal(display.count, 2)
  const [emitters, halo, other] = fixture
  assert.ok(emitters != null)
  const map = emitters.emissiveMap
  assert.notEqual(map, texture)
  assert.ok(halo != null)
  assert.equal(map, halo.emissiveMap)
  assert.ok(other != null)
  assert.equal(other.emissiveMap, texture)
  assert.ok(map != null)
  assert.equal(map.colorSpace, SRGBColorSpace)
  assert.equal(map.flipY, false)
  assert.equal(map.minFilter, NearestFilter)
  const image = map.image
  assert.ok(image && typeof image === 'object' && 'width' in image && 'height' in image)
  assert.deepEqual([image.width, image.height], [90, 10])
  map.addEventListener('dispose', () => disposed++)
  display.set({ spec })
  assert.equal(display.frame(), true)
  const version = map.version
  for (let i = 0; i < 100; i++) display.frame()
  assert.equal(map.version, version)
  assert.equal(halo.emissiveIntensity, 2)
  assert.equal(display.frame(false), false)
  assert.equal(emitters.emissiveIntensity, 0)
  display.set({ spec, program: { brightness: 41, mode: 'wave' } })
  display.frame()
  assert.equal(emitters.emissiveIntensity, 1)
  display.clear()
  await new Promise((resolve) => setTimeout(resolve, 84))
  assert.equal(calls, 0)
  assert.equal(disposed, 1)
  assert.equal(display.count, 0)
  for (const m of fixture) {
    assert.equal(m.emissiveMap, texture)
    assert.equal(m.emissiveIntensity, 2)
    assert.equal(m.emissive.getHex(), 0x123456)
  }
})
