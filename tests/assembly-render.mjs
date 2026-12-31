import { chooseLanguage, getLocale } from '@partscope/i18n'
import { atlas } from '../packages/renderer/src/studio/rgb-atlas.ts'
import { lampProfile, nativeLights } from '../packages/renderer/src/studio/skillLight.js'
import { lightRig, stripPreview } from '../packages/renderer/src/studio/rgb.js'
import { lightRuns } from '../packages/renderer/src/studio/stripLight.js'
import { caseWindow } from '../packages/renderer/src/studio/surface.js'
import { preset } from '../packages/renderer/src/studio/rgb-preset.js'
import { driverPreset, studioPreset } from '../packages/renderer/src/assembly/sync.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { routePlanner } from '../packages/renderer/src/assembly/route-planner.js'
import { solveFlexible } from '@partscope/fit/flex'
import { resourceQueue } from '../packages/renderer/src/assembly/resource-queue.js'
import { InstalledWorld } from '../packages/renderer/src/assembly/installed-world.js'
import { drawBatches, warmBatches } from '../packages/renderer/src/assembly/batches.js'
import { reservePartLights } from '../packages/renderer/src/studio/part-lights.js'
import { routeStatus, routesFor } from '../apps/web/src/features/builder/route-summary.ts'
import { slotCovers } from '../packages/fit/src/expansion.js'

test('assembly batches keep local orientation, material normals, motor pivots, source IDs and undo', () => {
  const root = new T.Group(),
    tray = new T.Group(),
    motor = new T.Group(),
    optics = new T.Group()
  root.position.set(72, -41, 4)
  root.rotation.y = 0.41
  root.scale.setScalar(0.001)
  tray.scale.set(2, 1, 3)
  tray.position.set(-9, 4, 0)
  tray.rotation.y = 0.4
  root.add(tray, motor, optics)
  const mat = new T.MeshStandardMaterial(),
    g = new T.BoxGeometry(4, 5, 6)
  g.computeTangents()
  mat.name = 'Chassis'
  const id = (x) => {
    const node = new T.Mesh(g, mat)
    node.position.x = x
    tray.add(node)
    return node
  }
  const repeated = [id(2), id(6), id(10)],
    single = [id(15), id(22)]
  for (const n of single) n.geometry = g.clone()
  single[0].rotation.z = 0.7
  const mirror = id(33)
  mirror.scale.x = -1
  const glass = optics.add(
    ...[1, 2].map(() => new T.Mesh(g, new T.MeshPhysicalMaterial({ transmission: 0.8 }))),
  )
  motor.add(...[1, 2, 3].map(() => new T.Mesh(g, mat)))
  const off = id(43)
  off.visible = false
  const ids = () => {
    let live = []
    root.traverseVisible((node) => {
      if (node.isMesh) live.push(node)
    })
    return live
  }
  const before = ids()
  let sharedDisposals = 0,
    released = 0
  g.addEventListener('dispose', () => sharedDisposals++)
  mat.addEventListener('dispose', () => sharedDisposals++)
  root.updateMatrixWorld()
  const batches = drawBatches([{ node: root }], [{ node: motor }])
  const instanced = ids().find((o) => o.isInstancedMesh),
    mesh = ids().find((o) => !o.isInstancedMesh && !before.includes(o))
  assert.equal(batches.saved, 3)
  assert.ok(instanced && mesh && mirror.visible)
  assert.ok([...motor.children, ...glass.children].every((x) => x.visible))
  root.updateMatrixWorld()
  function close(a, b) {
    assert.ok(a.distanceTo(b) < 1e-5, a.toArray() + ' vs ' + b.toArray())
  }
  for (const [i, node] of repeated.entries()) {
    const m = new T.Matrix4()
    instanced.getMatrixAt(i, m)
    close(
      new T.Vector3().applyMatrix4(m).applyMatrix4(root.matrixWorld),
      node.getWorldPosition(new T.Vector3()),
    )
  }
  for (const [i, n] of single.entries()) {
    const geo = n.geometry,
      a = geo.attributes,
      packed = mesh.geometry.attributes
    const rel = root.matrixWorld.clone().invert().multiply(n.matrixWorld)
    for (let j = 0; j < a.position.count; j++) {
      const v = j + i * a.position.count
      const vector = (q, k) => new T.Vector3().fromBufferAttribute(q, k)
      close(vector(a.position, j).applyMatrix4(rel), vector(packed.position, v))
      close(
        vector(a.normal, j).applyNormalMatrix(new T.Matrix3().getNormalMatrix(rel)),
        vector(packed.normal, v),
      )
      close(vector(a.tangent, j).transformDirection(rel), vector(packed.tangent, v))
      assert.equal(packed.tangent.getW(v), a.tangent.getW(j))
    }
  }
  const selected = []
  batches.pick(root, selected)
  assert.deepEqual(
    selected.map((x) => x.id),
    before.map((x) => x.id),
  )
  mesh.geometry.addEventListener('dispose', () => released++)
  instanced.addEventListener('dispose', () => released++)
  batches.dispose()
  batches.dispose()
  assert.equal(released, 2)
  assert.equal(sharedDisposals, 0)
  assert.deepEqual(
    ids().map((x) => x.id),
    before.map((x) => x.id),
  )
  assert.equal(off.visible, false)
})
test('limited draw memory benefits the most components regardless of mounting order', () => {
  for (const backwards of [false, true]) {
    const x = new T.Group(),
      y = new T.Group(),
      m = new T.MeshStandardMaterial()
    for (let i = 0; i < 2; i++) x.add(new T.Mesh(new T.BoxGeometry(1, 1, 1, 2, 2, 2), m))
    for (let i = 0; i < 16; i++) y.add(new T.Mesh(new T.PlaneGeometry(), m))
    const roots = backwards ? [y, x] : [x, y]
    const batch = drawBatches(
      roots.map((node) => ({ node })),
      [],
      { vertices: 110 },
    )
    assert.equal(batch.saved, 15)
    assert.ok(x.children.every((el) => el.visible))
    assert.equal(y.children.filter((el) => el.visible).length, 1)
    batch.dispose()
  }
})
test('a shader in object space is only batched on the multi-draw path', async () => {
  const root = new T.Group(),
    m = new T.MeshStandardMaterial()
  m.customProgramCacheKey = () => 'appearance/1-etched'
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader += '\n'
  }
  for (let i = 0; i < 4; i++) root.add(new T.Mesh(new T.BoxGeometry(), m))
  const warm = []
  await warmBatches(
    root,
    (group) => {
      warm.push(...group.children.map((o) => o.type))
    },
    true,
  )
  assert.ok(warm.length)
  const off = drawBatches([{ node: root }], [], { multi: false })
  assert.equal(off.count, 0)
  const on = drawBatches([{ node: root }], [], { multi: true })
  assert.equal(on.count, 1)
  assert.equal(root.children.at(-1).isBatchedMesh, true)
  const pick = []
  on.pick(root, pick)
  assert.equal(pick.length, 4)
  on.dispose()
  assert.ok(root.children.every((o) => o.visible))
})
test('opening the water block turns off hidden LEDs while retaining the shading program', () => {
  const scene = new T.Scene(),
    group = new T.Group(),
    shell = new T.Group()
  const first = new T.PointLight(0xff3322, 4, 18),
    second = new T.PointLight(0x11ff33, 1, 16)
  scene.add(group)
  group.add(first, shell)
  shell.add(second)
  const sync = reservePartLights(scene, group)
  const count = () => {
    sync()
    const lights = []
    scene.traverseVisible((o) => {
      if (o.isPointLight) lights.push(o.intensity)
    })
    return lights.sort()
  }
  assert.deepEqual(count(), [1, 4])
  shell.visible = false
  assert.deepEqual(count(), [0, 4])
  group.visible = false
  assert.deepEqual(count(), [0, 0])
  shell.visible = group.visible = true
  second.intensity = 0.5
  assert.deepEqual(count(), [0.5, 4])
  shell.remove(second)
  assert.deepEqual(count(), [0, 4])
  assert.equal(second.intensity, 0.5)
})
test('a removable shield shared by two PCIe slots remains installed until a card is placed', () => {
  const slots = [
    { id: 'E1', primary: true },
    { id: 'E2', coverParts: ['shield'] },
    { id: 'E3', coverParts: ['shield', 'clip'] },
  ]
  assert.deepEqual(slotCovers(slots, { gpu: [{}] }), [])
  assert.deepEqual(slotCovers(slots, { gpu: [{}], aic: [{ location: 'E2' }] }), ['shield'])
  assert.deepEqual(slotCovers(slots, { aic: [{ location: 'E2' }, { location: 'E3' }] }), ['shield', 'clip'])
  assert.deepEqual(slotCovers(slots, {}), [])
})
test('route dashboard counts each hose and distinguishes missing evidence from failed runs', (t) => {
  const previous = getLocale()
  t.after(() => chooseLanguage(previous))
  chooseLanguage('zh-CN')
  const config = {},
    report = {
      config,
      hoses: [
        { id: 'left', ok: true },
        { id: 'right', ok: false },
      ],
      wires: [
        { id: 'eps', unassessed: true },
        { id: 'atx', ok: true },
      ],
    }
  const s = routeStatus(report, config)
  assert.deepEqual([s.connected, s.pending, s.disconnected, s.waiting], [2, 1, 1, false])
  assert.deepEqual(
    s.issues.map((x) => x.id),
    ['right', 'eps'],
  )
  assert.equal(s.summary, '1 条未接通 · 1 条待核实')
  assert.equal(routeStatus({ ...report, hoses: [] }, config).summary, '1 条待核实')
  assert.equal(routeStatus({ ...report, wires: [], hoses: [] }, config).summary, '')
  chooseLanguage('en')
  assert.equal(routeStatus(report, config).summary, '1 disconnected · 1 to verify')
  assert.equal(routeStatus(undefined, config).waiting, true)
  assert.deepEqual(routesFor(report, {}), [])
  assert.deepEqual(routesFor({ ...report, waiting: ['fan'] }, config), [])
  assert.deepEqual(routesFor({ ...report, error: 'Load error' }, config), [])
})
test('fixed assembly skips static descendants during orbit but follows motors, mounts and rebuilds', () => {
  const scene = new T.Scene(),
    world = new InstalledWorld(),
    mount = new T.Group(),
    fixed = new T.Object3D(),
    motor = new T.Group(),
    blade = new T.Object3D()
  scene.add(world)
  world.scale.setScalar(0.001)
  world.add(mount)
  mount.add(fixed, motor)
  motor.add(blade)
  blade.position.x = 12
  fixed.position.x = 42
  let visits = 0
  fixed.updateMatrixWorld = function (force) {
    visits++
    T.Object3D.prototype.updateMatrixWorld.call(this, force)
  }
  world.capture()
  const position = (node) => new T.Vector3().setFromMatrixPosition(node.matrixWorld)
  for (let i = 0; i < 8; i++) scene.updateMatrixWorld(true)
  assert.equal(visits, 1)
  assert.equal(position(fixed).x, 0.042)
  world.rotateMotor({ node: motor, axis: new T.Vector3(0, 0, 1), rate: Math.PI }, 0.5)
  assert.ok(position(blade).distanceTo(new T.Vector3(0, 0.012, 0)) < 1e-10)
  assert.equal(visits, 1)
  mount.position.z = 50
  world.capture()
  assert.equal(position(blade).z, 0.05)
  scene.position.y = 2
  scene.updateMatrixWorld(true)
  assert.equal(position(fixed).y, 2)
  world.locked = false
  fixed.position.x = 10
  scene.updateMatrixWorld()
  assert.equal(position(fixed).x, 0.01)
})
test('the asset queue overlaps GPU compilation, deduplicates and discards superseded mounts', async (t) => {
  const frames = new Set()
  globalThis.requestAnimationFrame = (f) => {
    frames.add(f)
    return f
  }
  globalThis.cancelAnimationFrame = (f) => frames.delete(f)
  t.after(() => {
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })
  const flush = () => new Promise((resolve) => setImmediate(resolve))
  const waiting = new Map(),
    reads = [],
    freed = [],
    messages = []
  const queue = resourceQueue(
    async (p, signal) => {
      reads.push({ id: p.id, signal })
      return {
        p,
        group: p,
        dispose() {
          freed.push(p)
        },
      }
    },
    () => messages.push([...queue.loaded.keys()]),
    () => {},
    (p) => new Promise((resolve) => waiting.set(p, resolve)),
    { worker: true, compact: true },
  )
  const parts = Array.from({ length: 7 }, (_, i) => ({ id: 'board' + i, modelUrl: 'first' }))
  queue.sync([...parts, parts[0]])
  assert.equal(reads.length, 2)
  await flush()
  assert.equal(waiting.size, 4)
  waiting.get(parts[0])()
  await flush()
  assert.equal(queue.loaded.size, 1)
  assert.equal(waiting.size, 5)
  const replacement = { ...parts[1], modelUrl: 'new' }
  queue.sync([replacement, replacement, parts[2]])
  assert.ok(reads[1].signal.aborted)
  assert.ok(!reads[2].signal.aborted)
  for (const finish of waiting.values()) finish()
  await flush()
  waiting.get(replacement)()
  await flush()
  assert.equal(queue.loaded.size, 2)
  assert.equal(queue.loaded.get(parts[1].id).p, replacement)
  assert.equal(reads.length, 6)
  assert.equal(new Set(freed).size, 4)
  assert.equal(messages.at(-1).length, 2)
  queue.dispose()
  assert.equal(frames.size, 0)
  assert.equal(new Set(freed).size, 6)
  assert.equal(freed.length, 6)
})
test('a route worker preserves curved paths and only presents the latest revision', async () => {
  const line = (length) => ({
    name: 'EPS',
    kind: 'wire',
    from: [0, 0, 0],
    fromAxis: [1, 0, 0],
    to: [100, 50, 0],
    toAxis: [-1, 0, 0],
    length,
    radius: 1.8,
  })
  const workers = []
  const route = routePlanner(() => {
    const w = {
      postMessage(data) {
        this.args = structuredClone(data)
      },
      terminate() {
        this.stopped = true
      },
    }
    workers.push(w)
    return w
  })
  const obsolete = route.get([line(240)], {}, true)
  const late = workers[0].onmessage
  const actual = [line(180)]
  const request = route.get(actual, {}, true)
  assert.equal(route.get(actual, {}), request)
  assert.equal(await obsolete.pending, false)
  assert.ok(workers[0].stopped)
  late({ data: [] })
  const w = workers[1]
  assert.deepEqual(w.args.lines, actual)
  const expected = solveFlexible(w.args.lines, w.args.space)
  w.onmessage({
    data: structuredClone(expected.map(({ path, report }) => ({ pieces: path?.pieces, report }))),
  })
  assert.equal(await request.pending, true)
  const { solved } = route.get(actual, {})
  assert.deepEqual(solved[0].report, expected[0].report)
  assert.ok(solved[0].report.ok)
  for (let i = 0; i <= 32; i++) {
    assert.deepEqual(solved[0].path.getPoint(i / 32), expected[0].path.getPoint(i / 32))
    assert.deepEqual(solved[0].path.getTangent(i / 32), expected[0].path.getTangent(i / 32))
  }
  const noPath = route.get([line(100)], {})
  w.onerror({ preventDefault() {} })
  assert.equal(await noPath.pending, true)
  assert.equal(route.get([line(100)], {}).solved[0].report.ok, false)
  assert.equal(route.get(actual, {}).solved, solved)
  assert.equal(workers.length, 2)
  const config = {}
  assert.equal(routeStatus({ config, routing: true, wires: [{ ok: true }] }, config).waiting, true)
  assert.deepEqual(routesFor({ config, routing: true, wires: [{ ok: true }] }, config), [])
  route.dispose()
  assert.ok(w.stopped)
})

test('strip controllers keep one phase on linked runs and address cells independently', () => {
  const lighting = {
    zones: [{ id: 'lamp' }],
    controller: { modes: ['morph', 'meteor', 'blocks', 'elastic', 'aurora', 'rainbow', 'comet'] },
    strips: [
      {
        owners: ['side'],
        path: [
          [0, 0, 0],
          [40, 0, 0],
          [40, 0, -20],
        ],
        count: 38,
      },
      {
        owners: ['riser'],
        path: [
          [0, 0, 0],
          [20, 0, 0],
        ],
        count: 9,
      },
    ],
  }
  const model = { id: 'two-strips', skill: { lighting } }
  const id = lampProfile(model, atlas),
    info = atlas[id]
  try {
    assert.equal(info.groups[0].count, 47)
    const value = preset(id)
    assert.equal(value.groups.device.mode, 'morph')
    assert.equal(driverPreset(studioPreset({ mode: 'native' }), model.id, id).groups.device.mode, 'morph')
    const colors = stripPreview(value, info.lengths)
    assert.equal(colors[0], colors[38])
    assert.notEqual(colors[0], colors[7])
    value.groups.device.paint[38] = '#112233'
    assert.equal(stripPreview(value, info.lengths)[38], '#112233')
    assert.equal(stripPreview(value, info.lengths)[0], colors[0])
    for (const mode of lighting.controller.modes) {
      const v = preset(id, { groups: { device: { mode } } })
      assert.equal(v.groups.device.mode, mode)
      const rig = lightRig(),
        tint = new T.Color()
      const frame = (t) => {
        rig.update(v, t)
        return Array.from({ length: 38 }, (_, i) => rig.sample(tint, 'device', i / 37, undefined, i).getHex())
      }
      const first = frame(0)
      for (let t = 90; t < 540; t += 90) frame(t)
      assert.notDeepEqual(first, frame(540), mode)
    }
    const driver = nativeLights()
    driver.reset(model)
    const m = new T.MeshStandardMaterial({ emissive: 0xffeeaa, color: 0x90dfff })
    m.userData.partscopeLight = 'lamp'
    const mesh = new T.Mesh(new T.BoxGeometry(), m)
    const a = driver.surface(mesh, m, 'side'),
      b = driver.surface(mesh, m, 'riser')
    assert.notEqual(a, b)
    assert.equal(a.color.r, a.color.b)
    assert.equal(m.color.getHex(), 0x90dfff)
    const rig = lightRig()
    rig.update(value, 0)
    driver.update(true, rig)
    for (const [material, n] of [
      [a, 38],
      [b, 9],
    ]) {
      const shader = {
        uniforms: {},
        vertexShader: '#include <begin_vertex>',
        fragmentShader: '#include <emissivemap_fragment>',
      }
      material.onBeforeCompile(shader)
      assert.equal(shader.uniforms.psStrip.value.length, n)
      assert.equal(shader.uniforms.psStrip.value[0].getHexString(), n === 9 ? '112233' : colors[0].slice(1))
    }
    driver.update(false, rig)
    assert.equal(a.emissiveIntensity + b.emissiveIntensity, 0)
    for (const count of [-1, 0, 1, 49, 2.5])
      assert.equal(lightRuns({ strips: [{ ...lighting.strips[0], count }] }), undefined)
    const old = { id: model.id, skill: { lighting: { zones: lighting.zones } } }
    assert.equal(preset(lampProfile(old, atlas)).groups.device.mode, 'native')
  } finally {
    delete atlas[id]
  }
})

test('a clear side panel composites over illuminated guides and preserves interior depth', () => {
  const material = new T.MeshPhysicalMaterial({ transmission: 0.98, roughness: 0.05 })
  const pane = new T.Mesh(new T.BoxGeometry(0.4, 0.3, 0.004), material)
  assert.equal(caseWindow(material.clone(), new T.Mesh(new T.BoxGeometry(0.003, 0.1, 0.003))), false)
  assert.equal(caseWindow(material, pane), true)
  assert.equal(material.depthWrite, false)
  assert.equal(material.transparent, true)
  assert.equal(material.transmission, 0)
  assert.ok(pane.renderOrder > 0)
  const shader = { uniforms: {}, fragmentShader: '#include <opaque_fragment>' }
  material.onBeforeCompile(shader)
  assert.equal(shader.uniforms.psPane.value, 0.98)
})

test('remote radiator with two fixed bearing seats, 28 mm elbows and restricted glass clearance', () => {
  const h = [-68.706, -31.706].map((x, i) => ({
    id: 'hose-' + i,
    kind: 'hose',
    family: 'hose',
    bundle: 'cooler-loop',
    from: [x, 88.02, 73.5115],
    fromAxis: [0, 0, 1],
    fromOwner: 'port-' + i,
    to: [-130.361 + 60 * i, 233.4, -45.8975],
    toAxis: [0, 0, 1],
    fromStraight: 6,
    toStraight: 6,
    radius: 6.25,
    length: 410,
    minBendRadius: 26,
    swivel: {
      pivot: [x, 88.02, 45.5115],
      axis: [0, -1, 0],
      min: -60,
      max: 60,
      radius: 8.32,
      parts: ['port-' + i],
    },
  }))
  const bounds = { min: [-183.811, -267, -105.2975], max: [219.639, 267, 101.7025] }
  const obstacles = h.map(({ fromOwner, from: [x] }) => ({
    min: [x - 6.63, 83.51, 38.8825],
    max: [x + 6.63, 104.02, 52.1415],
    bearing: fromOwner,
  }))
  obstacles.push({ min: [-93.942, 96.62, 42.2965], max: [-6.545, 172.34, 87.1165] })
  const solved = solveFlexible(h, { bounds, obstacles })
  for (const [i, { report, path }] of solved.entries()) {
    assert.ok(report.ok && report.swivel && Math.abs(report.swivel.angle) <= 60)
    assert.ok(report.tightestRadius >= 26 && report.separation >= 0.6)
    assert.ok(Math.abs(path.length - 410) < 0.001)
    const start = new T.Vector3(...h[i].from)
      .sub(new T.Vector3(...h[i].swivel.pivot))
      .applyAxisAngle(new T.Vector3(0, -1, 0), (report.swivel.angle * Math.PI) / 180)
      .add(new T.Vector3(...h[i].swivel.pivot))
    assert.ok(path.getPoint(0).distanceTo(start) < 0.001)
  }
  // Another assembly occupying the same coordinates must remain a blocker.
  const blocked = solveFlexible(h, {
    bounds,
    obstacles: obstacles.map((o) => ({ ...o, bearing: 'another-part' })),
  })
  assert.ok(blocked.every((s) => !s.path))
})
