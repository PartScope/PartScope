import { lensDefaults, focalLength, shiftLens } from '../lens.js'
import { modelBuffer } from '../remote.js'
import { bindCasePose } from './case-pose.js'
import { trayDrives } from './tray-drives.js'
import { surfaceOptions } from './finish-options.js'
import * as T from 'three'
import { orbitVertical, syncOrbitUp } from './orbit-frame.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { boardOptics, productOptics } from './product-optics.js'
import { explodeTimeline } from './motion-space.js'
import { preset } from './rgb-preset.js'
import { pixelDisplay } from './pixel-display.js'
import { lightRig } from './rgb.js'
import { surfaceLibrary } from './surface.js'
import { studio } from './studio.js'
import { hinge, shaftXY } from './linkage.js'

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const orientations = {
  front: V(0, 0, 1),
  back: V(0, 0, -1),
  side: V(0.01, -1, 0.02),
  angle: V(0.31, -0.68, 1),
  inside: V(0.03, -0.36, 1),
  clay: V(0.34, -0.72, 1),
  explode: V(0.55, -1, 0.74),
  detail: V(0.17, -0.36, 1),
}
export const modes = {
  front: '正面',
  back: '背面',
  side: '侧面',
  angle: '斜视',
  inside: '去盖',
  explode: '分解',
  clay: '去纹理',
  detail: '特写',
}
export const covers = ['spreader', 'guard', 'label']
// Display editions are derived from an assembly without invalidating its
// source hash. Never project a saved print onto a newer WIP frame.
export function withDisplay(model, display) {
  if (!model || !display || display.base !== model.hash) return model
  const { edition, receipt, finishes, print, lighting } = display
  return { ...model, edition, finishes, print, lighting, dimensions: { ...model.dimensions, receipt } }
}
function disposeMeshes(object) {
  const materials = new Set(),
    textures = new Set(),
    geometry = new Set()
  object?.traverse((o) => {
    if (o.geometry) geometry.add(o.geometry)
    for (const m of [].concat(o.material || [])) materials.add(m)
  })
  materials.forEach((m) => {
    for (const t of Object.values(m)) if (t?.isTexture) textures.add(t)
    m.dispose()
  })
  geometry.forEach((g) => g.dispose())
  textures.forEach((t) => {
    t.source?.data?.close?.()
    t.dispose()
  })
}
export function mountStage(host, source, data, onChange = () => {}, options = {}) {
  const { isUnify, isXtreme, exhibit } = boardOptics(data)
  const rearConnectors = /^(IO_(?:SHIELD|USB\d|AUDIO|KEYS)|LAN_USB|RJ45|PS2|USB_C[123]|HDMI|ANTENNA)$/
  const rig = lightRig()
  const screenDriver = pixelDisplay(() => render(false))
  function bindDisplay() {
    screenDriver.install(baseObject, state.pixelScreen?.spec)
    screenDriver.set(state.pixelScreen)
  }
  const surfaces = surfaceLibrary(1000)
  const hiddenUnderBoard = new Set([
    'ASM4242',
    'ASM1543',
    'RTS2151',
    'USB_COOLER',
    'REAR_BTB1',
    'USB_REG',
    'USB_VIDEO_RC',
    'ASM_RC',
    'USB_SWITCH_RC',
  ])
  const subPCB = new Set(['USB_BOARD', 'IO_USB1', 'IO_USB2', 'IO_USB3', 'RTS5420', 'IO_KEYS'])
  const remote = options.remote
  const renderer = new T.WebGLRenderer({
    ...(remote ? { canvas: remote.canvas } : {}),
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  })
  const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy())
  const frame = renderer.domElement,
    canvas = remote ? host : frame
  if (!remote) {
    canvas.className = 'studio3d'
    canvas.setAttribute('aria-label', '拖动旋转，滚轮缩放，点按选择零件')
    host.appendChild(canvas)
  }
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const camera = new T.PerspectiveCamera(31, 1, 0.00025, 8),
    scene = new T.Scene()
  let focal = lensDefaults.studio
  camera.filmGauge = 36
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = false
  controls.rotateSpeed = 0.64
  controls.zoomSpeed = 1.08
  controls.screenSpacePanning = true
  controls.mouseButtons = { LEFT: T.MOUSE.ROTATE, MIDDLE: T.MOUSE.DOLLY, RIGHT: T.MOUSE.PAN }
  const state = {
    ao: true,
    gi: true,
    rgb: true,
    ev: 0,
    paper: false,
    clay: false,
    yaw: 0,
    lighting: preset(data.lighting?.profile),
  }
  state.recipe = isXtreme ? 'prism' : 'gold'
  if (exhibit) renderer.toneMapping = T.NeutralToneMapping
  let closed = false,
    raf = 0,
    stationary = 0,
    shifting = false,
    loaded = false,
    ibl = null,
    awaiting = null
  let progress = 'loading',
    error = '',
    target = '',
    view = 'angle',
    amount = 0,
    baseObject,
    frameCount = 0,
    fitAgain = true
  // Catalog visibility survives camera presets and is independent of workshop mute.
  const omitted = new Set(),
    muted = new Set(),
    parts = new Map(data.components.map((x) => [x.id, x]))
  let pose = options.casePose || remote?.casePose,
    positionCase
  let motion = explodeTimeline(data),
    placedAmount = 0
  const items = new Map(),
    meshes = [],
    world = new T.Box3(),
    clay = new T.MeshStandardMaterial({ color: 0xa9b2b6, metalness: 0.04, roughness: 0.59 })
  const applyFinish = surfaceOptions(meshes)
  let { width, height, depth } = data.dimensions
  let maxDim = Math.max(width, height, depth, 1) * 0.001
  const cast = new T.Raycaster(),
    ndc = new T.Vector2()
  const accent = new T.Color(0xff8d38)
  let pickingStart
  let overlay = null,
    layout = null,
    transition = 0,
    hoverTimer = 0,
    optics = null
  let userYaw = 0
  let moving = null,
    position = 0
  let rotors = [],
    spinAt = 0
  // The glTF rotor nodes use their common shaft centre as the local origin.
  // Only a user-initiated slow demonstration drives the render loop.
  const shaft = V(0, 0, 1)
  function spin(now) {
    if (!rotors.length || awaiting || !host.clientWidth || !host.clientHeight) return false
    const dt = spinAt ? Math.max(0, Math.min(75, now - spinAt)) : 0
    spinAt = now
    for (const [node, rate, axis] of rotors) {
      node.rotateOnAxis(axis || shaft, dt * 0.001 * rate)
      node.updateMatrix()
    }
    return true
  }
  // All rotations are applied to the intact part, about the real hinge pin.
  // Retain the neutral transforms separately so reversing midway is stable.
  function straighten() {
    if (!moving) return
    for (const key in moving.tracks) {
      const m = items.get(key)
      if (!m?.beforeTurn) continue
      m.node.position.copy(m.beforeTurn)
      m.node.quaternion.copy(m.beforeQuaternion)
      m.node.updateMatrix()
      m.node.updateWorldMatrix(false, true)
      m.beforeTurn = null
    }
  }
  function articulate(linkage, value) {
    moving = linkage || null
    position = linkage ? value || 0 : 0
    if (!linkage || !position) return
    for (const [id, track] of Object.entries(linkage.tracks)) {
      const entry = items.get(id)
      if (!entry) continue
      const { node } = entry
      const [r, dx] = hinge(track, position)
      if (r === 0 && dx === 0) continue
      const [x, y, z] = track.pin
      const origin = V((x - width / 2) * 0.001, (height / 2 - y) * 0.001, z * 0.001)
      const [u, v] = shaftXY(track)
      const turn = new T.Quaternion().setFromAxisAngle(V(u, -v, 0), -r)
      const parent = node.parent.getWorldQuaternion(new T.Quaternion())
      const world = node.getWorldPosition(V()).sub(origin).applyQuaternion(turn).add(origin)
      world.x += dx * u * 0.001
      world.y -= dx * v * 0.001
      entry.beforeTurn = node.position.clone()
      entry.beforeQuaternion = node.quaternion.clone()
      node.position.copy(node.parent.worldToLocal(world))
      node.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent))
      node.updateMatrix()
      node.updateWorldMatrix(false, true)
    }
  }
  const follow = new T.Vector3()
  const projected = V(),
    shift = V()
  // An internal die may be covered for just part of the scrub. Test only
  // requested occluders. Keeping this ray separate leaves pointer picking intact.
  const probe = new T.Raycaster()
  const toward = V()
  const hits = []
  function behindLayer(point, owner, blockers) {
    toward.subVectors(point, camera.position)
    probe.far = toward.length() - 0.000005
    if (probe.far <= 0) return false
    probe.set(camera.position, toward.normalize())
    for (const { mesh, owner: other } of meshes) {
      if (!mesh.visible || other === owner || !blockers.has(other)) continue
      probe.intersectObject(mesh, false, hits)
      if (hits.length) {
        hits.length = 0
        return true
      }
    }
    return false
  }
  function refreshOverlay() {
    if (!overlay || !loaded || closed) return
    camera.updateMatrixWorld()
    if (remote) {
      const shifts = {}
      if (amount || placedAmount || layout?.offset)
        for (const [id, item] of items) {
          item.node.getWorldPosition(shift).sub(item.base)
          if (shift.lengthSq() > 1e-16) shifts[id] = shift.toArray()
        }
      const hidden = []
      for (const { id, origin: pt } of remote.covered) {
        projected.set((pt[0] - width * 0.5) * 0.001, (height * 0.5 - pt[1]) * 0.001, pt[2] * 0.001)
        if (shifts[id]) projected.add(shift.fromArray(shifts[id]))
        if (behindLayer(projected, id, remote.blockers)) hidden.push(id)
      }
      // One camera update replaces a round trip per label, bore or lane.
      return overlay({
        shifts,
        hidden,
        width,
        height,
        w: host.clientWidth,
        h: host.clientHeight,
        clip: remote.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements,
        world: camera.matrixWorld.elements,
        eye: camera.getWorldDirection(follow).multiplyScalar(-1).toArray(),
      })
    }
    overlay(
      (pt, id, blockers) => {
        projected.set((pt[0] - width * 0.5) * 0.001, (height * 0.5 - pt[1]) * 0.001, pt[2] * 0.001)
        const item = items.get(id)
        if (item && (amount || placedAmount || layout?.offset))
          projected.add(item.node.getWorldPosition(shift).sub(item.base))
        if (blockers?.size && behindLayer(projected, id, blockers)) return null
        projected.project(camera)
        if (!Number.isFinite(projected.x) || projected.z < -1 || projected.z > 1) return null
        return [(projected.x + 1) * host.clientWidth * 0.5, (1 - projected.y) * host.clientHeight * 0.5]
      },
      host.clientWidth,
      host.clientHeight,
      camera.getWorldDirection(follow).multiplyScalar(-1),
      camera.matrixWorld.elements,
    )
  }
  let disks,
    trayStatus,
    traySerial = 0
  const emit = () => {
    if (!closed)
      onChange({
        modelHash: data.hash,
        trayStatus,
        edition: data.edition,
        loaded,
        progress,
        ibl,
        view,
        target,
        amount,
        muted: [...muted],
        error,
        hdr: light.hdr,
        clay: state.clay,
        ev: state.ev,
        ao: state.ao,
        gi: state.gi,
        paper: state.paper,
        rgb: state.rgb,
        recipe: state.recipe,
        rendered: frameCount > 0,
      })
  }
  function settled() {
    frameCount++
    if (closed || !loaded || ibl === null) return
    if (progress !== 'ready') {
      progress = 'ready'
      emit()
    }
    if (awaiting) {
      const { ok, fail } = awaiting
      awaiting = null
      const out = remote ? new OffscreenCanvas(frame.width, frame.height) : document.createElement('canvas')
      out.width = frame.width
      out.height = frame.height
      const ctx = out.getContext('2d')
      ctx.fillStyle = exhibit ? '#2b2e32' : '#112534'
      ctx.fillRect(0, 0, out.width, out.height)
      ctx.drawImage(frame, 0, 0)
      if (target && view !== 'detail') {
        apply()
        render(false)
      }
      if (remote) {
        out.convertToBlob({ type: 'image/png' }).then(ok, fail)
        return
      }
      out.toBlob((blob) => {
        if (blob) ok(blob)
        else fail(Error('无法生成核对图'))
      }, 'image/png')
    }
  }
  const hasGoldEdge = () =>
    !!data.dimensions?.receipt?.gauges?.some((g) => g.type === 'm2-m' || g.type === 'm2-bm')
  let m2Edge = hasGoldEdge()
  const syncLighting = (enabled) => optics?.update(enabled, rig, state.recipe)
  const light = studio(
    renderer,
    scene,
    camera,
    state,
    {
      probe: remote?.probe,
      mm: true,
      exhibit,
      rig,
      m2Edge,
      get light() {
        return exhibit || data.lighting || data.skill?.emitting ? syncLighting : undefined
      },
      shadowRadius: Math.max(0.045, Math.min(0.46, maxDim * 1.16)),
      samples: 12,
      finished: settled,
    },
    (available) => {
      ibl = available
      emit()
      render(false)
    },
    0.001,
  )
  let primed = false,
    priming = false
  function render(interactive = false) {
    if (closed || !loaded || ibl === null) return
    if (!primed) {
      if (priming) return
      priming = true
      const resume = () => {
        primed = true
        priming = false
        if (!closed) render(false)
      }
      light.warm().then(resume, resume)
      return
    }
    cancelAnimationFrame(raf)
    clearTimeout(stationary)
    raf = requestAnimationFrame((now) => {
      if (closed) return
      const playing =
        rig.update(state.lighting, now, state.identify) &&
        !state.suspended &&
        state.rgb &&
        !state.clay &&
        !awaiting &&
        host.clientWidth &&
        host.clientHeight
      screenDriver.frame(!state.clay, !state.suspended && !!host.clientWidth && !!host.clientHeight)
      const spinning = spin(now) || playing
      const d = camera.position.distanceTo(controls.target)
      camera.near = Math.max(0.000025, d - maxDim * 1.35, d * 0.016)
      camera.far = Math.max(d + maxDim * 2.8, camera.near + 0.053)
      camera.updateProjectionMatrix()
      refreshOverlay()
      light.render(interactive || spinning)
      // The user can orbit after the first fully shaded frame. Capture still
      // waits for the complete stationary temporal accumulation in settled().
      if (progress !== 'ready') {
        progress = 'ready'
        emit()
      }
      if (!light.hdr) settled()
      if (
        !state.suspended &&
        (spinning || (rotors.length && !awaiting && host.clientWidth && host.clientHeight))
      )
        render(true)
      else if (interactive) stationary = setTimeout(() => render(false), 195)
    })
  }
  function framing() {
    const w = Math.max(1, host.clientWidth),
      h = Math.max(1, host.clientHeight)
    const [l, t, r, b] = layout?.padding ||
      options.frameInset?.(host, target, motion.staged && view === 'explode') || [0, 0, 0, 0]
    if (l || t || r || b) camera.setViewOffset(w, h, (r - l) * 0.5, (b - t) * 0.5, w, h)
    else if (camera.view?.enabled) camera.clearViewOffset()
    return [Math.max(0.15, 1 - (l + r) / w), Math.max(0.15, 1 - (t + b) / h)]
  }
  function resize() {
    if (closed) return
    const w = host.clientWidth,
      h = host.clientHeight
    if (w <= 1 || h <= 1) return
    const d = Math.min(
      3.25,
      Math.max(
        1.65,
        remote?.ratio ?? globalThis.devicePixelRatio,
        920 / Math.max(w, h),
        390 / Math.min(w, h),
      ),
      Math.sqrt(6300000 / (w * h)),
    )
    renderer.setPixelRatio(d)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.setFocalLength(focal)
    framing()
    camera.updateProjectionMatrix()
    if (loaded && fitAgain) compose(view === 'detail')
    render(true)
  }
  const obs = remote ? null : new ResizeObserver(resize)
  obs?.observe(host)
  function boundsOf(id) {
    world.makeEmpty()
    for (const { mesh, owner } of meshes) {
      if (!mesh.visible || (id && (Array.isArray(id) ? !id.includes(owner) : id !== owner))) continue
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
      world.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld))
    }
    return world.isEmpty() ? null : world.clone()
  }
  function compose(closeUp) {
    const ports = exhibit && (view === 'side' || (closeUp && rearConnectors.test(target)))
    const frame = layout?.frame || (ports && view === 'side' ? 'IO_SHIELD' : closeUp && target ? target : '')
    const box = (frame ? boundsOf(frame) : null) || boundsOf()
    if (!box || !loaded) return
    const direction = (orientations[view] || orientations.angle).clone()
    if (exhibit && view === 'angle') direction.set(-0.42, -0.6, 1)
    if (exhibit && view === 'inside') direction.set(0, -0.053, 1)
    if (exhibit && view === 'explode') direction.set(-0.6, -1, 0.62)
    if (ports) direction.set(-1, 0, view === 'side' ? 0 : 0.084)
    if (closeUp && parts.get(target)?.side === 'back') direction.z = -Math.abs(direction.z)
    if (
      data.skill?.category === 'chassis' &&
      !layout?.direction &&
      ['angle', 'inside', 'explode', 'clay'].includes(view)
    )
      direction.set(0.68, 0.39, 1)
    if (layout?.direction) direction.fromArray(layout.direction)
    direction.normalize()
    const center = box.getCenter(V()),
      size = box.getSize(V())
    camera.up.set(0, 1, 0)
    if (view === 'side' || ports) camera.up.set(0, 0, 1)
    if (layout?.up) camera.up.fromArray(layout.up)
    if (layout?.tilt) camera.up.applyAxisAngle(direction, layout.tilt)
    camera.up.normalize()
    if (V().crossVectors(camera.up, direction).lengthSq() < 1e-12)
      camera.up.set(0, Math.abs(direction.y) > 0.9 ? 0 : 1, Math.abs(direction.y) > 0.9 ? 1 : 0)
    const right = V().crossVectors(camera.up, direction).normalize(),
      up = V().crossVectors(direction, right).normalize()
    const tan = Math.tan(T.MathUtils.degToRad(camera.fov / 2))
    const [availX, availY] = framing()
    const tanX = tan * camera.aspect * availX,
      tanY = tan * availY
    let dist = 0
    if (exhibit || layout || data.skill) {
      const offset = layout?.center
      if (offset)
        center.set((offset[0] - width / 2) * 0.001, (height / 2 - offset[1]) * 0.001, offset[2] * 0.001)
      const fit =
        layout?.fit || (ports && !closeUp ? 1.087 : closeUp ? 1.72 : view === 'explode' ? 1.085 : 1.066)
      for (const [id, e] of items) {
        if (frame && (Array.isArray(frame) ? !frame.includes(id) : id !== frame)) continue
        if (!e.node.visible) continue
        const shape = e.caseBounds || parts.get(id),
          radius = V(...shape.size).multiplyScalar(0.0005)
        const cen = e.node.getWorldPosition(V()).sub(center)
        // The transfer GLB may have frozen transforms and an origin shared by
        // every part. Fit to the actual bounds plus the live exploded offset.
        if (e.rotates && frame) {
          // A stopped blade may no longer be at the home angle used in the BOM.
          // Use the same live geometry for the crop and the camera aim.
          const live = typeof frame === 'string' ? box : boundsOf(id)
          if (!live) continue
          live.getCenter(cen).sub(center)
          live.getSize(radius).multiplyScalar(0.5)
        } else if (data.atlas || data.skill)
          cen
            .sub(e.base)
            .add(
              V(shape.center[0] - width / 2, height / 2 - shape.center[1], shape.center[2]).multiplyScalar(
                0.001,
              ),
            )
        if (!frame && !e.on) continue
        for (const i of [-1, 1])
          for (const j of [-1, 1])
            for (const k of [-1, 1]) {
              const delta = V(i * radius.x, j * radius.y, k * radius.z).add(cen)
              const a = Math.abs(delta.dot(up)) / tanY,
                b = Math.abs(delta.dot(right)) / tanX
              dist = Math.max(
                dist,
                delta.dot(direction) + Math.max(a * (layout?.fitY || fit), b * (layout?.fitX || fit)),
              )
            }
      }
      if (layout?.width) dist = Math.max(dist, (layout.width * 0.0005) / tanX)
      if (layout?.fitHeight) dist = Math.max(dist, (layout.fitHeight * 0.0005) / tanY)
    } else {
      for (const i of [-1, 1])
        for (const j of [-1, 1])
          for (const k of [-1, 1]) {
            const p = V(i * size.x * 0.5, j * size.y * 0.5, k * size.z * 0.5)
            const fit = Math.max(Math.abs(p.dot(up)) / tanY, Math.abs(p.dot(right)) / tanX)
            dist = Math.max(
              dist,
              p.dot(direction) + fit * (ports && !closeUp ? 1.115 : closeUp ? 1.47 : 1.19),
            )
          }
    }
    dist = Math.max(dist, 0.004)
    controls.minDistance = 0.0008
    controls.maxDistance = Math.max(maxDim * 13, dist * 3)
    controls.target.copy(center)
    camera.position.copy(center).addScaledVector(direction, dist)
    camera.lookAt(center)
    camera.updateMatrixWorld()
    shifting = true
    syncOrbitUp(controls)
    controls.update()
    shifting = false
    fitAgain = !!layout || exhibit || !closeUp
  }
  function stopTravel() {
    cancelAnimationFrame(transition)
    transition = 0
  }
  function arrange(plan = {}) {
    // A measurement or a reset of M.2 length can arrive during a focus
    // move. In that case the current eye is an intermediate frame.
    const hold = plan.stay && !transition
    stopTravel()
    const travel =
      !plan.instant && loaded && !(remote?.reduce ?? matchMedia('(prefers-reduced-motion: reduce)').matches)
    const eye = camera.position.clone(),
      aim = controls.target.clone(),
      vertical = camera.up.clone()
    const old = position,
      link = plan.linkage || moving,
      goal = plan.joint || 0
    straighten()
    const from = placedAmount
    layout = plan
    if (plan.casePose) pose = plan.casePose
    view = layout.view || 'angle'
    target = layout.target || ''
    amount = layout.amount || 0
    state.clay = !!layout.clay
    if (layout.resetMuted) muted.clear()
    if (target) muted.delete(target)
    if (!loaded) return
    // A timed child may move even when its closed and open positions coincide.
    // Recover just the previous view offsets so a reversal starts at this frame.
    const timed = travel && motion.staged && from !== amount
    const previous =
      travel && !timed ? Array.from(items.values(), (e) => [e.node, e.node.position.clone()]) : []
    const offsets = timed ? new Map() : null
    if (offsets)
      for (const [id, e] of items) {
        const delta = displacement(id, e, from)
        offsets.set(id, e.node.getWorldPosition(V()).sub(e.base).sub(delta))
      }
    apply()
    if (!hold) compose(view === 'detail')
    else framing()
    emit()
    if (!travel) {
      render(false)
      return
    }
    const endAim = controls.target.clone(),
      endEye = camera.position.clone(),
      endUp = camera.up.clone()
    const startDir = eye.clone().sub(aim),
      endDir = endEye.clone().sub(endAim)
    const travelFocal = focal
    const d1 = startDir.length(),
      d2 = endDir.length()
    startDir.normalize()
    endDir.normalize()
    const rotation = new T.Quaternion().setFromUnitVectors(startDir, endDir),
      verticalAt = orbitVertical(startDir, endDir, vertical, endUp, rotation),
      q = new T.Quaternion()
    straighten()
    const moved = previous
      .filter(([node, a]) => !node.position.equals(a))
      .map(([node, a]) => [node, a, node.position.clone()])
    const begin = performance.now(),
      duration = plan.duration || (old !== goal ? Math.round(355 + 712 * Math.abs(goal - old)) : 480)
    const tick = (now) => {
      if (closed) return
      const t = Math.min(1, Math.max(0, (now - begin) / duration)),
        a = t * t * (3 - 2 * t)
      controls.target.lerpVectors(aim, endAim, a)
      const ray = startDir.clone().applyQuaternion(q.identity().slerp(rotation, a))
      camera.position
        .copy(controls.target)
        .addScaledVector(ray, (Math.exp(Math.log(d1) * (1 - a) + Math.log(d2) * a) * focal) / travelFocal)
      verticalAt(camera.up, ray, a)
      shifted()
      straighten()
      if (offsets) place(from + (amount - from) * a, offsets, a)
      for (const [node, start, end] of moved) {
        node.position.lerpVectors(start, end, a)
        node.updateMatrix()
        node.updateWorldMatrix(false, true)
      }
      if (link) articulate(link, old + (goal - old) * t)
      render(t < 1)
      if (t < 1) transition = requestAnimationFrame(tick)
      else {
        transition = 0
        apply()
        render(false)
      }
    }
    tick(begin)
  }
  function shifted() {
    camera.lookAt(controls.target)
    camera.updateMatrixWorld()
    shifting = true
    syncOrbitUp(controls)
    controls.update()
    shifting = false
  }
  function displacement(id, entry, progress) {
    const delta = V(...motion.at(id, progress)).multiplyScalar(0.001)
    return entry.caseTurn ? delta.applyQuaternion(entry.caseTurn) : delta
  }
  function place(progress, offsets, a = 1) {
    placedAmount = progress
    for (const [id, e] of items) {
      const pos = displacement(id, e, progress).add(e.base)
      const nudge = layout?.offset?.[id]
      if (nudge) pos.addScaledVector(V(nudge[0], -nudge[1], nudge[2]), 0.001 * a)
      if (offsets) pos.addScaledVector(offsets.get(id), 1 - a)
      e.node.position.copy(e.node.parent.worldToLocal(pos))
      e.node.updateMatrix()
      e.node.updateWorldMatrix(false, true)
    }
  }
  function apply() {
    if (!loaded) return
    straighten()
    if (pose) positionCase?.(pose)
    state.yaw =
      userYaw +
      (layout?.yaw ??
        (view === 'back' || (view === 'detail' && parts.get(target)?.side === 'back') ? 170 : 0))
    if (!transition || !motion.staged) place(amount)
    articulate(layout?.linkage, layout?.joint)
    applyVisibility()
  }
  function applyVisibility() {
    const internal = view === 'inside'
    for (const e of items.values()) e.on = false
    for (const q of meshes) {
      const p = parts.get(q.owner)
      const detail = view === 'detail' && target !== q.owner
      const cover = data.skill?.hide?.length
        ? data.skill.hide.includes(q.owner)
        : covers.includes(p?.kind) || (exhibit && q.owner?.startsWith('REAR_S'))
      const hidden = layout?.hidden
        ? layout.hidden.has(q.owner)
        : ((internal || detail) && cover) ||
          (isUnify && (internal || (detail && hiddenUnderBoard.has(target))) && subPCB.has(q.owner))
      const sample = q.mark?.partscopeMarkId === state.sample && !!state.sample
      const showMark =
        q.mark?.partscopeMark === 'sample' ? sample : q.mark?.partscopeMark === 'installed' ? !sample : true
      // Only a successfully attached drive can displace stock hardware.
      // Inspecting a removed part temporarily hides its conflicting drive.
      const alternate =
        (target !== q.owner && trayStatus?.displaced.includes(q.owner)) ||
        q.trayInstance?.displaced.includes(target) ||
        pose?.hidden.has(q.owner) ||
        (!pose?.alternatives.has(q.owner) &&
          !(layout?.insertOwners instanceof Set && layout.insertOwners.has(q.owner)) &&
          target !== q.owner &&
          data.skill?.defaultHidden?.includes(q.owner))
      const insert = data.brackets?.[layout?.plate]
      const display = q.mesh.userData.psPlate
        ? q.mesh.userData.psPlate === insert?.profile
        : !insert?.hide.includes(q.owner)
      q.mesh.visible =
        display && !omitted.has(q.owner) && !muted.has(q.owner) && !alternate && !hidden && showMark
      if (q.mesh.visible && items.has(q.owner)) items.get(q.owner).on = true
      const useHighlight = layout?.lit
        ? layout.lit.has(q.owner)
        : target && q.owner === target && view !== 'detail'
      q.mesh.material = state.clay ? clay : useHighlight && !awaiting ? q.highlight : q.original
    }
    scene.updateMatrixWorld(true)
  }
  function act(op, v) {
    if (closed || !loaded) return
    let reframe = false,
      closeUp = false
    if (['view', 'reset', 'focus', 'flip', 'restore'].includes(op)) {
      layout = null
      stopTravel()
    }
    switch (op) {
      case 'trayDrives':
        disks ??= trayDrives({
          base: remote?.base || location.href,
          items,
          draw: render,
          meshes,
          owners,
          changed: (status) => {
            if (closed) return
            trayStatus = { ...status, serial: ++traySerial }
            if (!transition) apply()
            else applyVisibility()
            emit()
            render()
          },
        })
        disks.reconcile(v)
        return
      case 'view':
        if (!Object.hasOwn(modes, v)) return
        view = v
        amount = view === 'explode' ? 1 : 0
        state.clay = view === 'clay'
        if (view === 'detail' && !target)
          target = isUnify
            ? 'AM5'
            : isXtreme
              ? 'LGA1851'
              : data.components.find((p) => p.hotspot && p.kind === 'ic')?.id ||
                data.components.find((p) => p.hotspot)?.id ||
                ''
        if (view !== 'detail') target = ''
        muted.clear()
        reframe = true
        closeUp = view === 'detail'
        break
      case 'select':
        target = parts.has(v) ? v : ''
        if (target) muted.delete(target)
        break
      case 'focus':
        if (!parts.has(v)) return
        target = v
        view = 'detail'
        muted.delete(v)
        state.clay = false
        reframe = true
        closeUp = true
        break
      case 'reset':
        view = 'angle'
        amount = 0
        target = ''
        muted.clear()
        Object.assign(state, { clay: false, ev: 0, ao: true, gi: true, paper: false })
        reframe = true
        break
      case 'flip':
        return act('view', view === 'back' ? 'front' : 'back')
      case 'hiddenParts':
        omitted.clear()
        for (const id of v) if (parts.has(id)) omitted.add(id)
        break
      case 'mute':
        if (muted.has(v)) muted.delete(v)
        else if (meshes.some((m) => m.owner !== v && m.mesh.visible)) muted.add(v)
        if (muted.has(target)) target = ''
        break
      case 'restore':
        muted.clear()
        target = ''
        if (view === 'inside' || view === 'detail') {
          view = 'angle'
          reframe = true
        }
        break
      case 'explode':
        if (motion.staged) stopTravel()
        amount = Math.min(1, Math.max(0, +v || 0))
        reframe = fitAgain
        break
      case 'orbit': {
        stopTravel()
        const dir = camera.position.clone().sub(controls.target)
        const axis = v[0]
          ? camera.up.clone().normalize()
          : V().setFromMatrixColumn(camera.matrixWorld, 0).normalize()
        dir.applyAxisAngle(axis, v[0] || v[1] || 0)
        camera.position.copy(controls.target).add(dir)
        fitAgain = false
        shifted()
        break
      }
      case 'finish':
        applyFinish(v)
        render(false)
        return
      case 'impellers': {
        const ids = Array.isArray(v) ? v : v?.ids || []
        const factor = Number.isFinite(v?.scale) ? Math.max(0, Math.min(1, v.scale)) : 1
        rotors = ids
          .filter((k) => items.has(k) && (parts.get(k)?.kind === 'rotor' || data.spin?.includes(k)))
          .map((k) => {
            const rotor = items.get(k)
            return [
              rotor.node,
              (rotor.spinSign === 1 ? 1 : -1) * 1.38 * factor * (rotor.relativeRate || 1),
              rotor.axis,
            ]
          })
        spinAt = 0
        render(false)
        return
      }
      case 'lighting': {
        for (const k of [
          'clay',
          'ao',
          'gi',
          'paper',
          'rgb',
          'ev',
          'recipe',
          'lighting',
          'pixelScreen',
          'identify',
          'suspended',
          'sample',
        ])
          if (v[k] !== undefined) state[k] = v[k]
        if (state.suspended) screenDriver.cancel()
        else if (v.pixelScreen !== undefined && baseObject) bindDisplay()
        userYaw = +v.yaw || 0
        break
      }
      case 'yaw':
        userYaw = +v || 0
        break
      case 'sample':
        state.sample = v || null
        break
      case 'focal': {
        const next = focalLength(v, lensDefaults.studio)
        if (next !== focal) {
          shiftLens(camera, controls, focal, next)
          focal = next
          render(true)
        }
        return
      }
      case 'zoom': {
        camera.position.sub(controls.target).multiplyScalar(v).add(controls.target)
        fitAgain = false
        controls.update()
        break
      }
      case 'clay':
      case 'ao':
      case 'gi':
      case 'paper':
      case 'rgb':
        state[op] = !!v
        break
      case 'recipe':
        state.rgb = true
        state.recipe = v
        break
      case 'ev':
        state.ev = +v
        break
      default:
        return
    }
    apply()
    if (reframe) compose(closeUp)
    emit()
    render(op === 'explode' || op === 'ev' || op === 'zoom')
  }
  function rayHit(event) {
    const r = canvas.getBoundingClientRect()
    ndc.set((2 * (event.clientX - r.left)) / r.width - 1, 1 - (2 * (event.clientY - r.top)) / r.height)
    cast.setFromCamera(ndc, camera)
    const hit = cast.intersectObjects(
      meshes.filter((q) => q.mesh.visible).map((q) => q.mesh),
      false,
    )[0]
    const id = hit ? owners.get(hit.object) : ''
    return { id, point: hit?.point, clientX: event.clientX, clientY: event.clientY, buttons: event.buttons }
  }
  function click(event) {
    if (
      !pickingStart ||
      event.button !== 0 ||
      Math.hypot(event.clientX - pickingStart.x, event.clientY - pickingStart.y) > 4
    )
      return
    const picked = rayHit(event),
      id = picked.id
    if (options.pick) return options.pick(picked)
    if (id && parts.get(id)?.hotspot !== false) act('select', id)
    else act('select', '')
  }
  const owners = new WeakMap()
  controls.addEventListener('change', () => {
    if (!shifting) {
      fitAgain = false
      render(true)
    }
  })
  const settleTravel = () => {
    if (transition) {
      stopTravel()
      apply()
      render(false)
    }
  }
  canvas.addEventListener('wheel', settleTravel, { passive: true, capture: true })
  canvas.addEventListener('pointerdown', (ev) => {
    settleTravel()
    pickingStart = { x: ev.clientX, y: ev.clientY }
  })
  canvas.addEventListener('pointerup', click)
  if (!options.pick)
    canvas.addEventListener('dblclick', () => {
      if (target) act('focus', target)
    })
  const unhover = () => {
    clearTimeout(hoverTimer)
    options.hover?.(null)
  }
  canvas.addEventListener('pointerleave', unhover)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  if (options.hover)
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || !loaded || transition) return
      clearTimeout(hoverTimer)
      hoverTimer = setTimeout(
        () => {
          if (!closed && !transition) options.hover(rayHit(e))
        },
        e.buttons ? 97 : 52,
      )
    })
  frame.addEventListener('webglcontextlost', () => {
    if (!closed) {
      error = '图形上下文丢失，请重新打开模型'
      emit()
    }
  })
  resize()
  const clearScene = () => {
    disks?.close()
    disks = null
    trayStatus = null
    applyFinish(null)
    screenDriver.clear()
    if (baseObject) scene.remove(baseObject)
    optics?.dispose()
    optics = null
    for (const q of meshes) {
      q.mesh.material = q.original
      ;[].concat(q.highlight).forEach((m) => m.dispose())
    }
    state.sample = null
    rotors = []
    spinAt = 0
    pickingStart = null
    positionCase = null
    items.clear()
    meshes.length = 0
    disposeMeshes(baseObject)
    baseObject = null
  }
  let serial = 0,
    request
  function abortPending() {
    serial++
    request?.abort()
    request = null
  }
  async function replace(src, record, first = false) {
    if (closed) return false
    abortPending()
    const n = serial,
      controller = new AbortController()
    request = controller
    let gltf
    try {
      const bytes = await modelBuffer(src, controller.signal)
      if (closed || n !== serial) return false
      const layer = record.ioLayer
      gltf = await new GLTFLoader().parseAsync(bytes, '')
      for (const alt of Object.values(record.brackets || {})) {
        if (n !== serial || closed) break
        const extraBytes = await modelBuffer(
          remote ? new URL(alt.url, remote.base) : alt.url,
          controller.signal,
        )
        const extra = await new GLTFLoader().parseAsync(extraBytes, '')
        let mount
        gltf.scene.traverse((node) => {
          if ((node.userData.partscopeId || node.name) === alt.replaces) mount = node
        })
        if (!mount) {
          disposeMeshes(extra.scene)
          throw Error('挡片安装基准丢失')
        }
        // The insert was authored in the complete assembly's reference frame.
        // Inherit all exploded and manual displacements of the original part.
        extra.scene.traverse((node) => {
          if (node.isMesh) node.userData.psPlate = alt.profile
        })
        mount.attach(extra.scene)
      }
      if (layer && n === serial && !closed) {
        const buffer = await modelBuffer(
          remote ? new URL(layer.url, remote.base) : layer.url,
          controller.signal,
        )
        if (closed || n !== serial) {
          disposeMeshes(gltf.scene)
          return false
        }
        const extra = await new GLTFLoader().parseAsync(buffer, '')
        extra.scene.traverse((node) => {
          if (node.isMesh) node.userData.ioPrimitive = extra.parser.associations.get(node)?.primitives ?? 0
        })
        gltf.scene.add(...extra.scene.children.slice())
      }
    } catch (e) {
      if (gltf) disposeMeshes(gltf.scene)
      if (closed || n !== serial) return false
      throw e
    } finally {
      if (request === controller) request = null
    }
    if (closed || n !== serial) {
      disposeMeshes(gltf.scene)
      return false
    }
    const keep = loaded && !first
    if (!first) {
      stopTravel()
      parts.clear()
      rotors = []
      spinAt = 0
      for (const item of record.components) parts.set(item.id, item)
      clearScene()
      if (data.lighting?.profile !== record.lighting?.profile)
        state.lighting = preset(record.lighting?.profile)
      data = record
      motion = explodeTimeline(record)
      m2Edge = hasGoldEdge()
      light.goldCards(m2Edge)
      width = record.dimensions.width
      height = record.dimensions.height
      depth = record.dimensions.depth
      maxDim = Math.max(width, height, depth, 1) * 0.001
    }
    optics = productOptics({ data, surfaces, gltf, parts, aniso, m2Edge })
    baseObject = gltf.scene
    scene.add(baseObject)
    scene.updateMatrixWorld(true)

    function walk(o, owner, stockModel) {
      stockModel = o.userData.stockModel || stockModel
      const key =
        o.userData.partscopeId ||
        gltf.parser.json.nodes?.[gltf.parser.associations.get(o)?.nodes]?.name ||
        o.name
      if (parts.has(key)) {
        owner = key
        items.set(key, { node: o, base: o.getWorldPosition(V()) })
      }
      if (o.isMesh) {
        owners.set(o, owner)
        optics.bind(o, owner, stockModel)
        const make = (m) => {
          const h = m.clone()
          h.onBeforeCompile = m.onBeforeCompile
          h.customProgramCacheKey = m.customProgramCacheKey
          if (h.emissive) {
            h.emissive.copy(accent)
            h.emissiveIntensity = 0.29
          }
          return h
        }
        const highlight = Array.isArray(o.material) ? o.material.map(make) : make(o.material)
        meshes.push({
          mesh: o,
          owner,
          original: o.material,
          highlight,
          mark: data.skill ? o.material.userData : undefined,
        })
      }
      o.children.forEach((c) => walk(c, owner, stockModel))
    }
    walk(baseObject, '')
    // Stock centres follow the exact bounding box. An odd number of blades
    // offsets that box from the mechanical shaft by a fraction of a mm.
    // Hold the original node in place and orbit it about the assembly origin.
    for (const id of data.spin || []) {
      const e = items.get(id)
      if (!e) continue
      const pivot = new T.Group()
      pivot.name = 'shaft.' + id
      const hub = data.rotors?.find((r) => r.ids.includes(id))
      const xy = data.shafts?.[id]
      if (hub) {
        pivot.position.fromArray(hub.center).multiplyScalar(0.001)
        e.axis = V(...hub.axis).normalize()
        const reference = data.rotors.find((r) => r.rpm)?.rpm
        if (reference && hub.rpm) e.relativeRate = Math.min(3, hub.rpm / reference)
      } else if (xy) pivot.position.set((xy[0] - width / 2) * 0.001, (height / 2 - xy[1]) * 0.001, 0)
      baseObject.add(pivot)
      // Preserve the signed design direction before wrapping on the shaft.
      e.rotates = true
      e.spinSign = hub?.sign ?? e.node.userData.partscopeSpinSign
      pivot.attach(e.node)
      e.node = pivot
      e.base = pivot.getWorldPosition(V())
    }
    if (pose) positionCase = bindCasePose(items)
    if (!parts.has(target)) target = ''
    optics.prime(state.rgb, state.recipe)
    bindDisplay()
    loaded = true
    progress = 'render'
    error = ''
    apply()
    if (!keep) {
      resize()
      compose(view === 'detail')
    } else camera.updateMatrixWorld()
    emit()
    render(false)
    return true
  }
  replace(source, data, true).catch((e) => {
    if (closed) return
    error = '模型无法显示。' + (e.message || '请检查本地资源')
    emit()
  })
  function capture() {
    if (closed || !loaded || ibl === null) return Promise.reject(Error('请等待模型及环境光加载完成'))
    if (awaiting) return Promise.reject(Error('已经在输出画面'))
    return new Promise((ok, fail) => {
      awaiting = { ok, fail }
      apply()
      render(false)
    })
  }
  return {
    act,
    capture,
    resize,
    arrange,
    replace,
    cancelPending() {
      if (loaded) abortPending()
    },
    pose: () => ({
      eye: camera.position.toArray(),
      aim: controls.target.toArray(),
      up: camera.up.toArray(),
      target,
      view,
    }),
    overlay(fn) {
      overlay = fn
      refreshOverlay()
    },
    close() {
      if (closed) return
      closed = true
      abortPending()
      overlay = null
      awaiting?.fail(Error('视图已关闭'))
      awaiting = null
      stopTravel()
      cancelAnimationFrame(raf)
      clearTimeout(stationary)
      clearTimeout(hoverTimer)
      obs?.disconnect()
      controls.dispose()
      light.dispose()
      clearScene()
      surfaces.dispose()
      parts.clear()
      clay.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      if (!remote) canvas.remove()
    },
  }
}
