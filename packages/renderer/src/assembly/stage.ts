import type { FinishMaterials, FrameTrace } from '../studio/types.ts'
import type { GaugeTable } from './gauge.ts'
import { isMesh, isInstancedMesh, isRenderable, isPointLight } from '../objects.ts'
import { orbitSurface, pointerSample } from '../studio/input-worker.ts'
import { map3 } from '../../../fit/src/axes.ts'
import type {
  AssemblyCallbacks,
  AssemblyHost,
  AssemblyController,
  AssemblyLights,
  AssemblyStatus,
  RenderAsset,
  RenderAssets,
  Motor,
  MatrixUndo,
  InstalledFan,
  MountedStorage,
  Anchors,
} from './types.ts'
import type {
  BuildConfig,
  HardwareRole,
  HardwareProduct,
  RouteProgress,
  Bounds,
  AssemblyPlan,
  RouteReport,
  FanInfo,
  RigFields,
  Evaluation,
  Triple,
} from '@partscope/fit/types'
import type { Vector3, Object3D, Box3, Group, PointLight, InstancedMesh, Mesh } from 'three'
import { lensDefaults, focalLength, shiftLens } from '../lens.ts'
import { supportContact } from './support-contact.ts'
import { adapterPlateShape } from './psu-adapter.ts'
import { applyFanTurns } from './fan-orientation.ts'
import { bracketOwners, traySightline } from './bracket-view.ts'
import { pressureTabs } from './pressure-tabs.ts'
import { installSparePosts, removeSparePosts } from './board-posts.ts'
import { InstalledWorld } from './installed-world.ts'
import { motionLenses } from './lenses.ts'
import { drawBatches, warmBatches } from './batches.ts'
import { fanInstallation } from '@partscope/fit/fan-bank'
import { productFinish } from '@partscope/fit/finishes'
import { instanceOptions } from '../studio/finish-options.ts'
import { radiatorFasteners } from './radiator-fasteners.ts'
import { profileBasis, fitToWorld } from '@partscope/fit/case-profiles'
import { storageHidden } from '@partscope/fit/storage'
import { trayMoves, trayTarget } from './trays.ts'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { studio } from '../studio/studio.ts'
import { bounceRig } from './bounce.ts'
import { pixelDisplay } from '../studio/pixel-display.ts'
import { conductor, studioPreset } from './sync.ts'
import { caseGauges, projectGauge } from './gauge.ts'
import { routingSpace, displayLeads } from '@partscope/fit/routing'
import {
  loom,
  installLoop,
  positionTower,
  translateParts,
  installSwivels,
  motorSet,
  placeVisibility,
  visibleBounds,
} from './flow.ts'
import { gpuHidden, insertAt } from '@partscope/fit/cooling'
import { replacedFans } from '@partscope/fit/liquid'
import { parkedHardware } from '@partscope/fit/case-fit'
import { plan, caseMatrices, powerScrewDepth } from '@partscope/fit/placement'
import { disposeTree, resources } from './models.ts'
import { memorySection } from './memory.ts'
import { title } from '@partscope/fit/inventory'

function* placementsFor(plan: AssemblyPlan) {
  for (const role of Object.keys(plan)) {
    if (!isRole(role)) continue
    if (role === 'fan' || role === 'gpu') {
      if (role === 'fan') for (const place of plan.fan ?? []) yield [role, place] as const
      else for (const place of plan.gpu ?? []) yield [role, place] as const
    } else for (const place of plan[role] ?? []) yield [role, place] as const
  }
}
function isFanInfo(info: RigFields | undefined): info is FanInfo {
  return !!info && typeof info.diameter === 'number' && typeof info.thickness === 'number'
}
function isRole(k: string): k is HardwareRole {
  return Object.hasOwn(title, k)
}
function assetRole(key: string): HardwareRole {
  const id = key.startsWith('disk@')
    ? 'second'
    : key.startsWith('rotor@')
      ? key.slice(6).split('/')[0]
      : key.split('@')[0]
  if (!id || !isRole(id)) throw Error('Unknown assembly role ' + key)
  return id
}
interface Mount {
  id: HardwareRole
  node: Object3D
  center: Vector3
  shift: Vector3
  box: Box3
  displayShift: Vector3
  line?: T.Line
}
const V = (...v: [] | Triple) => new T.Vector3(...v)
const directions: Record<string, Triple> = {
  iso: [0.52, 0.31, 1],
  front: [0, 0, 1],
  rear: [-1, 0.04, 0.001],
  back: [0, 0, -1],
  under: [0.36, -0.6, 1],
}
// Optional replacement clips are polylines specified by the cooling package
// in its cold-plate frame. Subdivide the actual bends, never a spring's
// entire run (a smoothed spline can swing through the fan blades).
function clipSet(mount: { wireDiameter?: number; wires?: Triple[][] }) {
  const clips = new T.Group()
  const material = new T.MeshStandardMaterial({ color: 0xb8b7b0, metalness: 0.9, roughness: 0.28 })
  const radius = Math.min(1, Math.max(0.15, (mount.wireDiameter ?? 0) / 2 || 0.5))
  for (const wire of (mount.wires || []).slice(0, 8)) {
    if (
      !Array.isArray(wire) ||
      wire.length < 2 ||
      wire.length > 128 ||
      !wire.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))
    )
      continue
    const path = new T.CurvePath<Vector3>(),
      points = wire.map((p) => V(...p))
    let a = points[0]!
    for (let i = 1; i < points.length; i++) {
      const b = points[i]!,
        next = points[i + 1]
      if (!next) path.add(new T.LineCurve3(a, b))
      else {
        const l = Math.min(0.9, 0.45 * a.distanceTo(b), 0.45 * b.distanceTo(next))
        const s = b.clone().add(a.clone().sub(b).setLength(l))
        const t = b.clone().add(next.clone().sub(b).setLength(l))
        path.add(new T.LineCurve3(a, s))
        path.add(new T.QuadraticBezierCurve3(s, b, t))
        a = t
      }
    }
    if (!(path.getLength() > 0)) continue
    const geometry = new T.TubeGeometry(
      path,
      Math.min(900, Math.ceil(path.getLength() * 2.3)),
      radius,
      10,
      false,
    )
    const solid = new T.Mesh(geometry, material)
    solid.castShadow = solid.receiveShadow = true
    clips.add(solid)
  }
  if (!clips.children.length) material.dispose()
  return clips
}
function toggleParts(asset: RenderAsset | undefined, hidden: Iterable<string>) {
  if (!asset) return
  asset.parts.forEach((node) => {
    if (node.userData.psRemoved) {
      node.visible = true
      delete node.userData.psRemoved
    }
  })
  for (const key of hidden) {
    const node = asset.parts.get(key.toLowerCase())
    if (node?.visible) {
      node.visible = false
      node.userData.psRemoved = true
    }
  }
}
function guide(size: Triple, frame: boolean, color: number, accent?: boolean) {
  const group = new T.Group(),
    geo = new T.BoxGeometry(...size)
  const edge = new T.EdgesGeometry(geo)
  const lines = new T.LineSegments(
    edge,
    new T.LineBasicMaterial({ color, transparent: true, depthWrite: false, opacity: frame ? 0.52 : 0.8 }),
  )
  group.add(lines)
  if (frame) {
    geo.dispose()
    const ticks: Vector3[] = []
    for (const i of [-1, 1])
      for (const j of [-1, 1])
        for (const k of [-1, 1]) {
          const a = V((i * size[0]) / 2, (j * size[1]) / 2, (k * size[2]) / 2)
          for (const dir of [V(-i * 13, 0, 0), V(0, -j * 13, 0), V(0, 0, -k * 13)])
            ticks.push(a, a.clone().add(dir))
        }
    group.add(
      new T.LineSegments(
        new T.BufferGeometry().setFromPoints(ticks),
        new T.LineBasicMaterial({ color: 0xa7c9d7, transparent: true, opacity: 0.95 }),
      ),
    )
  } else {
    const proxy = new T.Mesh(
      geo,
      new T.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: accent ? 0.17 : 0.094,
        depthWrite: false,
        side: T.FrontSide,
      }),
    )
    group.add(proxy)
    // Light trays can wash out a single-pixel outline. Mark the corners
    // inside the measured volume, so the ruler and fit bounds never grow.
    if (accent) {
      const width = Math.min(0.95, Math.min(...size) / 20)
      const corners = new T.InstancedMesh(
        new T.BoxGeometry(1, 1, 1),
        new T.MeshBasicMaterial({ color: 0x009f99, toneMapped: false }),
        24,
      )
      let index = 0
      for (let vertex = 0; vertex < 8; vertex++) {
        for (let axis = 0; axis < 3; axis++) {
          const span = map3(size, (d, a) => (a === axis ? Math.min(10, d / 4) : width))
          const pos = map3(size, (d, a) => ((vertex >> a) & 1 ? 1 : -1) * ((d - span[a]) / 2))
          const matrix = new T.Matrix4().makeScale(...span).setPosition(...pos)
          corners.setMatrixAt(index++, matrix)
        }
      }
      group.add(corners)
    }
  }
  return group
}
const mm = 0.001
const noop = () => {}
export function stage(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  callbacks: AssemblyCallbacks,
  initial: AssemblyLights = studioPreset(),
  host?: AssemblyHost,
): AssemblyController & { resize(): void } {
  const inputSurface = host?.input ?? ('ownerDocument' in canvas ? canvas : undefined)
  if (!inputSurface) throw Error('Missing assembly input surface')
  const surface = inputSurface
  const page = surface.ownerDocument
  const stats = host?.stats ?? ('dataset' in canvas ? canvas.dataset : {})
  const compact = initial.quality === 'compact'
  const bus = conductor(initial)
  const screenDriver = pixelDisplay(() => draw())
  const state = {
    ao: !compact,
    gi: !compact,
    yaw: initial.yaw,
    ev: initial.ev,
    photography: initial.photography,
    rgb: false,
    lighting: initial,
  }
  stats.quality = initial.quality
  const r = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
  r.setClearColor(0, 0)

  r.outputColorSpace = T.SRGBColorSpace
  r.toneMapping = T.ACESFilmicToneMapping

  r.shadowMap.enabled = true
  r.shadowMap.type = T.PCFShadowMap
  r.shadowMap.autoUpdate = false
  const lenses = motionLenses(r)
  const scene = new T.Scene(),
    world = new InstalledWorld()
  world.scale.setScalar(mm)
  scene.add(world)
  const bounce = bounceRig(scene, compact ? 2 : 6)
  const photo = new T.PerspectiveCamera(32, 1, 0.003, 5)
  const technical = new T.OrthographicCamera(-0.3, 0.3, 0.3, -0.3, 0.003, 5)
  let focal: number = lensDefaults.assembly
  let cam: T.PerspectiveCamera | T.OrthographicCamera = photo
  cam.position.set(0.5, 0.24, 1.15)
  const controls = new OrbitControls<T.PerspectiveCamera | T.OrthographicCamera>(cam, orbitSurface(surface))
  controls.minDistance = 0.014
  controls.maxDistance = 4.2
  controls.minZoom = 0.08
  controls.maxZoom = 28
  controls.zoomToCursor = true
  controls.screenSpacePanning = true
  controls.panSpeed = 0.8
  const caster = new T.Raycaster()
  caster.params.Line.threshold = mm
  let disposed = false,
    frame = 0,
    dirty = false,
    W = 1,
    H = 1,
    last = 0,
    down: { x: number; y: number } | undefined,
    fold = 0,
    goal = 0,
    refs = true,
    view = 'iso',
    selected: HardwareRole | undefined
  const route = loom()
  let installation = 0
  let wiring: Group | null | undefined
  let panels = 'open',
    panelMoves: Omit<ReturnType<typeof trayMoves>[number], 'key'>[] = [],
    sparePosts: Object3D[] = [],
    rearUndo: MatrixUndo[] = [],
    motors: Motor[] = [],
    running = false,
    ruler = '',
    measures: Record<string, GaugeTable[keyof GaugeTable]> = {}
  let result: Evaluation,
    config: BuildConfig,
    requested: Record<string, HardwareProduct> = {},
    mounts: Mount[] = [],
    aux: Object3D[] = [],
    appliedFinishes: (() => void)[] = [],
    clones: InstancedMesh[] = [],
    bounds: Mount[] = [],
    sticky = false
  let mirrors: [PointLight, PointLight][] = [],
    visible = true,
    settled = false
  let batches: ReturnType<typeof drawBatches> | null = null,
    cameraBusy = false,
    settleTimer: ReturnType<typeof setTimeout> | number = 0
  const multi = r.extensions.has('WEBGL_multi_draw')
  let awaitingDisplay: AssemblyStatus | null = null
  function presented() {
    const snapshot = awaitingDisplay
    if (!snapshot) return
    awaitingDisplay = null
    callbacks.status(snapshot)
  }
  const draw = () => {
    if (!disposed && !frame && visible && !page.hidden) frame = requestAnimationFrame(paint)
  }
  let awake: () => void
  const lit = new Promise<void>((resolve) => {
    awake = resolve
  })
  const illumination = studio(
    r,
    scene,
    cam,
    state,
    {
      probe: host?.probe,
      mm: true,
      technicalView: () => !!ruler || fold > 0 || cam === technical,
      exhibit: true,
      motion: lenses,
      lightScale: 1.68,
      shadowRadius: 0.59,
      // Aim the strip across upright panels as well as horizontal GPU metalwork.
      shadowResolution: compact ? 1536 : 4096,
      exposure: 1.14,
      keyAngle: 23,
      samples: compact ? 4 : 12,
      msaa: compact ? 2 : 4,
      accumulateShadows: !compact,
      get light() {
        return state.rgb ? noop : undefined
      },
    },
    (ok) => {
      stats.ibl = ok ? 'hdr' : 'studio'
      awake()
      draw()
    },
    mm,
  )
  stats.hdr = String(illumination.hdr)
  // Preserve sub-millimetre print and glass clearances from close-ups to a
  // full chassis. The fit target alone can exclude surrounding components.
  const eyeAxis = V(),
    clipCenter = V(),
    halfBox = V()
  function setClipPlanes() {
    cam.getWorldDirection(eyeAxis)
    let first = Infinity,
      last = 0
    for (const m of bounds) {
      if (!m.node.visible || m.box.isEmpty()) continue
      m.box.getCenter(clipCenter).addScaledVector(m.displayShift, fold).multiplyScalar(mm).sub(cam.position)
      m.box.getSize(halfBox).multiplyScalar(0.5 * mm)
      const d = clipCenter.dot(eyeAxis)
      const radius =
        Math.abs(halfBox.x * eyeAxis.x) + Math.abs(halfBox.y * eyeAxis.y) + Math.abs(halfBox.z * eyeAxis.z)
      first = Math.min(first, d - radius)
      last = Math.max(last, d + radius)
    }
    const distance = cam.position.distanceTo(controls.target)
    // Leave space for dimension witnesses and exploded part leaders.
    cam.near = Number.isFinite(first)
      ? Math.max(0.00008, Math.min(0.016 * distance, 0.002), first - 0.085)
      : 0.001
    cam.far = Math.max(cam.near + 0.16, last + 0.18, distance + 0.12)
    cam.updateProjectionMatrix()
  }
  function paint(t: number) {
    globalThis.__partscopeLoad?.('stage', 'paint')
    frame = 0
    if (!visible || disposed || page.hidden) return
    const trace = (
      globalThis as typeof globalThis & { __partscopePerf?: FrameTrace & { frameStart?: number } }
    ).__partscopePerf
    if (trace) trace.frameStart = performance.now()
    const active = bus.frame(t)
    state.rgb = screenDriver.frame(state.lighting?.power !== false) || active.on
    for (const [a, b] of mirrors) {
      b.color.copy(a.color)
      b.intensity = a.intensity
    }
    const dt = Math.min(Math.max((t - last) / 1000, 0.004), 0.09)
    last = t
    if (fold !== goal) {
      fold += (goal - fold) * (1 - Math.exp(-dt * 9))
      if (Math.abs(fold - goal) < 0.002) fold = goal
      slide()
      if (fold !== goal) draw()
    }
    if (dirty) {
      r.shadowMap.needsUpdate = true
      dirty = false
    }
    const moving = running && !goal && motors.length > 0 && settled
    if (moving) for (const m of motors) world.rotateMotor(m, dt)
    bounce.update()
    setClipPlanes()
    illumination.render(cameraBusy || active.play || moving || fold !== goal || !settled)
    globalThis.__partscopeLoad?.('stage', 'draw', r.info.render.calls)
    presented()
    if (active.play || moving) draw()
    if (ruler && measures[ruler])
      projectGauge(callbacks.scale?.current, measures[ruler], cam, W, H, mm, world.quaternion)
  }
  function slide() {
    if (wiring) wiring.visible = fold < 0.003 && !wiring.userData.isolated
    for (const m of panelMoves) m.node.position.copy(m.origin).addScaledVector(m.delta, fold)
    for (const m of mounts) {
      m.node.position.copy(m.center).addScaledVector(m.shift, fold)
      if (m.line) {
        m.line.visible = fold > 0.012
        const attr = m.line.geometry.attributes.position!
        attr.setXYZ(1, ...m.node.position.toArray())
        attr.needsUpdate = true
      }
    }
    if (world.locked) world.capture()
    dirty = true
  }
  function fit(direction = view, only?: string) {
    if (!W || !H || !direction) return
    view = direction
    const group = bounds.filter((m) => m.node.visible && (!only || m.id === only))
    if (!group.length && only) return
    const all = new T.Box3()
    for (const m of group) all.union(m.box.clone().translate(m.displayShift.clone().multiplyScalar(goal)))
    if (all.isEmpty()) all.setFromCenterAndSize(V(), V(380, 360, 120))
    const middle = all.getCenter(V()),
      position = result?.fit.case?.powerMount,
      tray = direction === 'mount' && traySightline(result?.v.chassis?.mounts?.psu, position),
      normal = position?.viewAxis,
      mounted =
        direction === 'mount' &&
        Array.isArray(normal) &&
        normal.length === 3 &&
        normal.every(Number.isFinite),
      plate = result?.fit.case?.loop || result?.fit.case?.gpuLoop,
      dir =
        direction === 'rail' && plate
          ? V(...plate.into)
              .negate()
              .add(V(0.19, 0.09, 0.24))
              .normalize()
          : V(...(mounted ? normal : directions[direction] || directions.back!)).normalize()
    if (mounted || (direction === 'rail' && plate)) dir.applyQuaternion(world.quaternion)
    else if (tray)
      dir
        .set(...tray)
        .normalize()
        .applyQuaternion(world.quaternion)
    else if (result?.v.chassis?.activeProfile && ['front', 'back', 'under', 'iso'].includes(direction)) {
      // 'Open' and 'Back' identify the component and solder sides of the
      // tray. Keep gravity vertical even when the board is upside down.
      const face = V(0, 0, 1).applyQuaternion(world.quaternion)
      if (Math.abs(face.y) < 0.5) dir.applyAxisAngle(V(0, 1, 0), Math.atan2(face.x, face.z))
    }
    // Keep lateral tracks square to the eye. Tip front and roof mounts
    // so both faces of the return flanges and straps remain identifiable.
    if (mounted && Math.abs(dir.z) < 0.98) dir.add(V(0.34, 0.21, -0.39)).normalize()
    // Measurement and true elevations retain parallel rays and scale.
    cam = ruler || ['front', 'rear', 'back', 'mount'].includes(view) ? technical : photo
    controls.object = cam
    illumination.setCamera(cam)
    stats.lens = cam === photo ? focal + 'mm' : 'parallel'
    controls.target.copy(middle).multiplyScalar(mm)
    cam.position.copy(controls.target).addScaledVector(dir, 1.55)
    cam.zoom = 1
    cam.lookAt(controls.target)
    cam.updateMatrixWorld(true)
    const right = V().setFromMatrixColumn(cam.matrixWorld, 0),
      up = V().setFromMatrixColumn(cam.matrixWorld, 1)
    const project = (vec: T.Vector3, base: T.Vector3) => vec.clone().sub(middle).dot(base)
    const padX = ruler ? 0.67 : only ? 0.79 : 0.88,
      padY = ruler ? 0.615 : only ? 0.68 : 0.77
    const slope = Math.tan(T.MathUtils.degToRad(photo.fov / 2))
    let x = 18,
      y = 18,
      distance = 54
    for (const m of group) {
      const a = m.box.min,
        b = m.box.max,
        delta = m.displayShift.clone().multiplyScalar(goal)
      for (const i of [a.x, b.x])
        for (const j of [a.y, b.y])
          for (const k of [a.z, b.z]) {
            const v = V(i, j, k).add(delta)
            const vx = Math.abs(project(v, right)),
              vy = Math.abs(project(v, up))
            x = Math.max(x, vx)
            y = Math.max(y, vy)
            distance = Math.max(
              distance,
              project(v, dir) + Math.max(vx / (photo.aspect * padX), vy / padY) / slope,
            )
          }
    }
    if (cam === technical)
      cam.zoom = group.length ? Math.min(26, (W * padX) / (2 * x), (H * padY) / (2 * y)) : 1
    else {
      const at = group.length ? distance * mm : 1.5
      controls.maxDistance = Math.max(5, at * 1.55)
      cam.far = controls.maxDistance + 2
      cam.position.copy(controls.target).addScaledVector(dir, at)
    }
    cam.updateProjectionMatrix()
    controls.update()
    draw()
  }
  const empty = () => {
    installation++
    world.locked = false
    awaitingDisplay = null
    lenses.clear()
    screenDriver.clear()
    batches?.dispose()
    batches = null
    wiring = null
    for (const m of panelMoves) m.node.position.copy(m.origin)
    panelMoves = []
    for (const m of motors) m.node.quaternion.copy(m.base)
    motors = []
    for (const { node, base } of rearUndo) {
      node.matrix.copy(base)
      base.decompose(node.position, node.quaternion, node.scale)
      node.matrixWorldNeedsUpdate = true
    }
    rearUndo = []
    removeSparePosts(sparePosts)
    mirrors = []
    bus.install([])
    bounce.install([])
    for (const release of appliedFinishes) release()
    appliedFinishes = []
    for (const node of aux) disposeTree(node)
    for (const mesh of clones) mesh.dispose()
    world.clear()
    aux = []
    clones = []
    illumination.ground(null)
    bounds = []
    mounts = []
  }
  // A route can start while shaders are warming. Keep progress independent
  // of scene snapshots and drop it as soon as a new selection takes over.
  const routeProgress =
    (owner: BuildConfig): RouteProgress =>
    (progress) => {
      if (!disposed && config === owner) callbacks.routeProgress?.(owner, progress)
    }
  function prepareRoutes() {
    if (!result || disposed || typeof Worker !== 'function') return
    const assets: RenderAssets = {}
    for (const [role, p] of Object.entries(requested)) {
      const item = pool.prepared(p.id)
      if (!item) return
      assets[role] = item
    }
    const layout = plan(result, assets, config)
    const pump = !!(assets.cooler && layout.plan.cooler && result.fit.case?.loop)
    const gpuPump = !!(assets.gpu && layout.plan.gpu && result.fit.case?.gpuLoop)
    route.prepare({ result, layout, assets, config, pump, gpuPump, onProgress: routeProgress(config) })
    globalThis.__partscopeLoad?.('routes', 'prepared')
  }
  const pool = resources(
    rebuild,
    draw,
    async (group, id) => {
      prepareRoutes()
      await lit
      globalThis.__partscopeLoad?.(id, 'warming')
      if (!disposed) {
        const pending = Promise.all([
          illumination.warm(group),
          lenses.warm(group, illumination.warm),
          warmBatches(group, illumination.warm, multi),
        ])
        globalThis.__partscopeLoad?.(id, 'submitted', r.info.programs?.length)
        await pending
      }
    },
    {
      compact,
      worker: !!host,
      base: host?.base,
      storage: host?.storage,
      aniso: Math.min(16, r.capabilities.getMaxAnisotropy()),
    },
  )
  function mount(
    node: T.Object3D,
    id: HardwareRole,
    at: T.Vector3,
    shift: T.Vector3 | undefined,
    box: T.Box3,
  ) {
    // Explode in assembly coordinates. Culling, aiming, picking and gauges
    // must all see the same upright physical shell, including inverted trays.
    const displayShift = (shift || V()).clone().applyQuaternion(world.quaternion)
    const displayBox = box.clone().applyMatrix4(new T.Matrix4().makeRotationFromQuaternion(world.quaternion))
    if (id === 'chassis' && !aux.includes(node)) illumination.ground(displayBox, mm)
    const m: Mount = { id, node, center: at, shift: shift || V(), box: displayBox, displayShift }
    node.userData.role = id
    world.add(node)
    node.position.copy(at)
    if (m.shift.lengthSq() > 1) {
      const geo = new T.BufferGeometry().setFromPoints([at, at])
      m.line = new T.Line(
        geo,
        new T.LineBasicMaterial({ color: 0x6edbd1, opacity: 0.57, transparent: true, depthWrite: false }),
      )
      m.line.frustumCulled = false
      world.add(m.line)
      aux.push(m.line)
    }
    bounds.push(m)
    mounts.push(m)
  }
  function rebuild() {
    if (disposed || !result) return
    empty()
    const chassis = result.v.chassis
    const toFit = profileBasis(chassis ?? {})
    const physical = toFit.clone().invert()
    world.quaternion.setFromRotationMatrix(fitToWorld(chassis ?? {}))
    world.updateMatrixWorld(true)
    const assets: RenderAssets = {},
      bad: HardwareRole[] = [],
      waiting: HardwareRole[] = []
    for (const [k, p] of Object.entries(requested)) {
      const item = pool.loaded.get(p.id)
      if (pool.errors.has(p.id)) bad.push(assetRole(k))
      else if (item) assets[k] = item
      else waiting.push(assetRole(k))
    }
    const layout = plan(result, assets, config),
      roles: HardwareRole[] = [],
      used = new Set<RenderAsset>()
    const board = assets.board
    const drives: AssemblyStatus['drives'] = {},
      storage: MountedStorage[] = [],
      plates: { id: string; at: Triple; count: number; slide: number }[] = []
    let countMotors = 0,
      pump: Group | undefined,
      gpuPump: Group | undefined,
      gpuHoses: RouteReport[] | undefined
    const installed = new Map<RenderAsset, { role: HardwareRole; count: number }>()
    const fans: InstalledFan[] = [],
      toFinish: [Object3D, FinishMaterials | undefined | null][] = []
    const cold = result.v.cooler
    const swapped =
      result.fit.case?.swapFan && !result.unplaced.has('fan') && (assets.fan || assets['fan@cooler'])
    toggleParts(assets.cooler, [
      ...layout.swaps.filter((item) => item.owner === 'cooler').flatMap((item) => item.hide ?? []),
      ...(result.fit.case?.loop?.fixture?.fanSupport?.hideScrews || []),
      ...(cold?.fitHidden || []),
      ...insertAt(cold?.modules, config.insert).hidden,
      ...(result.fit.case?.loop ? (cold?.radiator?.hoses?.map((h) => h.id) ?? []) : []),
      ...(swapped ? [...(cold?.fanParts ?? []), ...(cold?.clipParts ?? [])] : []),
    ])
    if (assets.psu) toggleParts(assets.psu, layout.psuHidden || [])
    if (assets.support) toggleParts(assets.support, result.v.support?.fitHidden || [])
    const cardLoop = result.fit.case?.gpuLoop
    if (assets.gpu && result.v.gpu) {
      if (cardLoop) assets.gpu.fitLoop?.reset?.()
      toggleParts(assets.gpu, gpuHidden(result.v.gpu, result.fit.case, layout.swaps))
    }
    const enclosure = assets.chassis,
      groups = chassis?.groups
    const mask =
      groups && !goal && Object.hasOwn(groups, panels) ? groups[panels as keyof typeof groups] : undefined
    const hide = new Set<string>(Array.isArray(mask) ? mask : [])
    const reservoir = result.fit.case?.loop || result.fit.case?.gpuLoop
    if (panels === 'radiator' && !goal) for (const owner of reservoir?.inspect || []) hide.add(owner)
    const inspect = result.v.chassis?.mounts?.psu.inspect
    const brackets = panels === 'brackets' && !goal && Array.isArray(inspect) && inspect.length > 0
    if (brackets && enclosure && chassis?.mounts) {
      const allowed = bracketOwners({ ...chassis, mounts: chassis.mounts }, result.fit.case?.powerMount)
      // parts also indexes the GLB scene root and per-material children.
      // Hide declared parts only. Hiding their ancestor blanks every rail.
      for (const { id } of enclosure.data?.components || []) if (!allowed.has(id.toLowerCase())) hide.add(id)
    }
    if (chassis)
      for (const key of parkedHardware(chassis, result.fit.case?.powerMount, !!layout.plan.psu)) hide.add(key)
    for (const key of layout.riserParts) hide.add(key)
    if (groups && (result.fit.case?.rear || (result.fit.case?.psu && !result.unplaced.has('psu'))))
      for (const key of groups.looseCable || []) hide.add(key)
    if (groups && result.fit.case?.removeSideBracket && !result.unplaced.has('cooler'))
      for (const id of groups.sideBracket) hide.add(id)
    if (enclosure && groups && chassis) {
      for (const id of storageHidden(result.fit)) hide.add(id)
      for (const id of displayLeads(chassis)) hide.add(id)
      for (const id of replacedFans(chassis, result.fit, result.unplaced)) hide.add(id)
      for (const key of layout.expansionParts || []) hide.add(key)
    }
    if (enclosure && groups) {
      enclosure.group.removeFromParent()
      enclosure.group.updateMatrixWorld(true)
      const posts = layout.plan.board && result.fit.case?.posts
      for (const id of (posts && 'hidden' in posts ? posts.hidden : undefined) || []) hide.add(id)
      toggleParts(enclosure, hide)
      // Convert the millimetre move to the node's parent frame. Always start
      // from the original GLB transform when switching panels or hardware.
      for (const [id, move] of caseMatrices(result.fit.case, result.unplaced)) {
        const node = enclosure.parts.get(id.toLowerCase())
        if (!node?.parent) continue
        rearUndo.push({ node, base: node.matrix.clone() })
        const localMove = physical.clone().multiply(move).multiply(toFit)
        node.matrix.copy(node.parent.matrixWorld).invert().multiply(localMove).multiply(node.matrixWorld)
        node.matrix.decompose(node.position, node.quaternion, node.scale)
        node.matrixWorldNeedsUpdate = true
      }
      if (rearUndo.length) enclosure.group.updateMatrixWorld(true)
      sparePosts = installSparePosts(enclosure, posts, physical)
      // Whole-PC disassembly is distinct from the fastener-level product view.
      // Keep the tray intact, draw the cover and its screws off together, and
      // carry installed fans with the side bracket using the same displacement.
      const moving = new Set<Object3D>()
      for (const [members, off] of [
        [groups.open, V(0, 0, 432).applyMatrix4(physical)],
        ...(result.fit.case?.riser || result.fit.case?.rearDirect || result.v.chassis?.activeProfile
          ? [[groups.back, V(0, 0, -432).applyMatrix4(physical)] as const]
          : []),
        [groups.sideBracket, V(0, 0, 365).applyMatrix4(physical)],
        [groups.top, V(0, 136, 0)],
      ] as const) {
        for (const key of members || []) {
          const node = enclosure.parts.get(key.toLowerCase())
          if (!node?.visible || !node.parent || moving.has(node)) continue
          const inverse = node.parent.matrixWorld.clone().invert()
          const delta = off.clone().applyMatrix4(inverse).sub(V().applyMatrix4(inverse))
          panelMoves.push({ node, origin: node.position.clone(), delta })
          moving.add(node)
        }
      }
    }
    // Lift only the covers whose own mounting area has a selected SSD.
    toggleParts(board, layout.hidden)
    for (const [k, place] of placementsFor(layout.plan)) {
      if (!place.center || !place.rot) throw Error('Missing transform for ' + k)
      const asset = assets[place.assetKey || k]
      if (!asset) continue
      if (k === 'gpu' && asset !== assets.gpu && place.info?.fitHidden)
        toggleParts(asset, place.info.fitHidden)
      if (place.owner && hide.has(place.owner)) continue
      if (place.roof)
        gpuHoses = asset.fitLoop?.(
          { center: place.center, rot: place.rot, roof: place.roof },
          routingSpace(result, layout, assets, 'gpu'),
          config.hoseBend,
        )
      const copy = k === 'support' || (!place.memoryIds && used.has(asset)),
        root = place.memoryIds
          ? memorySection(asset, place.memoryIds, clones, mirrors)
          : copy
            ? asset.group.clone(true)
            : asset.group
      if (!root) throw Error('Missing model section for ' + k)
      const productFinishId = k === 'fan' ? place.finish : undefined
      const finishId = place.host
        ? productFinishId
        : (productFinishId ??
          (k === 'fan' && config.fans
            ? config.fans.find((v) => v.slot === place.slot)?.finish
            : k === 'bay' || k === 'aic'
              ? undefined
              : config.finishes?.[k]))
      const finish = productFinish(
        asset.p,
        k === 'chassis' ? (result.v.chassis?.activeEdition?.finish ?? finishId) : finishId,
      )
      if (finish && finish.id !== asset.p.rig?.finishes?.default) toFinish.push([root, finish.materials])
      if (copy) {
        // Material uniforms are shared. A cloned point source has its
        // own transform, color and luminous intensity.
        const lamps: PointLight[] = []
        asset.group.traverse((o) => {
          if (isPointLight(o)) lamps.push(o)
        })
        root.traverse((o) => {
          if (isInstancedMesh(o)) clones.push(o)
          if (isPointLight(o) && lamps.length) mirrors.push([lamps.shift()!, o])
        })
      }
      if (k === 'support' && place.lift) {
        const moving = new Set(place.moving?.map((id) => id.toLowerCase()))
        root.updateMatrixWorld(true)
        root.traverse((node) => {
          if (!node.parent || !moving.has((node.userData.partscopeId || node.name || '').toLowerCase()))
            return
          const local = node.parent.matrixWorld.clone().invert()
          node.position.add(
            new T.Vector3(0, place.lift, 0).applyMatrix4(local).sub(new T.Vector3().applyMatrix4(local)),
          )
        })
      }
      const selective = k === 'aic' || k === 'bay' || !!place.hide
      if (selective) placeVisibility(root, place.hide)
      if (k === 'fan') {
        // Visibility belongs to the mounted copy. Two identical fans
        // can have different pads, guards and orientations.
        const info = asset.p.rig?.info
        const raw = isFanInfo(info) ? info : (place.info ?? result.rows.fan?.info)
        if (!raw) throw Error('Missing fan information for ' + asset.p.id)
        const bare = !!(place.bare ?? config.bareFan)
        const { hidden, shown } = fanInstallation(raw, { ...place, bare })
        root.traverse((node) => {
          const key = String(node.userData.partscopeId || node.name || '').toLowerCase()
          if (node.userData.psRemoved) {
            node.visible = true
            delete node.userData.psRemoved
          }
          if (shown.has(key)) node.visible = true
          if (asset.p.fan?.installedDepth && (key === 'pads-top' || key === 'pads-bottom'))
            node.visible = !bare
          if (hidden.has(key) && node.visible) {
            node.visible = false
            node.userData.psRemoved = true
          }
        })
        fans.push({
          id: asset.p.id,
          finish: finish?.id,
          slot: place.slot,
          bare,
          exhaust: place.exhaust,
          removedKeys: place.removedKeys,
          quarter: place.quarter,
          variant: place.variant,
          insert: place.insert,
          rpmOffset: place.rpmOffset,
          at: place.center.toArray(),
          rot: place.rot.toArray(),
          hidden: [...hidden],
        })
      }
      const wrap = new T.Group(),
        anchor = place.datum || asset.anchors[(place.face || 'center') as keyof Anchors]
      if (!anchor || typeof anchor === 'number') throw Error('Missing placement datum for ' + k)
      const t = new T.Group()
      t.add(root)
      if (k !== 'board' && k !== 'chassis') t.position.copy(anchor).negate()
      wrap.add(t)
      if (k === 'board')
        for (const move of layout.boardMoves) translateParts(asset, wrap, rearUndo, move.ids, move.delta)
      if (k === 'cooler') positionTower(asset, wrap, t, cold, rearUndo)
      if (k === 'cooler')
        for (const u of layout.swaps)
          if (u.owner === k && u.mount?.wires) {
            const clips = clipSet(u.mount)
            aux.push(clips)
            wrap.add(clips)
          }
      if (k === 'cooler' && swapped && cold?.swapMount?.wires) {
        const clips = clipSet(cold.swapMount)
        aux.push(clips)
        wrap.add(clips)
      }
      // Mounting bars and thumb nuts belong to the motherboard. Keep
      // them fixed while the heatsink turns or lifts off its cold plate.
      if (k === 'cooler' && cold?.fixedParts?.length) {
        wrap.updateMatrixWorld(true)
        const rails = new T.Group()
        for (const key of cold.fixedParts) {
          const part = asset.parts.get(key.toLowerCase())
          if (!part?.visible) continue
          const copy = part.clone(true)
          copy.matrix.copy(part.matrixWorld)
          copy.matrix.decompose(copy.position, copy.quaternion, copy.scale)
          copy.traverse((node) => {
            if (isInstancedMesh(node)) clones.push(node)
          })
          rails.add(copy)
          part.visible = false
          part.userData.psRemoved = true
        }
        if (rails.children.length) {
          rails.position.copy(place.center)
          mount(
            rails,
            k,
            place.center,
            layout.plan.board?.[0]?.shift || V(),
            new T.Box3().setFromObject(rails),
          )
        }
      }
      wrap.quaternion.copy(place.rot)
      if (place.scale) wrap.scale.copy(place.scale)
      wrap.position.copy(place.center)
      if (
        k === 'board' &&
        place.pressureTabs &&
        assets.cpu &&
        layout.plan.cpu?.[0]?.center &&
        layout.plan.cpu[0].rot
      ) {
        const tabs = pressureTabs(place.pressureTabs)
        const inverse = place.rot.clone().invert()
        tabs.position
          .copy(layout.plan.cpu[0].center)
          .sub(place.center)
          .applyQuaternion(inverse)
          .divide(wrap.scale)
        tabs.quaternion.copy(inverse).multiply(layout.plan.cpu[0].rot)
        wrap.add(tabs)
        aux.push(tabs)
      }
      if (k === 'cooler' && cold?.radiator && cold.contact && result.fit.case?.loop) {
        installLoop(asset, wrap, cold.radiator, result.fit.case.loop, rearUndo, cold.contact)
        pump = wrap
      }
      const mainCard = k === 'gpu' && (!place.assetKey || place.assetKey === 'gpu')
      if (mainCard && cardLoop) {
        installLoop(asset, wrap, result.v.gpu?.radiator, cardLoop, rearUndo, anchor.toArray())
        gpuPump = wrap
      }
      const plate = k === 'cooler' ? result.fit.case?.loop : mainCard ? result.fit.case?.gpuLoop : null
      if (plate?.fixture?.ok && enclosure) {
        const hardware = radiatorFasteners(plate.fixture)
        if (hardware) {
          aux.push(hardware)
          mount(hardware, k, V(), place.shift, new T.Box3().setFromObject(hardware))
          plates.push({
            id: plate.id,
            at: plate.at,
            count: plate.fixture.screws.length,
            slide: plate.fixture.slide,
          })
        }
      }
      if (asset.rotating) {
        const active = motorSet(wrap, motors, k === 'fan' ? place.rpmOffset : undefined)
        if (active) drives[k] = (drives[k] || 0) + active
        countMotors += active
      }
      const visibleOnly =
        k === 'support' ||
        selective ||
        k === 'cooler' ||
        k === 'fan' ||
        (k === 'gpu' && cardLoop) ||
        (k === 'chassis' && result.v.chassis?.activeProfile)
      const box = visibleOnly ? visibleBounds(wrap) : new T.Box3().setFromObject(wrap)
      const trays = trayMoves(wrap, place.trays)
      panelMoves.push(...trays)
      if ((k === 'chassis' || trays.length) && goal) {
        const moving = k === 'chassis' ? panelMoves : trays
        for (const m of moving) m.node.position.copy(m.origin).add(m.delta)
        if (visibleOnly) box.union(visibleBounds(wrap))
        else box.expandByObject(wrap)
        for (const m of moving) m.node.position.copy(m.origin)
      }
      if (k === 'cooler' && result.fit.useBackplate && asset.kit) {
        const holder = new T.Group()
        asset.kit.position.copy(anchor).negate()
        holder.add(asset.kit)
        // The backing plate remains keyed to the motherboard.
        holder.position.copy(place.center)
        mount(holder, k, place.center, V(0, 0, -140), new T.Box3().setFromObject(holder))
      }
      if (place.slot) wrap.userData.seat = place.slot
      if (['drive', 'second', 'bay', 'aic', 'gpu'].includes(k))
        storage.push({
          id: asset.p.id,
          role: k,
          slot: place.slot,
          position: place.location,
          bracket: typeof place.bracket === 'string' ? undefined : place.bracket?.id,
          ...(k === 'aic' ? { bare: !!place.bare, hidden: place.hide || [] } : {}),
          at: place.center.toArray(),
          trays: trays.length ? [...new Set(trays.map((t) => t.key))] : undefined,
        })
      if (mainCard && layout.plan.support?.length) {
        wrap.updateMatrixWorld(true)
        const brace = layout.plan.support[0]!
        const contact = supportContact(wrap, brace.center, result.v.support, result.fit.support)
        if (contact.ok) brace.lift = (brace.lift ?? 0) + contact.delta
        else {
          layout.plan.support.length = 0
          layout.standby.push(contact.reason)
        }
      }
      const role = place.host && isRole(place.host) ? place.host : k
      mount(wrap, role, place.center, place.shift, box)
      used.add(asset)
      roles.push(role)
      const device = installed.get(asset) || { role: k, count: 0 }
      if (!place.memoryBridge) device.count++
      installed.set(asset, device)
    }
    appliedFinishes = toFinish.map(([node, spec]) => instanceOptions(node, spec))
    const screenSpec = result.v.chassis?.pixelDisplay
    if (enclosure?.group && screenSpec && !result.unplaced.has('chassis')) {
      screenDriver.install(enclosure.group, screenSpec)
      screenDriver.set({ spec: screenSpec, program: state.lighting?.screenProgram })
      stats.screenMaterials = String(screenDriver.count)
    } else delete stats.screenMaterials
    const routed = waiting.length
      ? {}
      : route({
          result,
          layout,
          assets,
          config,
          hide,
          world,
          aux,
          pump,
          gpuPump,
          clones,
          onProgress: routeProgress(config),
        })
    // Fan headers are chosen while preparing the harness, after placement.
    if (board && result.v.board?.headers?.some((h) => h.hide?.length)) toggleParts(board, layout.hidden)
    if (routed.pending) {
      const token = installation
      routed.pending
        .then((available) => {
          if (available && !disposed && installation === token) rebuild()
        })
        .catch((err: unknown) => {
          if (!disposed && installation === token)
            callbacks.fail('管线计算失败，清单已保留。' + (err instanceof Error ? err.message : String(err)))
        })
    }
    globalThis.__partscopeLoad?.(
      'routes',
      waiting.length ? 'loading' : routed.pending ? 'pending' : 'finished',
    )
    installSwivels(assets, routed.hoses || [], rearUndo)
    applyFanTurns(world, mounts, rearUndo, routed.fanTurns, routed.holder, motors)
    wiring = routed.holder
    const hoses = [...(routed.hoses || []), ...(gpuHoses || [])],
      wires = routed.wires || []
    const seat = result.fit.case?.psu
    if (
      seat &&
      result.v.psu &&
      result.fit.case?.powerMount?.adapter &&
      layout.plan.psu?.[0] &&
      !hide.has('psu')
    ) {
      // A centred trial fit. Hole centres never certify thread engagement.
      const [inward, height, width] = map3(seat.axes, (axis) => V(...axis))
      const shape = adapterPlateShape(result.fit.case.powerMount.adapterSpec)
      const plate = new T.Mesh(
        new T.ExtrudeGeometry(shape, { depth: 1.5, bevelEnabled: false }),
        new T.MeshStandardMaterial({ color: 0x414952, metalness: 0.52, roughness: 0.55 }),
      )
      plate.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(width, height.negate(), inward))
      const at = V(...seat.center).addScaledVector(inward, -result.v.psu.size[0] / 2 - 1.5)
      plate.position.copy(at)
      aux.push(plate)
      mount(plate, 'psu', at, layout.plan.psu[0].shift, new T.Box3().setFromObject(plate))
    }
    const dims = layout.dims.filter((d) => !d.owner || !hide.has(d.owner))
    if (refs)
      for (const { id, center, rot, shift, size, frame, slot } of dims) {
        const accent = id === 'gpu' && !!result.v.chassis?.mounts
        if (!size || !center || !isRole(id)) continue
        const proxy = guide(size, !!frame, accent ? 0x06aaa7 : id === 'cooler' ? 0x81c9fd : 0x78b6bc, accent)
        if (rot) proxy.quaternion.copy(rot)
        proxy.position.copy(center)
        if (slot) proxy.userData.seat = slot
        aux.push(proxy)
        mount(proxy, id, center, shift, new T.Box3().setFromObject(proxy))
      }
    // The temporary radiator ruler remains an inspection overlay. It is not a
    // purchased item, a new pick target, or part of the exported component list.
    const probe = result.fit.case?.stack
    if (probe && !hide.has(probe.owner)) {
      function addVolume(region: Bounds | undefined, color: number, alert = false) {
        if (!region) return
        const box = new T.Box3(V(...region.min), V(...region.max)),
          at = box.getCenter(V())
        const node = guide(box.getSize(V()).toArray(), false, color)
        node.traverse((o) => {
          if (!isRenderable(o) || Array.isArray(o.material)) return
          o.material.toneMapped = false
          if (alert) {
            o.material.depthTest = false
            o.renderOrder = 22
            o.material.opacity = isMesh(o) ? 0.65 : 1
          } else if (isMesh(o)) o.material.opacity = 0.12
        })
        aux.push(node)
        mount(node, 'chassis', at, V(0, 0, 365), box)
      }
      addVolume(probe.box, 0xffc678)
      if (probe.spacer) addVolume(probe.bank, 0xddae72)
      if (!goal)
        for (const item of probe.hits) {
          if (item.clip?.point) {
            const pin = new T.Mesh(
              new T.SphereGeometry(2.8, 16, 12),
              new T.MeshBasicMaterial({
                color: item.flexible ? 0xffc678 : 0xff6449,
                transparent: true,
                toneMapped: false,
                depthTest: false,
                depthWrite: false,
              }),
            )
            pin.renderOrder = 25
            pin.position.set(...item.clip.point)
            aux.push(pin)
            world.add(pin)
          }
          if (!item.flexible) addVolume(item.clip, 0xff6449, true)
        }
    }
    if (brackets) {
      for (const m of mounts) if (m.id !== 'chassis') m.node.visible = false
      if (wiring) wiring.userData.isolated = true
    }
    slide()
    if (!sticky) fit()
    draw()
    const display = Array.from(new Set(roles))
    settled = !waiting.length
    bus.install([...installed.keys()].map((a) => a.light))
    bounce.install(mounts.filter((m) => m.id === 'fan' || assets[m.id]?.light).map((m) => m.node))
    if (settled) {
      world.updateMatrixWorld(true)
      batches = drawBatches(mounts, [...motors, ...panelMoves], {
        multi,
        vertices: compact ? 450000 : undefined,
      })
      stats.drawSavings = String(batches.saved)
      lenses.install(world)
      world.capture()
    }
    const devices = [...installed].map(([{ p, light, reduced }, { role, count }]) => {
      return {
        role,
        id: p.id,
        name: p.name,
        count,
        reduced,
        profile: light?.profile,
        summary: light?.summary,
        groups: light?.groups,
        basis: light?.basis,
        notes: light?.notes,
      }
    })
    const limits = brackets ? ['支架视图 · 临时隐藏板件和已装配件'] : [...layout.standby]
    if (result.fit.inspectClash) limits.push('干涉预览 · 下置风扇与竖卡重叠')
    if (probe && hide.has(probe.owner)) limits.push('侧排试尺随支架隐藏')
    if (!goal && result.fit.case?.fans.some((f) => hide.has(f.owner)) && !result.unplaced.has('fan'))
      limits.push('侧扇随支架隐藏')
    if (result.unplaced.size)
      limits.push([...result.unplaced].map((k) => (isRole(k) ? title[k] : k)).join('、') + ' 未装入')
    if (
      !waiting.length &&
      result.fit.rotors?.some((u) => !u.reason && !layout.swaps.includes(u) && !result.unplaced.has(u.owner))
    )
      limits.push('换扇位尚未就位，保留原装状态')
    if (bad.length) limits.push(bad.map((k) => title[k]).join('、') + ' 加载失败')
    const snapshot: AssemblyStatus = {
      hdr: illumination.hdr,
      config,
      memorySeats: layout.memorySeats,
      waiting,
      planned: Object.keys(requested).length,
      routing: !!routed.pending,
      error: routed.error,
      bad,
      display,
      devices,
      proxies: dims.map((d) => d.id),
      limits,
      panels,
      hidden: [...hide],
      caseProfile: result.v.chassis?.activeProfile?.id,
      caseEdition: result.v.chassis?.activeEdition?.id,
      fans,
      motors: countMotors,
      drives,
      storage,
      plates,
      loop: routed.hoses?.length ? (result.fit.case?.loop?.id ?? result.fit.case?.gpuLoop?.id) : undefined,
      wires,
      fanTurns: routed.fanTurns || [],
      fanLines: routed.fanLines || [],
      windows: routed.windows || [],
      xpanderAdvice: routed.xpanderAdvice,
      routingIssues: routed.routingIssues || [],
      screws:
        layout.plan.psu &&
        result.v.psu &&
        powerScrewDepth(
          result.fit.case?.powerMount?.adapter || result.fit.case?.powerMount?.estimatedFace
            ? undefined
            : result.v.chassis?.mounts?.psu?.fasteners,
          result.v.psu,
          assets.psu,
        ),
      hoses,
      mm: bounds.map((m) =>
        [m.id, ...m.box.getCenter(V()).toArray(), ...m.box.getSize(V()).toArray()].map((v) =>
          typeof v === 'number' ? +v.toFixed(2) : v,
        ),
      ),
    }
    // All files available does not mean that the GPU has drawn the last
    // component. Keep the controls live and acknowledge this exact layout
    // only after submitting its first complete render.
    if (settled && display.length) {
      awaitingDisplay = snapshot
      callbacks.status({ ...snapshot, rendering: true })
    } else callbacks.status(snapshot)
  }
  function sync(next: Evaluation, data: BuildConfig) {
    if (
      config?.chassis !== data.chassis ||
      config?.board !== data.board ||
      config?.caseProfile !== data.caseProfile
    )
      sticky = false
    if (view === 'mount' && config?.psuMount !== data.psuMount) sticky = false
    result = next
    config = data
    requested = {}
    measures = caseGauges(next)
    for (const [k, row] of Object.entries(next.rows)) {
      if (!row.product || next.unplaced.has(k)) continue
      if (
        !data.board &&
        !(k === 'drive' && next.fit.storage?.units.some((u) => u.role === 'drive' && u.place)) &&
        k !== 'psu' &&
        k !== 'fan' &&
        k !== 'chassis'
      )
        continue
      if (k === 'second' && next.fit.storage) continue
      if (k === 'fan' && (!data.chassis || next.fit.fanSet)) continue
      requested[k] = k === 'board' && next.fit.removeILM ? { ...row.product, removeILM: true } : row.product
    }
    for (const a of next.fit.storage?.adapters || [])
      if (a.place && a.spec?.row?.product && next.fit.case && !next.unplaced.has('chassis'))
        requested['bay@' + a.key] = a.spec.row.product
    for (const c of next.fit.expansion?.gpus || []) {
      const key = 'gpu@' + c.key
      if (c.place && c.row?.product && !next.unplaced.has('board') && !next.unplaced.has(key))
        requested[key] = c.row.product
    }
    for (const c of next.fit.expansion?.cards || [])
      if (c.place && c.row?.product && !next.unplaced.has('board')) requested['aic@' + c.key] = c.row.product
    for (const disk of next.fit.storage?.units || []) {
      if (
        disk.role === 'second' &&
        disk.row?.product &&
        ((disk.m2 && data.board && !next.unplaced.has('board')) || disk.place)
      )
        requested['disk@' + disk.key] = disk.row.product
    }
    for (const entry of next.fit.fanSet || []) {
      if (
        entry.blocked ||
        !entry.row?.product ||
        !next.fit.case?.fans.some((s) => s.id === entry.choice.slot)
      )
        continue
      requested['fan@' + entry.choice.slot] = entry.row.product
    }
    for (const u of next.fit.rotors || []) {
      if (u.reason || u.off || !requested[u.owner] || !u.row?.product) continue
      if (!u.site?.radiator || next.fit.case?.[u.owner === 'gpu' ? 'gpuLoop' : 'loop'])
        requested[u.assetKey] = u.row.product
    }
    pool.sync(Object.values(requested))
  }
  function resize() {
    const w = surface.clientWidth,
      h = surface.clientHeight
    visible = !!(w && h)
    if (!visible) {
      illumination.suspend()
      screenDriver.cancel()
      bus.suspend()
      return
    }
    illumination.viewport(w, h, host?.ratio || globalThis.devicePixelRatio, compact ? 'compact' : 'assembly')
    if (W === w && H === h) {
      draw()
      return
    }
    W = w
    H = h
    Object.assign(technical, {
      left: (-w * mm) / 2,
      right: (w * mm) / 2,
      top: (h * mm) / 2,
      bottom: (-h * mm) / 2,
    })
    technical.updateProjectionMatrix()
    photo.aspect = w / h
    photo.setFocalLength(focal)
    if (!sticky) fit()
    draw()
  }
  const visibility = () => {
    screenDriver.cancel()
    bus.suspend()
    if (page.hidden) illumination.suspend()
    else draw()
  }
  page.addEventListener('visibilitychange', visibility)
  const observer = host ? null : new ResizeObserver(resize)
  if ('nodeType' in canvas) observer?.observe(canvas)
  const manual = () => {
    sticky = true
  }
  // A pointer event is a new viewpoint. Defer the multi-frame accumulation
  // until the last drag or wheel event, including touch inertia.
  function changeCamera() {
    if (sticky) {
      cameraBusy = true
      clearTimeout(settleTimer)
      settleTimer = globalThis.setTimeout(() => {
        cameraBusy = false
        draw()
      }, 135)
    }
    draw()
  }
  controls.addEventListener('start', manual)
  controls.addEventListener('change', changeCamera)
  const clicked = (e: Event) => {
    if (!pointerSample(e)) return
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || e.button !== 0) return
    const rect = surface.getBoundingClientRect()
    caster.setFromCamera(
      new T.Vector2(((e.clientX - rect.left) / W) * 2 - 1, 1 - ((e.clientY - rect.top) / H) * 2),
      cam,
    )
    const hitRay = caster.ray.clone()
    hitRay.origin.divideScalar(mm)
    const hits: { role: HardwareRole; seat?: string; node: Object3D; dist: number; ref: boolean }[] = []
    for (const m of mounts) {
      if (
        (m.id === 'chassis' && aux.includes(m.node)) ||
        !hitRay.intersectsBox(m.box.clone().translate(m.displayShift.clone().multiplyScalar(fold)))
      )
        continue
      const nodes: Mesh[] = []
      if (batches) batches.pick(m.node, nodes)
      else
        m.node.traverseVisible((o) => {
          if (isMesh(o)) nodes.push(o)
        })
      const hit = caster.intersectObjects(nodes, false)[0]
      if (hit)
        hits.push({
          role: m.id,
          seat: m.node.userData.seat,
          node: hit.object,
          dist: hit.distance,
          ref: aux.includes(m.node),
        })
    }
    const first = hits.sort((a, b) => Number(a.ref) - Number(b.ref) || a.dist - b.dist)[0]
    if (first) {
      const tray =
        first.role === 'bay' &&
        first.seat &&
        result.fit.storage &&
        trayTarget(result.fit.storage, first.seat, first.node)
      if (tray) {
        selected = typeof tray === 'string' ? tray : tray.role
        callbacks.pick(tray)
        return
      }
      selected = first.role
      callbacks.pick(
        first.role === 'gpu' && first.seat && first.seat !== 'gpu'
          ? { role: 'gpu', key: first.seat }
          : (first.role === 'fan' || first.role === 'second') && first.seat
            ? { role: first.role, slot: first.seat }
            : first.role,
      )
    }
  }
  const start = (e: Event) => {
    if (!pointerSample(e)) return
    down = { x: e.clientX, y: e.clientY }
  }
  surface.addEventListener('pointerdown', start)
  surface.addEventListener('pointerup', clicked)
  const lost = (e: Event) => {
    e.preventDefault()
    callbacks.fail('图形上下文中断，清单仍可使用。')
  }
  canvas.addEventListener('webglcontextlost', lost)
  resize()
  return {
    sync,
    resize,
    lighting(next) {
      if (next.yaw !== state.yaw || state.photography.enabled !== next.photography.enabled) dirty = true
      state.photography = next.photography
      Object.assign(state, { ev: next.ev, yaw: next.yaw, lighting: next })
      if (screenDriver.count && result?.v.chassis?.pixelDisplay)
        screenDriver.set({ spec: result.v.chassis.pixelDisplay, program: next.screenProgram })
      bus.configure(next)
      draw()
    },
    view(name: string) {
      sticky = false
      fit(name)
    },
    focus(k = selected) {
      if (!bounds.some((m) => m.id === k)) return
      sticky = true
      fit(view, k)
    },
    measure(key: string) {
      ruler = key
      sticky = false
      fit()
      draw()
    },
    panels(mode: string) {
      panels = mode
      rebuild()
    },
    spin(on) {
      running = !!on
      draw()
    },
    explode(on) {
      goal = on ? 1 : 0
      sticky = false
      if (result?.fit.case) rebuild()
      if (host?.reduce ?? matchMedia('(prefers-reduced-motion: reduce)').matches) {
        fold = goal
        slide()
      }
      fit()
      draw()
    },
    refs(enabled: boolean) {
      refs = enabled
      sticky = false
      rebuild()
    },
    focal(value: number) {
      const next = focalLength(value, lensDefaults.assembly)
      if (next === focal) return
      if (cam === photo) {
        shiftLens(photo, controls, focal, next)
        photo.far = controls.maxDistance + 2
        photo.updateProjectionMatrix()
        stats.lens = next + 'mm'
        controls.update()
      } else photo.setFocalLength(next)
      focal = next
      draw()
    },
    zoom(ratio: number) {
      sticky = true
      if (cam === photo) {
        const axis = cam.position.clone().sub(controls.target)
        const distance = T.MathUtils.clamp(axis.length() / ratio, controls.minDistance, controls.maxDistance)
        cam.position.copy(controls.target).add(axis.setLength(distance))
        controls.update()
      } else cam.zoom = T.MathUtils.clamp(cam.zoom * ratio, controls.minZoom, controls.maxZoom)
      cam.updateProjectionMatrix()
      draw()
    },
    retry() {
      route.retry()
      pool.retry()
      sync(result, config)
    },
    dispose() {
      disposed = true
      awake()
      cancelAnimationFrame(frame)
      observer?.disconnect()
      page.removeEventListener('visibilitychange', visibility)
      surface.removeEventListener('pointerdown', start)
      surface.removeEventListener('pointerup', clicked)
      canvas.removeEventListener('webglcontextlost', lost)
      controls.removeEventListener('start', manual)
      controls.removeEventListener('change', changeCamera)
      clearTimeout(settleTimer)
      controls.dispose()
      empty()
      pool.dispose()
      route.dispose()
      lenses.dispose()
      illumination.dispose()
      r.dispose()
      r.forceContextLoss()
    },
  }
}
