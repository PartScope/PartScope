import type { Triple, ModelComponent } from '@partscope/fit/types'
import { required } from './assertions.ts'
import test from 'node:test'
import { PerspectiveCamera, Vector3, Quaternion } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { orbitVertical, syncOrbitUp } from '../packages/renderer/src/studio/orbit-frame.ts'
import { sataFace } from '../packages/renderer/src/boards/board.ts'
import { chassisMarkers } from '../packages/renderer/src/boards/chassis-markers.ts'
import { assemblyProfile } from '../packages/renderer/src/boards/assembly-profile.ts'
import assert from 'node:assert/strict'
import { placeTargets, layoutLabels } from '../packages/renderer/src/label-view.ts'
function target(i: number, x: number, y: number) {
  return { i, x, y, side: x < 460 ? -1 : 1, dy: 0, visible: true }
}
type Box = { l: number; t: number; r: number; b: number }
function isolated(a: Box, b: Box) {
  return a.r <= b.l || a.l >= b.r || a.b <= b.t || a.t >= b.b
}
test('coincident projections retain separate, in-bounds hit targets and immutable model anchors', () => {
  const anchors = Array.from({ length: 13 }, (_, i) => target(i, 48, 42))
  anchors.push({ ...target(13, 12, 5), visible: false }, target(14, NaN, 5))
  const copy = structuredClone(anchors)
  const chrome = [
    { l: 5, r: 278, t: 6, b: 60 },
    { l: 290, r: 333, t: 150, b: 300 },
  ]
  for (const width of [338, 820, 1360])
    for (const size of [34, 40]) {
      const q = placeTargets(anchors, width, 313, chrome, size)
      assert.equal(q.length, 13)
      for (const [i, v] of q.entries()) {
        assert.ok(v.box.l >= 0 && v.box.t >= 0 && v.box.r <= width && v.box.b <= 313)
        assert.equal(v.box.r - v.box.l, size)
        assert.ok(q.slice(0, i).every((z) => isolated(v.box, z.box)))
        assert.ok(chrome.every((b) => isolated(v.box, b)))
      }
      assert.deepEqual(q, placeTargets(anchors, width, 313, chrome, size))
    }
  assert.deepEqual(anchors, copy)
})
test('unobstructed projection retains the original hit point even when close to another row', () => {
  const points = [target(0, 135, 135), target(1, 172, 148), target(2, 222, 95)]
  assert.ok(placeTargets(points, 346, 240).every((p) => p.px === p.x && p.py === p.y))
})
test('a displaced dot on a small screen retains a leader to its real 3D location', () => {
  const pin = (i: number) => {
    const tag = {
      offsetWidth: 34,
      'data-shifted': false,
      style: {
        transform: '',
        setProperty(k: string, v: string) {
          Object.assign(this, { [k]: v })
        },
      },
      toggleAttribute(k: string, v: boolean) {
        Object.assign(this, { [k]: v })
      },
    }
    return { ...target(i, 187, 127), tag, label: { offsetWidth: 77, offsetHeight: 31, style: {} } }
  }
  const markers = [pin(0), pin(1)]
  const lines = markers.map(() => ({
    style: { display: '' },
    points: '',
    setAttribute(k: string, v: string) {
      Object.assign(this, { [k]: v })
    },
  }))
  layoutLabels(markers, lines, 388, 256, { selected: -1 }, 1)
  assert.ok(lines[0] != null)
  assert.equal(lines[0].style.display, 'none')
  assert.ok(lines[1] != null)
  assert.equal(lines[1].style.display, '')
  assert.ok(markers[1] != null)
  assert.ok(markers[1].tag['data-shifted'])
  assert.match(lines[1].points, /^187,127 /)
  assert.ok(markers[0] != null)
  assert.notEqual(markers[1].tag.style.transform, markers[0].tag.style.transform)
  markers[1].x = 277
  layoutLabels(markers, lines, 388, 256, { selected: -1 }, 1)
  assert.equal(markers[1].tag['data-shifted'], false)
  assert.equal(lines[1].style.display, 'none')
})
test('surface annotations can target solid material on a hollow component without changing its shot', () => {
  const fixture = (marker?: { origin: Triple; covered: boolean | string; cover?: boolean }) =>
    assemblyProfile({
      data: {
        components: [
          {
            id: 'frame-a',
            role: 'frame',
            side: 'front',
            kind: 'guard',
            size: [120, 120, 25],
            center: [60, 60, 0],
          },
        ],
      },
      assembly: { areas: [{ id: 'frame', part: 'frame-a', direction: 'front', hide: [], marker }] },
    })
  const base = fixture()
  const point = fixture({ origin: [22, 4, 12.5], covered: true, cover: false })
  assert.deepEqual(required(point.markers)[0], {
    part: 'frame',
    owner: 'frame-a',
    rear: false,
    covered: true,
    cover: false,
    origin: [22, 4, 12.5],
  })
  assert.deepEqual(point.shots, base.shots)
  assert.ok(base.markers?.[0] != null)
  assert.deepEqual(base.markers[0].origin, [60, 60, 12.5])
  assert.deepEqual(fixture({ origin: [NaN, 1, 2], covered: 'yes' }).markers, base.markers)
})
test('a measured point on a perforated tray retains its view, owner and independent fallback', () => {
  const part: ModelComponent = { id: 'tray', kind: 'bracket', size: [210, 190, 4], center: [120, 100, 4] }
  const parts = new Map([[part.id, part]]),
    site = { owner: 'tray' }
  const frame = {
    groups: {
      open: [],
      top: [],
      bottom: [],
      front: [],
      rearBracket: [],
      power: [],
      sideBracket: [],
      back: [],
      looseCable: [],
    },
    mounts: { board: site, gpu: site, psu: site },
  }
  const [base] = chassisMarkers(parts, frame)
  assert.ok(base)
  assert.deepEqual(base.origin, [120, 100, 2])
  const at: [number, number, number] = [29, 43, 2.1]
  const [spot] = chassisMarkers(parts, { ...frame, markerOrigins: { tray: at } })
  assert.ok(spot)
  assert.deepEqual(spot, { ...base, origin: at })
  assert.notEqual(spot.origin, at)
  assert.deepEqual(chassisMarkers(parts, { ...frame, markerOrigins: { tray: [9, 2, Infinity] } }), [base])
})

test('SATA hit rectangles respect independently keyed in-plane orientations', () => {
  const d: { sataAxis: Triple; sataAcross: Triple[] } = {
    sataAxis: [0, 0, 1],
    sataAcross: [
      [0, -1, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
  }
  assert.deepEqual(sataFace(d, 0), { normal: d.sataAxis, across: [0, -1, 0], up: [1, 0, 0] })
  assert.deepEqual(sataFace(d, 1), { normal: d.sataAxis, across: [0, 1, 0], up: [-1, 0, 0] })
  assert.deepEqual(sataFace(d, 2), sataFace({ sataAxis: [0, 0, 1] }, 0))
  assert.deepEqual(sataFace({}, 0), { normal: [1, 0, 0], across: [0, 1, 0], up: [0, 0, 1] })
})

test('atlas orbit follows the up axis of every new shot without reversing pitch', () => {
  const camera = new PerspectiveCamera()
  const controls = new OrbitControls(camera)
  controls.target.set(0.1, -0.2, 0.3)
  for (const up of [
    [0, 0, 1],
    [0, 0, -1],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
  ]) {
    camera.up.fromArray(up).normalize()
    const eye = new Vector3(-0.88, 0.94, 1.15).normalize()
    camera.position.copy(eye).add(controls.target)
    syncOrbitUp(controls)
    controls.update()
    controls.rotateLeft(0.27)
    const expected = eye.clone().applyAxisAngle(camera.up, -0.27)
    assert.ok(expected.distanceTo(camera.position.clone().sub(controls.target)) < 1e-8)
    controls.rotateLeft(-0.27)
    assert.ok(camera.position.clone().sub(controls.target).distanceTo(eye) < 1e-8)
    controls.rotateUp(0.12)
    assert.ok(camera.position.clone().sub(controls.target).dot(camera.up) > eye.dot(camera.up))
    assert.ok(Math.abs(camera.position.distanceTo(controls.target) - 1) < 1e-8)
  }
})
test('opposite shot up axes interpolate without a zero vertical or roll discontinuity', () => {
  const a = new Vector3(-0.81, -0.88, 0.99).normalize()
  const b = new Vector3(0.03, 1, 0.01).normalize()
  const arc = new Quaternion().setFromUnitVectors(a, b)
  const from = new Vector3(0, 0, -1)
  const to = new Vector3(0, 0, 1)
  const interp = orbitVertical(a, b, from, to, arc)
  let previous = from
  for (let i = 0; i <= 100; ++i) {
    const t = i / 100
    const ray = a.clone().applyQuaternion(new Quaternion().slerp(arc, t))
    const up = interp(new Vector3(), ray, t)
    assert.ok(Math.abs(up.length() - 1) < 1e-8)
    assert.ok(Math.abs(up.dot(ray)) < 0.9999)
    assert.ok(up.dot(previous) > 0.98)
    previous = up
  }
  assert.ok(previous.equals(to))
})
