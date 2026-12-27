import test from 'node:test'
import { sataFace } from '../packages/renderer/src/boards/board.js'
import { chassisMarkers } from '../packages/renderer/src/boards/chassis-markers.js'
import { assemblyProfile } from '../packages/renderer/src/boards/assembly-profile.js'
import assert from 'node:assert/strict'
import { placeTargets, layoutLabels } from '../packages/renderer/src/label-view.js'
function target(i, x, y) {
  return { i, x, y, side: x < 460 ? -1 : 1, dy: 0, visible: true }
}
function isolated(a, b) {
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
  const pin = (i) => {
    const tag = {
      offsetWidth: 34,
      style: {
        setProperty(k, v) {
          this[k] = v
        },
      },
      toggleAttribute(k, v) {
        this[k] = v
      },
    }
    return { ...target(i, 187, 127), tag, label: { offsetWidth: 77, offsetHeight: 31, style: {} } }
  }
  const markers = [pin(0), pin(1)]
  const lines = markers.map(() => ({
    style: {},
    setAttribute(k, v) {
      this[k] = v
    },
  }))
  layoutLabels(markers, lines, 388, 256, { selected: -1 }, 1)
  assert.equal(lines[0].style.display, 'none')
  assert.equal(lines[1].style.display, '')
  assert.ok(markers[1].tag['data-shifted'])
  assert.match(lines[1].points, /^187,127 /)
  assert.notEqual(markers[1].tag.style.transform, markers[0].tag.style.transform)
  markers[1].x = 277
  layoutLabels(markers, lines, 388, 256, { selected: -1 }, 1)
  assert.equal(markers[1].tag['data-shifted'], false)
  assert.equal(lines[1].style.display, 'none')
})
test('surface annotations can target solid material on a hollow component without changing its shot', () => {
  const fixture = (marker) =>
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
  assert.deepEqual(point.markers[0], {
    part: 'frame',
    owner: 'frame-a',
    rear: false,
    covered: true,
    cover: false,
    origin: [22, 4, 12.5],
  })
  assert.deepEqual(point.shots, base.shots)
  assert.deepEqual(base.markers[0].origin, [60, 60, 12.5])
  assert.deepEqual(fixture({ origin: [NaN, 1, 2], covered: 'yes' }).markers, base.markers)
})
test('a measured point on a perforated tray retains its view, owner and independent fallback', () => {
  const part = { id: 'tray', kind: 'bracket', size: [210, 190, 4], center: [120, 100, 4] }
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
  assert.deepEqual(base.origin, [120, 100, 2])
  const at = [29, 43, 2.1]
  const [spot] = chassisMarkers(parts, { ...frame, markerOrigins: { tray: at } })
  assert.deepEqual(spot, { ...base, origin: at })
  assert.notEqual(spot.origin, at)
  assert.deepEqual(chassisMarkers(parts, { ...frame, markerOrigins: { tray: [9, 2, Infinity] } }), [base])
})

test('SATA hit rectangles respect independently keyed in-plane orientations', () => {
  const d = {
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
