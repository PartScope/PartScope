import { required } from './assertions.ts'
import { test as check } from 'node:test'
import assert from 'node:assert/strict'
import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3, Triangle, Euler } from 'three'
import { ExtendedTriangle } from 'three-mesh-bvh'
import { featureGauge } from '../tools/ps/witness-distance.ts'
import { nearestSurface, scanMeshes } from '../tools/ps/fixture.ts'

check('相邻盘笼量规保留真实间距，最近点落在对应面上，交线和共面接触不丢失', () => {
  type Face = [number, number, number][]
  const V = (q: number[]) => new Vector3(...q),
    p = (t: Face, m: Matrix4) => new Triangle(...t.map((q) => V(q).applyMatrix4(m)))
  const tr = (x = 0, y = 0, z = 0) => new Matrix4().makeTranslation(x, y, z)
  function part(id: string, faces: Face[], m = tr()) {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(faces.flat(2), 3))
    g.computeBoundingBox()
    assert.ok(g.boundingBox != null)
    const bounds = g.boundingBox.clone().applyMatrix4(m)
    return { id, bounds, meshes: [{ g, bounds, m, inv: m.clone().invert() }] }
  }
  const a: [number, number, number][] = [
    [0, 0, 9],
    [-3, 0, 10],
    [0, -1, 9],
  ]
  const b: [number, number, number][] = [
    [0, 2, 9],
    [-3, 2, 10],
    [0, 1, 9],
  ]
  const top: [number, number, number][] = [
    [9, 0, 0],
    [10, 0, 0],
    [9, 0, 1],
  ]
  const base: [number, number, number][] = [
    [9, -0.25, 0],
    [10, -0.25, 0],
    [9, -0.25, 1],
  ]
  const plain: [number, number, number][] = [
    [10, 10, 5],
    [12, 10, 5],
    [10, 12, 5],
  ]
  function exercise(label: string, A: Face[], B: Face[], gap: number, max = 2, m = tr(), n = tr()) {
    const x = part('A', A, m),
      y = part('B', B, n)
    const reported = nearestSurface(x, y, max)
    const valid = (ans: typeof reported) =>
      !ans ||
      (A.some((t) => {
        let q = V(ans.trayPoint)
        return p(t, m).closestPointToPoint(q, new Vector3()).distanceTo(q) < 0.00015
      }) &&
        B.some((t) => {
          let q = V(ans.partPoint)
          return p(t, n).closestPointToPoint(q, new Vector3()).distanceTo(q) < 0.00015
        }))
    assert.equal(reported?.gap ?? null, gap > max ? null : gap, label)
    assert(valid(reported), label + ' invalid output point')
    assert.equal(scanMeshes([x], [y]).length > 0, gap === 0, label + ' intersection')
  }
  exercise('true gap 1, identical slopes', [a], [b], 1)
  exercise('translated z by -1', [a], [b], 1, 2, tr(0, 0, -1), tr(0, 0, -1))
  exercise('reversed', [b], [a], 1)
  exercise('different nearest pair', [a, top], [b, base], 0.25, 2)
  exercise('discard outside limit despite misleading zero', [a, top], [b, base], 0.25, 0.1)
  exercise(
    'unrelated faces broaden AABB',
    [
      a,
      [
        [45, 10, 6],
        [46, 10, 6],
        [45, 10, 7],
      ],
    ],
    [b],
    1,
  )
  exercise(
    'coplanar overlap away from origin',
    [plain],
    [
      [
        [10.5, 10.5, 5],
        [11.5, 10.5, 5],
        [10.5, 11.5, 5],
      ],
    ],
    0,
  )
  exercise(
    'true crossing',
    [plain],
    [
      [
        [10.5, 10.5, 3],
        [10.5, 10.5, 7],
        [11, 11, 7],
      ],
    ],
    0,
  )
  exercise(
    'coplanar crossing without vertex containment',
    [
      [
        [0, 0, 7],
        [3, 0, 7],
        [1.5, 2, 7],
      ],
    ],
    [
      [
        [0, 1, 7],
        [3, 1, 7],
        [1.5, -1, 7],
      ],
    ],
    0,
  )
  exercise(
    'one shared edge',
    [plain],
    [
      [
        [12, 10, 5],
        [10, 10, 5],
        [10, 8, 5],
      ],
    ],
    0,
  )
  exercise(
    'one shared point',
    [plain],
    [
      [
        [10, 10, 5],
        [9, 10, 4],
        [10, 8, 5],
      ],
    ],
    0,
  )
  exercise(
    'edge projection in face interior',
    [plain],
    [
      [
        [10.5, 10.5, 5.25],
        [15, 15, 6],
        [15, 10, 6],
      ],
    ],
    0.25,
  )
  exercise(
    'rigid rotation and translation',
    [a],
    [b],
    1,
    2,
    new Matrix4().makeRotationX(0.643).setPosition(66, 34, 127),
    new Matrix4().makeRotationX(0.643).setPosition(66, 34, 127),
  )
  exercise(
    'uniform scale',
    [a],
    [b],
    2,
    5,
    new Matrix4().makeScale(2, 2, 2),
    new Matrix4().makeScale(2, 2, 2),
  )
  exercise('second nonuniform scale', [a], [b], 2, 3, tr(), new Matrix4().makeScale(1, 2, 1))
  const repeated = Array.from({ length: 48 }, (_, i) =>
    top.map<[number, number, number]>((q) => [q[0] + 3 * i, q[1], q[2]]),
  )
  exercise(
    'both nested BVHs, valid separate pair',
    [a, ...repeated],
    [b, ...repeated.map((t) => t.map<[number, number, number]>(([x, y, z]) => [x, y - 0.25, z]))],
    0.25,
  )
  exercise('single vs nested, x first', [a], [b, ...repeated], 1)
  exercise('single vs nested, y first', [b, ...repeated], [a], 1)
})
check('相对移位及任意刚体变换下的特征距离和接触点', () => {
  const v = () => new Vector3()
  let seed = 0x90127
  const rng = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const uniform = (r: number) => v().set((rng() - 0.5) * 2 * r, (rng() - 0.5) * 2 * r, (rng() - 0.5) * 2 * r)
  function tri(pts: Vector3[], m: Matrix4) {
    const t = new ExtendedTriangle()
    const [a, b, c] = pts.map((p) => p.clone().applyMatrix4(m))
    t.set(required(a), required(b), required(c))
    assert.ok('update' in t && typeof t.update === 'function')
    t.update()
    return t
  }
  function test(type: string, a: ExtendedTriangle, b: ExtendedTriangle, gap: number) {
    const g = featureGauge()
    g.test(a, b)
    const residual = Math.max(
      a.closestPointToPoint(g.hit.first, v()).distanceTo(g.hit.first),
      b.closestPointToPoint(g.hit.second, v()).distanceTo(g.hit.second),
    )
    assert(Math.abs(g.hit.distance - gap) < 1e-8 && residual < 1e-8, type)
  }
  for (let i = 0; i < 1200; i++) {
    const m = new Matrix4()
      .makeRotationFromEuler(new Euler(...uniform(Math.PI).toArray()))
      .setPosition(uniform(500))
    const a = tri([uniform(10), uniform(10), uniform(10)], m),
      b = tri([uniform(10), uniform(10), uniform(10)], m)
    test('random noncoplanar vs separate kernel', a, b, a.distanceToTriangle(b))
    // Orthogonal surface coordinates produce an exact lower bound on the parallel and coplanar pairs.
    const z = 9,
      positions = [v().set(0, 0, z), v().set(-3, 0, z + 1), v().set(0, -1, z)]
    const flat = tri(positions, m)
    const height = 0.005 + rng() * 2
    const gap = tri(
      positions.map((q) => q.clone().add(v().set(0, 1 + height, 0))),
      m,
    )
    test('parallel faces separated in their plane', flat, gap, height)
    const shift = v().set(1, 0, 3).normalize().multiplyScalar(height)
    test(
      'normal distance',
      flat,
      tri(
        positions.map((q) => q.clone().add(shift)),
        m,
      ),
      height,
    )
    const inside = tri(
      positions.map((q) =>
        q
          .clone()
          .multiplyScalar(0.5)
          .add(required(positions[0]).clone().multiplyScalar(0.5))
          .add(v().set(0, -0.2, 0)),
      ),
      m,
    )
    test('one face contained in another', flat, inside, 0)
  }
})
