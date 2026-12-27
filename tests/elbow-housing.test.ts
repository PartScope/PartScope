import assert from 'node:assert/strict'
import test from 'node:test'

const load = (name: string) => import(name)
const { Euler, MeshBasicMaterial, Raycaster, Vector3 } = await load('three')
const { FlexPath } = await load('@partscope/fit/flex')
const { longestConductor } = await load('@partscope/fit/conductors')
const { elbowOptions } = await load('../packages/fit/src/power-elbows.js')
const { conductorPaths, loomMesh, powerHousing } = await load('../packages/renderer/src/assembly/harness.js')
const eps = 0.00005
const profiles = {
  pcie6: { cores: 6, family: 'pcie' },
  pcie8: { cores: 8, family: 'gpu' },
  eps8: { cores: 8, family: 'eps' },
}

// Compare the fitted envelopes with a separately constructed approach.
// The incoming harness has a different roll from the side cable exit.
function example(termination: keyof typeof profiles, side: string, rise: number) {
  const { cores, family } = profiles[termination]
  const rotation = new Euler(0.43, -0.69, 0.2)
  const x = new Vector3(1, 0, 0).applyEuler(rotation)
  const y = new Vector3(0, 1, 0).applyEuler(rotation)
  const z = new Vector3(0, 0, 1).applyEuler(rotation)
  const axis = (side.endsWith('x') ? x : y).clone().multiplyScalar(side.startsWith('-') ? -1 : 1)
  const origin = new Vector3(105, 19.8, -67)
  const reach = cores === 8 ? 14 : 12
  const at = origin.clone().addScaledVector(z, rise).addScaledVector(axis, reach)
  const size: [number, number] = cores === 8 ? [17.4, 10] : [13.2, 9.6]
  const plug = {
    at: origin.toArray(),
    axis: z.toArray(),
    up: y.toArray(),
    size,
    depth: 16,
    pins: cores,
    keyed: true,
  }
  const radius = 26,
    start = 38,
    end = 4,
    arcEnd = start + (Math.PI * radius) / 2
  const corner = at.clone().addScaledVector(axis, end)
  const arc = corner.clone().addScaledVector(z, radius).addScaledVector(axis, radius)
  const from = arc.clone().addScaledVector(z, start)
  const dir = z.clone().negate(),
    turn = axis.clone().negate()
  const path = new FlexPath([
    { at: from, dir, start: 0, end: start, roll: [0.49, -0.7] },
    { at: arc, dir, side: turn, start, end: arcEnd, radius },
    { at: corner, dir: turn, start: arcEnd, end: arcEnd + end },
  ])
  const head = {
    at: from.clone().addScaledVector(dir, -19).toArray(),
    depth: 19,
    size: [13.1, 8.8],
    axis: dir.toArray(),
    up: z.clone().cross(axis).toArray(),
    pins: 8,
    pitch: 3,
    keyed: true,
  }
  const options = elbowOptions(
    {
      termination,
      family,
      kind: 'wire',
      lengthMode: 'maximum',
      length: 400,
      cores,
      radius: cores === 8 ? 3.7 : 3.1,
      plugs: [head, plug],
      fromStraight: 12,
      toStraight: end,
    },
    { obstacles: [] },
  )
  for (const { h: line, bodies } of options) {
    const device = line.plugs[1]
    if (device.elbow.rise !== rise || device.elbow.side !== side) continue
    assert.ok(at.distanceTo(new Vector3(...line.to)) < eps)
    assert.ok(axis.distanceTo(new Vector3(...line.toAxis)) < eps)
    return { plug: device, line, bodies, path, y, z, origin, axis, at }
  }
  assert.fail('No fitting in unobstructed space')
}

for (const type of ['pcie6', 'pcie8', 'eps8'] as const)
  for (const side of ['+x', '-x', '+y', '-y']) {
    test(`${type} wires meet the ${side} outlet within both rigid elbow bounds`, () => {
      const mat = new MeshBasicMaterial()
      const { cores } = profiles[type]
      for (const rise of [12, 20]) {
        const { plug, line, bodies, path, y, z, origin, axis, at } = example(type, side, rise)
        const shell = powerHousing(plug, cores, mat)
        shell.updateMatrixWorld()
        const { position } = shell.geometry.attributes
        const [body, exit] = bodies,
          closest = new Vector3()
        let latch = false,
          mouth = false,
          mating = false
        for (let i = 0; i < position.count; i++) {
          const world = new Vector3().fromBufferAttribute(position, i).applyMatrix4(shell.matrixWorld)
          assert.ok(
            body.obb.clampPoint(world, closest).distanceTo(world) < eps ||
              exit.obb.clampPoint(world, closest).distanceTo(world) < eps,
          )
          const b = world.clone().sub(origin),
            d = b.dot(z)
          if (d < rise - 3.75 && b.dot(y) > plug.size[1] / 2 + 0.8) latch = true
          if (Math.abs(world.sub(at).dot(axis)) < eps) mouth = true
          if (Math.abs(d) < eps) mating = true
        }
        assert.ok(latch && mouth && mating)
        const measured = conductorPaths(path, line, false)
        const rendered = conductorPaths(path, line)
        assert.equal(rendered.length, cores)
        const loom = loomMesh(rendered)
        const center = new Vector3()
        let longest = 0
        for (const [i, track] of rendered.entries()) {
          const points = measured[i].points,
            tip = points.at(-1),
            seat = track.points.at(-1)
          const inset = tip.distanceTo(seat)
          assert.ok(inset > 0 && inset < 1)
          assert.ok(Math.abs(tip.clone().sub(at).dot(axis)) < eps)
          assert.ok(tip.distanceTo(at) + track.radius <= line.radius + eps)
          center.add(tip)
          assert.ok(points.at(-2).clone().sub(tip).normalize().dot(axis) > 1 - eps)
          assert.ok(tip.clone().sub(seat).normalize().dot(axis) > 1 - eps)
          for (let j = 0; j < i; j++) assert.ok(tip.distanceTo(measured[j].points.at(-1)) > 2 * track.radius)
          // Probe the actual tube rim. Each ray must pass through its lip
          // and meet the closed moulding exactly at the wire seat.
          for (let k = 0; k < 10; k++) {
            const vertex = (i + 1) * track.points.length * 10 - k - 1
            const rim = new Vector3().fromBufferAttribute(loom.attributes.position, vertex)
            assert.ok(exit.obb.clampPoint(rim, closest).distanceTo(rim) < eps)
            const ray = new Raycaster(rim.clone().addScaledVector(axis, 1), axis.clone().negate())
            const [hit] = ray.intersectObject(shell)
            assert.ok(hit && hit.point.distanceTo(rim) < eps)
          }
          let length = 0
          for (let j = 1; j < points.length; j++) length += points[j].distanceTo(points[j - 1])
          longest = Math.max(longest, length)
        }
        assert.ok(center.divideScalar(cores).distanceTo(at) < eps)
        assert.ok(Math.abs(longest - longestConductor(path, line)) < eps)
        loom.dispose()
        shell.geometry.dispose()
      }
      mat.dispose()
    })
  }

test('straight two-row fittings keep the mating pitch and 12+4 plugs ignore an elbow', () => {
  const { plug, line, path, axis, at, z } = example('pcie8', '-x', 12)
  const tail = {
    at: at.clone().addScaledVector(axis, -16).toArray(),
    axis: axis.toArray(),
    up: z.toArray(),
    depth: 16,
  }
  const wires = conductorPaths(path, { ...line, plugs: [line.plugs[0], tail] })
  const tip = wires[0].points.at(-1)
  let pitch = Infinity
  for (const wire of wires.slice(1)) pitch = Math.min(pitch, tip.distanceTo(wire.points.at(-1)))
  assert.ok(Math.abs(pitch - 4.2) < eps)
  const mat = new MeshBasicMaterial()
  const plain = powerHousing({ ...plug, elbow: undefined }, 16, mat)
  const stale = powerHousing(plug, 16, mat)
  assert.deepEqual(stale.geometry.attributes.position.array, plain.geometry.attributes.position.array)
  stale.geometry.dispose()
  plain.geometry.dispose()
  mat.dispose()
})
