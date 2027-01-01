// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { defaultPhotography, photography, stops } from '@partscope/renderer/studio/photography'
import { studioPreset } from '@partscope/renderer/assembly/sync'
import { outputSize, renderSize } from '@partscope/renderer/studio/resolution'
import { studioBank } from '@partscope/renderer/studio/light-bank'
import { contactShadow } from '@partscope/renderer/studio/contact-shadow'
import { stockFinish, surfaceLibrary, isStandard, isPhysical } from '@partscope/renderer/studio/surface'

test('camera preferences upgrade in place and a closed iris stays sharp', () => {
  const old = studioPreset({ power: false, yaw: 65, ev: -0.5, quality: 'compact' })
  assert.deepEqual(old.photography, defaultPhotography)
  assert.equal(old.power, false)
  assert.equal(old.quality, 'compact')
  assert.equal(old.ev, -0.5)
  assert.equal(old.yaw, 65)
  const saved = studioPreset({ ...old, photography: { enabled: false, focusShift: 105, haze: -1, fStop: 0 } })
  assert.deepEqual(saved.photography, {
    ...defaultPhotography,
    enabled: false,
    focusShift: 100,
    haze: 0,
    fStop: 0,
  })
  assert.deepEqual(photography({ focusShift: NaN, haze: Infinity }), defaultPhotography)
  for (const fStop of stops) assert.equal(photography({ fStop }).fStop, fStop)
})

test('studio bank restores the original driver positions, colours and powers exactly', () => {
  const key = new T.DirectionalLight(0x445566, 3.7),
    rect = new T.RectAreaLight(0x776655, 5, 2, 3)
  const pos = new T.Vector3(-7, 4, 9),
    fill = new T.Vector3(1, 2, 3)
  const rig = studioBank(
    [
      [key, pos],
      [rect, fill],
    ],
    0.32,
  )
  rig.place(true)
  assert.notEqual(rect.width, 2)
  assert.notEqual(key.intensity, 3.7)
  assert.notEqual(rig.roll(1), 0)
  rig.place(false)
  assert.deepEqual(pos.toArray(), [-7, 4, 9])
  assert.deepEqual(fill.toArray(), [1, 2, 3])
  assert.deepEqual(
    [key.intensity, key.color.getHex(), rect.intensity, rect.color.getHex(), rect.width, rect.height],
    [3.7, 0x445566, 5, 0x776655, 2, 3],
  )
})

test('native grain is cached, preserves PBR inputs and never replaces a normal, map or window', () => {
  const library = surfaceLibrary(1000)
  const source = new T.MeshPhysicalMaterial({
    color: 0x887755,
    metalness: 0.94,
    roughness: 0.37,
    clearcoat: 0.1,
  })
  source.name = 'housing · brushed'
  const artwork = new T.Texture()
  source.map = artwork
  const coated = stockFinish(library, source)
  assert.ok(isStandard(coated) && isPhysical(coated))
  assert.notEqual(coated, source)
  assert.equal(stockFinish(library, source), coated)
  assert.equal(coated.userData.finish, 'brushed')
  assert.equal(coated.map, source.map)
  assert.equal(coated.roughness, source.roughness)
  assert.equal(coated.metalness, source.metalness)
  assert.equal(coated.clearcoat, source.clearcoat)
  assert.ok(coated.color.equals(source.color))
  assert.equal(source.userData.finish, undefined)
  for (const map of [
    'normalMap',
    'roughnessMap',
    'metalnessMap',
    'bumpMap',
    'emissiveMap',
    'clearcoatNormalMap',
  ] as const) {
    source[map] = artwork
    assert.equal(stockFinish(library, source), source)
    source[map] = null
  }
  source.transmission = 1
  assert.equal(stockFinish(library, source), source)
  source.transmission = 0
  source.name = 'label'
  assert.equal(stockFinish(library, source), source)
  source.name = 'rotor-vane'
  source.metalness = 0.02
  const fan = stockFinish(library, source)
  assert.equal(fan.userData.finish, 'rotorPA')
  fan.dispose()
  coated.dispose()
  artwork.dispose()
  source.dispose()
  library.dispose()
})

test('ground is below the installed enclosure in metres and vanishes in inspection or from beneath', () => {
  const scene = new T.Scene()
  const floor = contactShadow(scene)
  assert.equal(scene.children.length, 0)
  const box = new T.Box3(new T.Vector3(-150, -200, -200), new T.Vector3(250, 300, 400))
  floor.place(box, 0.001)
  const plane = scene.children[0]!
  assert.deepEqual(plane.position.toArray(), [0.05, -0.2001, 0.1])
  assert.deepEqual(box.min.toArray(), [-150, -200, -200])
  const top = new T.Vector3(1, 0.5, 1)
  floor.show(top, true)
  assert.equal(plane.visible, true)
  floor.show(new T.Vector3(0, -1, 1), true)
  assert.equal(plane.visible, false)
  floor.show(top, false)
  assert.equal(plane.visible, false)
  floor.place(null)
  floor.show(top, true)
  assert.equal(plane.visible, false)
  floor.dispose()
  assert.equal(scene.children.length, 0)
})

test('output presets preserve the viewport, cap allocations and distinguish native from auto', () => {
  const shape = ({ width, height }: { width: number; height: number }) => [width, height]
  assert.deepEqual(shape(outputSize(1024, 576, 1, 'studio', '1080')), [1920, 1080])
  assert.deepEqual(shape(outputSize(576, 1024, 2, 'studio', '1080')), [1080, 1920])
  assert.deepEqual(shape(outputSize(1280, 720, 1, 'assembly', '2160')), [3840, 2160])
  assert.deepEqual(shape(outputSize(3440, 1440, 1, 'assembly', '1440')), [2560, 1071])
  assert.deepEqual(shape(outputSize(500, 500, 1, 'compact', '720')), [720, 720])
  assert.deepEqual(shape(outputSize(1048, 933, 1, 'studio', 'auto')), [1729, 1539])
  assert.deepEqual(shape(outputSize(1048, 933, 1, 'studio', 'native')), [1048, 933])
  assert.deepEqual(shape(outputSize(800, 600, 1.25, 'atlas', 'native')), [1000, 750])
  for (const kind of ['compact', 'assembly', 'studio', 'atlas'] as const) {
    const auto = outputSize(3840, 2160, 3, kind, 'auto')
    assert.ok(
      auto.width * auto.height <= (kind === 'compact' ? 1900000 : kind === 'atlas' ? 7200000 : 6300000),
    )
    assert.deepEqual(shape(outputSize(1280, 720, 1, kind, '2160', 2048)), [2048, 1152])
    assert.deepEqual(shape(outputSize(7680, 4320, 2, kind, 'native')), [3840, 2160])
  }
})
test('FSR changes the input grid without changing the selected output or camera settings', () => {
  const stored = studioPreset({
    photography: { resolution: '1440', fsr: 'quality', sharpness: 128, focusShift: 12 },
  })
  assert.equal(stored.photography.sharpness, 100)
  assert.equal(stored.photography.focusShift, 12)
  assert.equal(stored.photography.resolution, '1440')
  assert.equal(stored.photography.fsr, 'quality')
  assert.deepEqual(renderSize(1920, 1080, 'off'), { width: 1920, height: 1080 })
  assert.deepEqual(renderSize(1920, 1080, 'ultra'), { width: 1477, height: 831 })
  assert.deepEqual(renderSize(1920, 1080, 'quality'), { width: 1280, height: 720 })
  assert.deepEqual(renderSize(1920, 1080, 'balanced'), { width: 1129, height: 635 })
  assert.deepEqual(renderSize(1920, 1080, 'performance'), { width: 960, height: 540 })
  assert.deepEqual(photography({ sharpness: NaN }), defaultPhotography)
})
