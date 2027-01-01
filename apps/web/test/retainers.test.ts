import type {
  RoutingSpace,
  RoutingWorld,
  Triple,
  Wire,
  Plug,
  Bounds,
  ReferenceRoutes,
} from '@partscope/fit/types'
import { required } from './check.ts'
import type { Object3D } from 'three'
import test from 'node:test'
import assert from 'node:assert/strict'
import { traySpace } from '../../../packages/fit/src/tray-routes.ts'
import { solveFlexible, FlexPath } from '@partscope/fit/flex'
import { pickRetainers, type RetainerLine, type TieRoute } from '../../../packages/fit/src/retainers.ts'
import { renderRetainers } from '../../../packages/renderer/src/assembly/retainers.ts'
import {
  type BufferGeometry,
  Mesh,
  MeshStandardMaterial,
  DataTexture,
  Vector3 as V,
  Group,
  Box3,
  Matrix4,
  Line3,
  QuadraticBezierCurve3,
} from 'three'
function bench(d = 1, sign = 1) {
  const xyz = (u: number, v: number, z: number): Triple => (d ? [u, v, z] : [v, u, z])
  const owner = 'slotted-carrier'
  const stock = (a: number, b: number, c: number, e: number) => ({
    owner,
    min: xyz(a, c, -0.75),
    max: xyz(b, e, 0.75),
  })
  const rib = stock(-2.5, 2.5, -2.5, 2.5)
  const anchors = [{ owner, id: 'lower', label: '通孔', at: xyz(-32, 0, 10), size: xyz(15, 15, 22) }]
  const scene: RoutingSpace = {
    tray: { plane: 0, channels: [], windows: [], passages: [], anchors },
    bounds: { min: [-90, -90, -24], max: [90, 90, 40] },
    obstacles: [rib, stock(-55, 55, -7.5, -2.5), stock(-55, 55, 2.5, 7.5)],
  }
  const lead = (id: string, x: number, z: number, r: number, f = 1) => ({
    id,
    family: 'aux',
    kind: 'wire',
    radius: r,
    length: 125,
    lengthMode: 'maximum',
    from: xyz(x, -45 * f, sign * z),
    to: xyz(x, 45 * f, sign * z),
    fromAxis: xyz(0, f, 0),
    toAxis: xyz(0, -f, 0),
  })
  const lines: [Wire, Wire] = [lead('lower', 0.3, 8, 2.3), lead('upper', -0.4, 14.1, 2.6, -1)]
  const solved = solveFlexible(lines, scene)
  return { xyz, owner, stock, lead, lines, scene, solved, anchors }
}
function straight(a: number[], b: number[]) {
  const at = new V(...a),
    dir = new V(...b).sub(at),
    end = dir.length()
  return { path: new FlexPath([{ at, dir: dir.normalize(), start: 0, end }]), report: { ok: true } }
}
function blocked(lines: RetainerLine[], solved: TieRoute[], scene: RoutingWorld) {
  const { bands, byLine } = pickRetainers(lines, solved, scene)
  assert.equal(bands.length, 0)
  assert.deepEqual(
    byLine,
    lines.map(() => []),
  )
}
test('横向和纵向穿带均在真实支撑肋合并平行线束，反向布线不改变带身净空', () => {
  for (const d of [0, 1])
    for (const sign of [-1, 1]) {
      const { lines, solved, scene, xyz } = bench(d, sign)
      assert.ok(solved.every((s) => s.report.ok))
      const before = JSON.stringify([lines, solved, scene])
      const { bands, byLine } = pickRetainers(lines, solved, scene)
      assert.equal(JSON.stringify([lines, solved, scene]), before)
      assert.equal(bands.length, 1)
      const [b] = bands
      assert.ok(b != null)
      assert.deepEqual(b.at, [0, 0, 0])
      assert.deepEqual(b.axis, xyz(0, 1, 0))
      assert.deepEqual(b.lines, [0, 1])
      assert.deepEqual(
        b.names,
        lines.map((h) => h.id),
      )
      assert.equal(b.lock.sign, -sign)
      assert.ok(b.length > 30 && b.thickness > 0)
      assert.ok(byLine.every((a) => a.length === 1 && a[0] === b))
      assert.ok(b.inner.length >= 32 && b.outer.length === b.inner.length)
      for (const [i, h] of lines.entries()) {
        assert.ok(solved[i] != null)
        const p = required(solved[i].path).getPoint(0.5)
        const distances: number[] = b.inner.map((q, k) => {
          const side = new Line3(new V(...q), new V(...required(b.inner[(k + 1) % b.inner.length])))
          return side.closestPointToPoint(p, true, new V()).distanceTo(p) - h.radius
        })
        assert.ok(Math.min(...distances) > 0.07)
      }
    }
})
test('沿安装变换移动定位，拆除支撑件后不保留扎带，恢复后可重建', () => {
  const { lines, solved, scene, anchors, owner } = bench()
  const routing: ReferenceRoutes = {
    version: 1,
    sources: [],
    patterns: [],
    zones: [
      {
        id: 'channel',
        owner: 'cable-channel',
        label: 'Channel',
        role: 'channel',
        at: [0, 0, 4],
        size: [100, 100, 16],
      },
      ...anchors.map((a) => ({ ...a, role: 'anchor' as const })),
    ],
  }
  function space(offset: number, hidden?: boolean) {
    const move = new Matrix4().makeTranslation(0, offset, 0)
    const tray = traySpace(routing, new Map([[owner, move]]), new Set(hidden ? [owner] : []), new V(0, 0, 36))
    const obstacles = scene.obstacles.map((q) => ({
      ...q,
      owner,
      bounds: new Box3(new V(...q.min), new V(...q.max)).applyMatrix4(move),
    }))
    return { ...scene, tray, obstacles }
  }
  const initial = pickRetainers(lines, solved, space(0))
  const moved = pickRetainers(lines, solved, space(18))
  assert.equal(initial.bands.length, 1)
  assert.deepEqual(
    moved.bands.map((b) => b.at),
    [[0, 18, 0]],
  )
  blocked(lines, solved, space(18, true))
  blocked(lines, solved, space(65))
  assert.deepEqual(pickRetainers(lines, solved, space(0)), initial)
})
test('挂点仅指定允许的结构，缺少物理肋、安装边界或有效挂点时不生成悬空件', () => {
  const { lines, solved, scene, anchors, stock } = bench()
  for (const patch of [
    { obstacles: [] },
    { obstacles: scene.obstacles.slice(1) },
    { bounds: undefined },
    { tray: undefined },
    { obstacles: [stock(-50, 50, -20, 20)] },
    { obstacles: [stock(-2.5, 2.5, -1, 1)] },
    ...[{ owner: undefined }, { owner: 'other' }, { role: 'window' }, { at: [] }, { size: [10, -1, 4] }].map(
      (p) => ({ tray: { anchors: [{ ...anchors[0], ...p }] } }),
    ),
  ])
    blocked(lines, solved, Object.assign({ ...scene }, patch))
})
test('扣头、背板内壁和同属挂架的邻近结构均参与碰撞检测', () => {
  const { lines, solved, scene, owner, stock } = bench()
  const [b] = pickRetainers(lines, solved, scene).bands
  assert.ok(b != null)
  const changes: RoutingWorld[] = [
    { bounds: { min: [-70, -70, b.lock.min[2] + 0.01], max: [70, 70, 60] } },
    { obstacles: [...scene.obstacles, { owner, min: [-1, -1, -2.8], max: [1, 1, -2.7] }] },
    { obstacles: [...scene.obstacles, stock(3.4, 7, -1, 1)] },
    { obstacles: [...scene.obstacles, { min: [-9, -0.1, 2], max: [9, 0.1, 2.1] }] },
  ]
  for (const patch of changes) blocked(lines, solved, { ...scene, ...patch })
  const plug: Plug = { axis: [0, 0, 1], up: [0, 1, 0], at: [0, 0, 1.5], size: [8, 3], depth: 2 }
  blocked([{ ...lines[0], commonPlug: plug }, lines[1]], solved, scene)
})
test('水管、显卡水路和交叉引线均不得穿过织带、锁扣或被误收入线束', () => {
  const { lines, solved, scene } = bench()
  for (const kind of ['hose', 'gpu-hose', 'wire']) {
    const crossed = [...lines, { id: 'crossed', kind, radius: 0.8 }]
    for (const z of [4, -2.5]) {
      const result = pickRetainers(crossed, [...solved, straight([-35, 0, z], [35, 0, z])], scene)
      assert.deepEqual(result.byLine.slice(0, 2), [[], []])
      if (kind === 'wire') {
        // The transverse wire may instead be secured to a different rib.
        assert.ok(result.bands.length > 0)
        for (const b of result.bands) {
          assert.deepEqual(b.lines, [2])
          assert.ok(Math.abs(b.at[0]) > 7)
        }
      } else assert.equal(result.bands.length, 0)
    }
    const far = pickRetainers(crossed, [...solved, straight([-35, 25, 4], [35, 25, 4])], scene)
    assert.deepEqual(
      far.bands.map((b) => b.lines),
      [[0, 1]],
    )
    assert.deepEqual(far.byLine[2], [])
  }
  const arc = new FlexPath([
    {
      start: 0,
      end: 12 * Math.PI,
      radius: 12,
      at: new V(-12, 12, 4),
      dir: new V(0, -1, 0),
      side: new V(1, 0, 0),
    },
  ])
  blocked([...lines, { kind: 'hose', radius: 1 }], [...solved, { path: arc }], scene)
})
test('未完成的线、弯管、插头散线区和斜跨路径不会获得扎带', () => {
  const { lines, solved, scene } = bench()
  const [h] = lines
  assert.ok(solved[0] && solved[1])
  for (const spec of [
    [{ ...h, fromStraight: 48 }, solved[0]],
    [{ ...h, toStraight: 48 }, solved[0]],
    [{ ...h, cores: 8 }, straight([0, -10, 8], [0, 80, 8])],
    [{ ...h, kind: 'hose' }, solved[0]],
    [h, { ...solved[0], report: { ok: false } }],
    [h, straight([20, -30, 8], [-20, 30, 8])],
    [h, {}],
  ] satisfies [RetainerLine, TieRoute][])
    blocked([spec[0]], [spec[1]], scene)
  const result = pickRetainers([h, {}, lines[1]], [solved[0], {}, solved[1]], scene)
  assert.deepEqual(required(result.bands[0]).lines, [0, 2])
  assert.deepEqual(result.byLine[1], [])
})

function verifyFaces(geometry: BufferGeometry) {
  const {
    index,
    attributes: { position, normal },
  } = geometry
  assert.ok(position && normal)
  const n = index?.count || position.count
  const p = new V(),
    q = new V(),
    a = new V(),
    b = new V()
  for (let i = 0; i < n; i += 3) {
    const j = index ? index.getX(i) : i,
      k = index ? index.getX(i + 1) : i + 1,
      l = index ? index.getX(i + 2) : i + 2
    p.fromBufferAttribute(position, j)
    a.fromBufferAttribute(position, k).sub(p)
    b.fromBufferAttribute(position, l).sub(p)
    const face = a.cross(b)
    assert.ok(face.length() > 1e-9)
    face.normalize()
    for (const id of [j, k, l]) assert.ok(face.dot(q.fromBufferAttribute(normal, id)) > 0)
  }
}
test('同一根肋只生成一件可重建实体，织带、锁扣和回折尾带都落在碰撞包络内', () => {
  for (const d of [0, 1])
    for (const sign of [-1, 1]) {
      const { lines, solved, scene } = bench(d, sign)
      const { bands } = pickRetainers(lines, solved, scene)
      const parent = new Group(),
        root = renderRetainers(bands, parent)
      assert.equal(parent.children.length, 1)
      assert.equal(root.children.length, 1)
      const [unit] = root.children,
        [b] = bands
      assert.ok(unit != null)
      assert.ok(b != null)
      assert.equal(unit.userData.retainerId, b.id)
      assert.equal(unit.userData.owner, b.owner)
      assert.deepEqual(unit.userData.lines, b.lines)
      const inside = (o: Object3D | undefined, q: Bounds) => {
        const envelope = new Box3(new V(...q.min), new V(...q.max)).expandByScalar(1e-5)
        assert.ok(o != null)
        assert.ok(envelope.containsBox(new Box3().setFromObject(o)))
      }
      inside(unit, b.bounds)
      assert.equal(unit.children.length, 3)
      const [web, clasp, tab] = unit.children
      assert.ok(clasp instanceof Mesh && clasp.material instanceof MeshStandardMaterial)
      assert.ok(web instanceof Mesh && web.material instanceof MeshStandardMaterial)
      assert.ok(clasp.material.metalness > 0.7 && web.material.normalMap instanceof DataTexture)
      assert.ok(web.material.normalMap.isDataTexture)
      const geometry: BufferGeometry = web.geometry
      assert.ok(required(geometry.attributes.tangent).array.every(Number.isFinite))
      inside(clasp, b.lock)
      inside(tab, b.lock)
      let disposed = 0
      for (const m of unit.children) {
        assert.ok(m instanceof Mesh)
        verifyFaces(m.geometry)
        m.geometry.addEventListener('dispose', () => disposed++)
      }
      web.material.normalMap.addEventListener('dispose', () => disposed++)
      renderRetainers(bands, parent)
      assert.equal(disposed, 4)
      assert.equal(root.parent, null)
      assert.equal(parent.children.length, 1)
      renderRetainers([], parent)
      assert.equal(parent.children.length, 0)
    }
})

test('平行线束按相邻分组，分开的引线使用各自的实际肋位', () => {
  const { scene, lead, stock } = bench()
  scene.obstacles.push(stock(20.5, 25.5, -2.5, 2.5))
  const lines: [Wire, Wire, Wire] = [lead('a', 0.3, 7, 2), lead('b', 0.3, 13.8, 2, -1), lead('c', 23.2, 8, 2)]
  const solved = solveFlexible(lines, scene)
  const { bands, byLine } = pickRetainers(lines, solved, scene)
  assert.deepEqual(
    bands.map((b) => b.lines),
    [[0, 1], [2]],
  )
  assert.ok(byLine[1] != null)
  assert.ok(byLine[0] != null)
  assert.equal(byLine[1][0], byLine[0][0])
  assert.ok(byLine[2] != null)
  assert.equal(required(byLine[2][0]).at[0], 23)
  assert.notEqual(required(byLine[0][0]).id, required(byLine[2][0]).id)
  const independent = [lines[0], { ...lines[1], family: 'separate' }, lines[2]]
  assert.ok(pickRetainers(independent, solved, scene).bands.every((b) => b.lines.length === 1))
})

test('守住其他多芯插头的散线区，非解析曲线只参与避障', () => {
  const { lines, solved, scene } = bench()
  const probe = straight([9, -5, 4], [9, 60, 4])
  const plug: Plug = { at: [9, -10, 4], axis: [0, 1, 0], up: [0, 0, 1], size: [18, 4], depth: 5 }
  const other = { id: 'lead', kind: 'wire', radius: 1, fromStraight: 13, plugs: [plug] }
  const safe = pickRetainers([...lines, other], [...solved, probe], scene)
  assert.deepEqual(
    safe.bands.map((b) => b.lines),
    [[0, 1]],
  )
  blocked([...lines, { ...other, cores: 8 }], [...solved, probe], scene)
  const path = new QuadraticBezierCurve3(new V(-28, 8, 4), new V(0, -8, 4), new V(28, 8, 4))
  blocked([...lines, { id: 'arc', kind: 'hose', radius: 1 }], [...solved, { path }], scene)
})
