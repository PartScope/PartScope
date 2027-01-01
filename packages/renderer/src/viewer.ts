import type { Pair, Triple } from '@partscope/fit/types'
import type {
  ClassicPick,
  ClassicProduct,
  ClassicRemote,
  ClassicState,
  ClassicTransform,
  ClassicView,
} from './classic-types.ts'
import type { Casting } from './resources.ts'
import type { StudioSettings } from './studio/types.ts'
import type { RecipeSettings } from './recipes/types.ts'
import type { WebGLRenderer, Vector3 } from 'three'
import type { Input } from './studio/input-worker.ts'
import { lensDefaults, focalLength } from './lens.ts'
import { reservePartLights } from './studio/part-lights.ts'
import { lightRig } from './studio/rgb.ts'
import { siteForRay } from './chip-sites.ts'
import { classicLabels, navigationKey } from './studio/labels.ts'
import * as T from 'three'
import { studio } from './lighting.ts'
import { finishModel } from './finish.ts'
import { geometry } from './scene.ts'
import { pinGroups, hiddenLabels } from './part-visibility.ts'
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const vec = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
interface ViewerControls {
  showDie?: (count: number) => void
  showDeck?: (count: number) => void
}
interface Motion {
  lift?: number
  dx?: number
  dy?: number
  showFor?: number[]
  inspectOnly?: number
  target?: number
  bus?: string
  shift?: Pair
  shiftSection?: number
  spin?: { x: number; y: number; dir: number }
  fbga?: { angle: number; origin: Triple; back?: boolean }
}
interface Drag {
  x: number
  y: number
  pan?: boolean
  moved: boolean
}
type InputSurface = Pick<HTMLCanvasElement, 'clientWidth' | 'clientHeight' | 'setPointerCapture'> &
  Partial<
    Pick<
      HTMLCanvasElement,
      | 'classList'
      | 'onpointerdown'
      | 'onpointermove'
      | 'onpointerup'
      | 'onpointercancel'
      | 'onpointerleave'
      | 'oncontextmenu'
      | 'onwheel'
      | 'onkeydown'
    >
  > & {
    getBoundingClientRect: () => Pick<DOMRect, 'left' | 'top'>
  }
const motion = (object: T.Object3D): Motion => object.userData
const textured = (m: T.Material) => 'map' in m && !!m.map
export function mountView(
  root: Input | HTMLElement,
  product: ClassicProduct,
  state: ClassicState,
  onPick: ClassicPick,
  onHover: (index: number) => void,
  partsKit: typeof import('./recipes/index.ts'),
  casting: Casting | undefined,
  firstFrame: (() => void) | null,
  remote?: ClassicRemote,
):
  | (ClassicView & {
      visibilityGroups: number[][]
      resize: () => void
      refreshOptics: NonNullable<ClassicView['refreshOptics']>
    })
  | null {
  const reduced = remote ? { matches: remote.reduce } : matchMedia('(prefers-reduced-motion: reduce)')
  const host = 'querySelector' in root ? root : null
  const element = host?.querySelector('canvas')
  const target = remote?.canvas ?? element
  const surface: InputSurface | undefined | null = 'querySelector' in root ? element : root
  const paintLabels = remote?.paint ?? (host && classicLabels(host, state))
  if (!target || !surface || !paintLabels) return null
  const canvas = surface,
    drawLabels = paintLabels
  const tipHeight = () =>
    (remote ? remote.tipHeight : host?.querySelector<HTMLElement>('.tip')?.offsetHeight) || 110
  const scene = new T.Scene()
  let renderer: WebGLRenderer
  try {
    renderer = new T.WebGLRenderer({
      canvas: target,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    })
  } catch {
    return null
  }
  const camera = new T.PerspectiveCamera(26, 1, 0.05, 8)
  camera.filmGauge = 36
  renderer.setClearColor(0, 0)
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.NeutralToneMapping
  renderer.toneMappingExposure = 1.14
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  let closed = false,
    raf = 0,
    w = 0,
    h = 0,
    baseDist: number,
    expl = state.explode ? 1 : 0,
    last = 0
  let model: ReturnType<typeof geometry>
  try {
    model = geometry(
      product,
      schedule,
      { casting: casting?.cuts, standard: casting?.stock, ...remote?.options },
      partsKit,
    )
  } catch (e) {
    renderer.dispose()
    renderer.forceContextLoss()
    throw e
  }
  const { group, parts, pins, W, H, dispose } = model
  const settings: RecipeSettings & StudioSettings & ViewerControls = model.settings
  const visibilityGroups = pinGroups(pins),
    omitted = new Set<T.Group>()
  let previousHidden: number[] | undefined,
    hidden = new Set<number>()
  if (remote) {
    settings.probe = remote.probe
    settings.save = remote.save
  }
  let edgeCenter: Vector3 | null = null
  const rig = (settings.rig = lightRig())
  const kind = product.kind || 'cpu'
  const cover = kind === 'cpu' ? 1 : kind === 'fan' ? 0 : kind === 'gpu' ? 3 : -1
  const exposed = settings.uncover || pins[cover]?.detail?.hide
  settings.shadowRadius = Math.max(0.042, W * 0.00098)
  const surfaces = finishModel(model, undefined)
  // Recipes use millimetres. Scene units are metres.
  const dims: [number, number] = [0.001, 0.001]
  const unitsPerMetre = 1 / dims[0],
    world = new T.Group()
  group.scale.set(1, dims[1] / dims[0], 1)
  world.scale.setScalar(dims[0])
  world.add(group)
  scene.add(world)
  group.traverse((o) => {
    if (o instanceof T.PointLight) {
      o.distance *= dims[0]
      o.intensity *= dims[0] ** 2
    }
  })
  settings.syncLights = reservePartLights(scene, group)
  let illuminated = false
  const lighting = studio(
    renderer,
    scene,
    camera,
    state,
    settings,
    () => {
      const resume = () => {
        if (!closed) {
          illuminated = true
          schedule()
        }
      }
      lighting.warm().then(resume, resume)
    },
    dims[0],
  )
  const catcher = new T.Mesh(
    new T.PlaneGeometry(3, 3),
    new T.ShadowMaterial({ opacity: 0.47, side: T.DoubleSide }),
  )
  catcher.receiveShadow = true
  scene.add(catcher)
  const limits = parts.map((p) => new T.Box3().setFromObject(p))
  function ground() {
    catcher.visible = state.paper && lighting.hdr
    if (!catcher.visible) return
    const normal = vec(0, 0, 1).applyQuaternion(group.quaternion)
    const front = normal.z > 0
    const zs = parts
      .filter((p) => p.visible)
      .map((p) => {
        const b = limits[parts.indexOf(p)]
        return p.position.z + (b ? (front ? b.min.z : b.max.z) : 0)
      })
    const z = front ? Math.min(...zs) - 3 : Math.max(...zs) + 3
    catcher.position.copy(group.position).addScaledVector(normal, z).multiplyScalar(dims[0])
    catcher.quaternion.copy(group.quaternion)
    const incidence = lighting.incidence(normal) * (front ? 1 : -1)
    catcher.material.opacity =
      (0.48 - 0.18 * expl) *
      T.MathUtils.smoothstep(Math.abs(normal.z), 0.17, 0.55) *
      T.MathUtils.smoothstep(incidence, 0.05, 0.64)
    if (Math.abs(normal.z) < 0.17) catcher.visible = false
  }
  let focal: number = lensDefaults.atlas,
    filmTan = 1
  let lastSite: ClassicState['site'] = null,
    siteCenter: Vector3 | null = null,
    siteOwner: T.Group | undefined,
    readingAngle = 0,
    bracket: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial> | undefined
  function locatePackage(site: ClassicState['site']) {
    if (bracket) bracket.visible = false
    siteCenter = null
    siteOwner = undefined
    if (!site) return
    const actual = settings.placements?.find(
      (v) =>
        v.kind === (site.role === 'vacancy' ? 'unfitted' : 'bga') &&
        v.back === site.back &&
        Math.abs(v.x - site.x) < 0.021 &&
        Math.abs(v.y - site.y) < 0.021,
    )
    const sign = site.back ? -1 : 1
    siteOwner = parts.find((part) => part.name === actual?.part)
    readingAngle =
      actual && 'readingAngle' in actual && typeof actual.readingAngle === 'number' ? actual.readingAngle : 0
    const z = actual && 'top' in actual && typeof actual.top === 'number' ? actual.top : sign * 1.68
    siteCenter = vec((actual?.x ?? site.x) - W / 2, H / 2 - (actual?.y ?? site.y), z)
    // Native WebGL line width is often fixed to one framebuffer pixel,
    // which vanishes at high DPR. Use a two-tone mesh in board coordinates.
    const v: number[] = [],
      colors: number[] = []
    const X = site.w / 2 + 0.219,
      Y = site.h / 2 + 0.219,
      t = Math.min(0.183, Math.min(X, Y) * 0.037)
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        for (const edge of [1, 0]) {
          const shade = new T.Color(edge ? 0x062728 : 0x67ffe0),
            r = t * (edge ? 0.91 : 0.48)
          const z = (edge ? 0 : 0.008) * sign
          function bar(u: number, a: number, j: number, b: number) {
            for (const [m, n] of [
              [u, a],
              [j, a],
              [j, b],
              [u, a],
              [j, b],
              [u, b],
            ] as const) {
              v.push(x * m, y * n, z)
              colors.push(shade.r, shade.g, shade.b)
            }
          }
          bar(X * 0.657 - edge * t * 0.49, Y - r, X + r, Y + r)
          bar(X - r, Y * 0.708 - edge * t * 0.49, X + r, Y - r)
        }
      }
    const frame = new T.BufferGeometry()
    frame.setAttribute('position', new T.Float32BufferAttribute(v, 3))
    frame.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    if (!bracket) {
      bracket = new T.Mesh(
        frame,
        new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, toneMapped: false }),
      )
      bracket.raycast = () => {}
      bracket.name = 'package-locator'
      bracket.renderOrder = 14
      group.add(bracket)
    } else {
      bracket.geometry.dispose()
      bracket.geometry = frame
    }
    bracket.rotation.z = (-site.angle * Math.PI) / 180
    bracket.visible = true
  }
  let lastVram: string | undefined = ''
  let anchor = -1,
    paint: ReturnType<typeof setTimeout> | undefined,
    lastFocus = -2,
    clayMode = false,
    lastScreen: string | undefined = '',
    fitAgain = false
  const clay = new T.MeshStandardMaterial({ color: 0x9ba3a9, metalness: 0.5, roughness: 0.52 })
  const projected: { m: T.Mesh; original: T.Material | T.Material[] }[] = []
  group.traverse((m) => {
    if (!(m instanceof T.Mesh)) return
    const original: T.Material | T.Material[] = m.material
    if ([original].flat().some(textured)) projected.push({ m, original })
  })
  function materials() {
    if (clayMode === state.clay) return
    clayMode = state.clay
    for (const { m, original } of projected) {
      if (m.geometry.type === 'PlaneGeometry') {
        m.visible = !clayMode
        continue
      }
      m.material = !clayMode
        ? original
        : Array.isArray(original)
          ? original.map((v) => (textured(v) ? clay : v))
          : clay
    }
  }
  state.hdr = lighting.hdr
  const ray = new T.Raycaster()
  const homes: Record<string, Triple> = {
    cpu: [-0.43, -0.22, -0.26],
    fan: [-0.45, 0.22, -0.25],
    gpu: [-0.38, -0.22, -0.105],
  }
  const home = (): Triple => product.home || homes[kind] || [-0.81, 0.08, -0.49]
  const fits: Record<string, ClassicProduct['fit']> = {
    cpu: [51, 49, 58, 66, 12],
    gpu: [409, 210, 430, 349, 22],
    fan: [167, 158, 182, 212, 12],
  }
  const [fitX, fitY, spreadX, spreadY, liftCentre] = product.fit || fits[kind] || [W, H, W, H, 0]
  let spinAngle = 0
  const mmScale = (a: number, b: number, detail = false) =>
    Math.min(
      (w - Math.min(w * 0.09, 80)) / a,
      Math.max(100, h - (detail ? tipHeight() + 102 : Math.min(141, h * 0.28))) / b,
    )
  const [initX, initY, initZ] = home()
  let [rx, ry, rz, zoom, panX, panY] = state.transform || [initX, initY, initZ, 1, 0, 0],
    targetZoom = zoom
  const pos = (): ClassicTransform => [rx, ry, rz, zoom, panX, panY]
  function schedule() {
    if (!closed && !raf) raf = requestAnimationFrame(render)
  }
  function size() {
    if (state.diagram || (w === canvas.clientWidth && h === canvas.clientHeight)) return
    w = canvas.clientWidth
    h = canvas.clientHeight
    if (!w || !h) return
    renderer.setPixelRatio(
      Math.min(
        2.25,
        Math.max(1.85, remote?.ratio ?? globalThis.devicePixelRatio),
        Math.sqrt(7200000 / (w * h)),
      ),
    )
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    focal = focalLength(state.focal, lensDefaults.atlas)
    camera.setFocalLength(focal)
    filmTan = Math.tan(T.MathUtils.degToRad(camera.fov * 0.5))
    const scale = mmScale(fitX, fitY)
    baseDist = h / (2 * filmTan * scale)
    fitAgain = true
    camera.updateProjectionMatrix()
    schedule()
  }
  function projection(point: Vector3): [number, number] {
    const v = point.project(camera)
    return [((v.x + 1) * w) / 2, ((1 - v.y) * h) / 2]
  }
  function render(t: number) {
    raf = 0
    if (closed || !illuminated || !w || !h) return
    const next = focalLength(state.focal, lensDefaults.atlas)
    if (next !== focal) {
      baseDist *= next / focal
      filmTan *= focal / next
      focal = next
      camera.setFocalLength(focal)
    }
    materials()
    if (
      lastVram !== state.vramMode ||
      lastFocus !== state.selected ||
      lastSite !== state.site ||
      lastScreen !== state.screen ||
      fitAgain
    ) {
      lastScreen = state.screen
      lastVram = state.vramMode
      lastFocus = state.selected
      if (lastSite !== state.site) {
        lastSite = state.site
        locatePackage(lastSite)
      }
      if (state.screen === 'macro' || pins[lastFocus]) action('focus')
    }
    fitAgain = false
    if (anchor >= 0 && state.selected !== anchor) {
      if (state.selected >= 0) action('focus')
      else action('reset')
    }
    const dt = Math.min(80, t - last || 16)
    last = t
    if (state.spinning) {
      spinAngle = (spinAngle + dt * 0.0015 * (state.spinRatio ?? 1)) % (2 * Math.PI)
      schedule()
    }
    const ease = reduced.matches ? 1 : 1 - Math.exp(-dt / 74)
    expl += (Number(state.explode) - expl) * ease
    zoom += (targetZoom - zoom) * ease
    if (Math.abs(expl - Number(state.explode)) > 0.001 || Math.abs(targetZoom - zoom) > 0.001) schedule()
    else {
      expl = +state.explode
      zoom = targetZoom
    }
    const overview = anchor < 0
    settings.articulate?.(expl)
    settings.showDie?.(state.dieCut ?? 0)
    settings.showDeck?.(state.deckCut ?? 0)
    settings.speedSwitch?.(state.fanLimit ?? 2)
    const fit = overview ? 1 + expl * (mmScale(fitX, fitY) / mmScale(spreadX, spreadY) - 1) : 1 + expl * 0.21
    const fitInside =
      overview && state.uncovered && settings.insideFit
        ? mmScale(fitX, fitY) / mmScale(...settings.insideFit)
        : 1
    camera.position.z = baseDist * fit * fitInside * dims[0]
    const range = (settings.sceneRadius || W * 1.3) * dims[0]
    camera.near = Math.max(0.005, camera.position.z - range)
    camera.far = camera.position.z + range
    const activePin = pins[anchor]
    const sectionShift = activePin && motion(activePin.p).shiftSection ? state.bearingLift || 0 : 0
    camera.zoom = zoom / (1 + sectionShift * 0.827)
    camera.updateProjectionMatrix()
    group.rotation.set(rx - expl * (settings.openPitch ?? 0.57), ry, rz, 'XYZ')
    const units = (2 * filmTan * camera.position.z * unitsPerMetre) / (camera.zoom * h)
    group.position.set(panX * units, -panY * units - expl * liftCentre + 7 * units, 0)
    if (previousHidden !== state.hiddenParts) {
      previousHidden = state.hiddenParts
      hidden = hiddenLabels({ members: visibilityGroups }, state.hiddenParts)
      omitted.clear()
      for (const index of hidden) {
        const pin = pins[index]
        if (pin) omitted.add(pin.p)
      }
    }
    for (const p of parts) {
      const data = motion(p)
      const { lift = 0, dx = 0, dy = 0 } = data
      p.position.set(dx * expl, -dy * expl, lift * expl)
      {
        const focused = pins[anchor]?.detail
        p.visible = data.showFor
          ? data.showFor.includes(anchor)
          : focused?.isolate
            ? Array.isArray(focused.isolate)
              ? focused.isolate.includes(p.name)
              : p.name === focused.isolate
            : data.inspectOnly === undefined && !(state.uncovered ? exposed : focused?.hide)?.includes(p.name)
        if (state.vramMode) p.visible = p === pins[anchor]?.p
        if (omitted.has(p) || (data.target !== undefined && hidden.has(data.target))) p.visible = false
        if (data.fbga && p.visible) {
          // The reference designator and pads stay on the card. The actual
          // package is a rigid group and may be picked and rotated independently.
          for (const child of p.children)
            child.visible = !state.vramMode || !!(child.userData.profile || child.userData.ink)
        }
        if (data.bus && state.branch) p.visible = p.visible && state.branch === data.bus
        const shift = data.shift
        if (shift) {
          p.position.x += shift[0]
          p.position.y += shift[1]
        }
        if (data.shiftSection) p.position.z += sectionShift * data.shiftSection
        const spin = data.spin
        if (spin) {
          p.rotation.z = spinAngle * spin.dir
          const pivot = vec(spin.x, spin.y, 0)
          p.position.add(pivot).sub(pivot.clone().applyQuaternion(p.quaternion))
        }
        continue
      }
    }
    if (state.uncovered && settings.insidePivot) {
      const [x, y, z] = settings.insidePivot
      group.position
        .copy(vec(x - W / 2, H / 2 - y, z))
        .multiply(group.scale)
        .applyQuaternion(group.quaternion)
        .negate()
        .add(vec(panX * units, (8 - panY) * units, 0))
    } else if (overview && settings.homePivot) {
      const pivot = settings.homePivot
      const at = (i: 0 | 1 | 2) => pivot[i] + expl * ((settings.explodedPivot?.[i] ?? pivot[i]) - pivot[i])
      const [x, y, z] = [at(0), at(1), at(2)] as const
      group.position
        .copy(vec(x - W / 2, H / 2 - y, z))
        .multiply(group.scale)
        .applyQuaternion(group.quaternion)
        .negate()
        .add(vec(panX * units, (8 - panY) * units, 0))
    } else if (activePin) {
      const pin = activePin
      const center = pin.pos
      const base = siteOwner
        ? siteOwner.position
        : vec(0, 0, motion(pin.p).shiftSection ? 0 : pin.p.position.z)
      const offset = (tipHeight() - 32) / 2
      group.position
        .copy(siteCenter || edgeCenter || pin.detail?.center || center)
        .add(base)
        .multiply(group.scale)
        .applyQuaternion(group.quaternion)
        .negate()
        .add(vec(panX * units, (offset - panY) * units, 0))
    }
    if (bracket?.visible && siteCenter && state.site) {
      bracket.position.copy(siteCenter)
      if (siteOwner) bracket.position.add(siteOwner.position)
      bracket.position.z += state.site.back ? -0.084 : 0.084
    }
    const playing = !!(
      settings.light &&
      rig.update(state.lighting, t, state.identify) &&
      state.rgb &&
      !state.clay &&
      !state.diagram
    )
    if (playing) schedule()
    const busy = !!(drag || raf)
    clearTimeout(paint)
    surfaces.update(expl, !state.ao || !!state.bare)
    ground()
    lighting.render(busy)
    if (firstFrame) {
      firstFrame()
      firstFrame = null
    }
    if (busy && !drag && !state.spinning && !playing) paint = setTimeout(schedule, 130)
    const front = vec(0, 0, 1).applyQuaternion(group.quaternion).z > 0.055
    const points = pins.map(({ pos, p, side, dy, detail }, i) => {
      const target = pos.clone()
      const [x, y] = projection(p.localToWorld(target))
      const componentTag =
        !detail?.silent &&
        anchor < 0 &&
        p.visible &&
        !!detail?.rear === !front &&
        !state.spinning &&
        (state.uncovered
          ? detail?.internal || !front
          : expl > 0.5
            ? i < 5 || detail?.internal
            : ((i < 3 || detail?.overview) && !detail?.internal) || !front)
      const visible = !!componentTag && x > 10 && x < w - 10 && y > 22 && y < h - 22
      return { x, y, i, side, dy, visible }
    })
    const directions = [0, 1, 2].map((i): [number, number] => {
      const v = vec(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(group.quaternion)
      return [v.x, v.y]
    })
    drawLabels({ points, directions, w, h, targetZoom, transform: anchor < 0 ? pos() : null, hdr: state.hdr })
  }
  let hitChannel = '',
    hitSite = 0
  function raycast(e: PointerEvent) {
    const index = hitPart(e)
    return hidden.has(index) ? -1 : index
  }
  function hitPart(e: PointerEvent): number {
    hitChannel = ''
    hitSite = 0
    const bb = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new T.Vector2(((e.clientX - bb.left) / w) * 2 - 1, 1 - ((e.clientY - bb.top) / h) * 2),
      camera,
    )
    const hit = ray.intersectObjects(group.children.filter((p) => p.visible)).find((h) => {
      for (let q: T.Object3D | null = h.object; q && q !== group; q = q.parent) if (!q.visible) return false
      return true
    })
    if (!hit) return -1
    let part = hit.object.parent ?? hit.object
    while (part.parent && part.parent !== group) part = part.parent
    const local = part.worldToLocal(hit.point.clone())
    const site = siteForRay(product, part.name, local.x + W / 2, H / 2 - local.y, local.z)
    if (site) {
      hitSite = site.n
      return site.part
    }
    {
      let best = -1,
        d = Infinity
      for (let i = 0; i < pins.length; i++) {
        const pin = pins[i]
        if (pin?.p !== part) continue
        const distance = pin.pos.distanceTo(local)
        if (distance < d) {
          best = i
          d = distance
        }
      }
      const target = motion(hit.object).target ?? motion(part).target
      if (target != null) return target
      if (motion(part).spin && kind === 'gpu') return part.name === 'tail-fan' ? 7 : 0
      if (kind === 'cpu' && part.name === 'base') return local.z < -0.5 ? 2 : 4
      if (kind === 'fan' && product.fan && part.name === 'impeller')
        return local.x ** 2 + local.y ** 2 < product.fan.hub ** 2 ? (product.fan.rgb ? 7 : 0) : 1
      if (kind === 'gpu' && part.name === 'shroud') return 0
      return best
    }
  }
  const contacts = new Map<number, Pair>()
  let drag: Drag | null = null,
    lastMove = 0,
    hover = -1
  const down = (e: PointerEvent) => {
    if (e.button === 2) e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    contacts.set(e.pointerId, [e.clientX, e.clientY])
    drag = {
      x: e.clientX,
      y: e.clientY,
      pan: e.button === 2 || e.shiftKey || e.button === 1,
      moved: contacts.size > 1,
    }
    canvas.classList?.add('drag')
    hover = -1
    onHover(-1)
  }
  const zoomBy = (f: number) => {
    targetZoom = clamp(targetZoom * f, 0.52, state.vramMode ? 62 : Math.max(14, targetZoom))
    schedule()
  }
  function move(e: PointerEvent) {
    if (!drag) {
      if (lastMove + 42 > e.timeStamp) return
      lastMove = e.timeStamp
      const i = raycast(e)
      if (i !== hover) {
        hover = i
        onHover(i)
      }
      return
    }
    if (contacts.size === 2) {
      const distance = () => {
        const [a, b] = contacts.values()
        if (!a || !b) return 0
        return Math.hypot(a[0] - b[0], a[1] - b[1])
      }
      const old = distance()
      contacts.set(e.pointerId, [e.clientX, e.clientY])
      zoomBy(distance() / Math.max(1, old))
      return
    }
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    drag.x = e.clientX
    drag.y = e.clientY
    if (drag.pan) {
      panX += dx
      panY += dy
    } else {
      ry += dx * 0.008
      rx += dy * 0.008
    }
    schedule()
  }
  function up(e: PointerEvent) {
    contacts.delete(e.pointerId)
    const next = contacts.values().next().value
    if (next) {
      const [x, y] = next
      drag = { moved: true, x, y }
      return
    }
    if (drag && !drag.moved && e.type === 'pointerup') onPick(raycast(e), hitChannel, hitSite)
    canvas.classList?.remove('drag')
    drag = null
    schedule()
  }
  canvas.onpointerdown = down
  canvas.onpointermove = move
  canvas.onpointerup = up
  canvas.onpointercancel = up
  canvas.onpointerleave = () => {
    hover = -1
    onHover(-1)
  }
  canvas.oncontextmenu = (e) => e.preventDefault()
  canvas.onwheel = (e) => {
    e.preventDefault()
    zoomBy(Math.exp(-e.deltaY * 0.0013))
  }
  function action(cmd: string) {
    if (['reset', 'front', 'back'].includes(cmd)) anchor = -1
    const selected = pins[state.selected]
    if (cmd === 'focus' && selected?.detail) {
      anchor = state.selected
      edgeCenter = null
      panX = panY = 0
      {
        const { width, height, angles } = selected.detail
        const chip = motion(selected.p).fbga
        ;[rx, ry, rz] = angles
        targetZoom = mmScale(width, height, true) / mmScale(fitX, fitY)
        if (state.vramMode === 'core' && settings.processor) {
          const { lock, die, top, turn = 0 } = settings.processor
          const [x, y] = lock.at,
            [dw, dh] = die
          edgeCenter = vec(x - W / 2, H / 2 - y, top)
          rx = -0.105
          ry = -0.037
          rz = (turn * Math.PI) / 180
          const c = Math.abs(Math.cos(rz)),
            s = Math.abs(Math.sin(rz))
          targetZoom = mmScale(dw * c + dh * s + 4, dh * c + dw * s + 4, true) / mmScale(fitX, fitY)
        } else if (state.vramMode && chip) {
          const back = state.vramMode === 'balls'
          edgeCenter = vec(...chip.origin)
          rx = back ? -0.25 : -0.135
          ry = back ? Math.PI + 0.145 : -0.095
          rz = (chip.angle * Math.PI) / 180
          if (chip.back) {
            rx += Math.PI
            ry = -ry
            rz = -rz
          }
          targetZoom = mmScale(18.6, 14.8, true) / mmScale(fitX, fitY)
        } else if (state.site) {
          const { back, w: dx, h: dy } = state.site
          // Orient the etched legend to the reader. Looking at the reverse
          // side also reverses the direction of roll in board coordinates.
          rx = -0.212
          ry = back ? Math.PI - 0.166 : -0.166
          rz = readingAngle + (back ? 0.05 : -0.05)
          const a = readingAngle - (state.site.angle * Math.PI) / 180,
            c = Math.abs(Math.cos(a)),
            s = Math.abs(Math.sin(a))
          targetZoom =
            mmScale(
              Math.max(16, (dx * c + dy * s) * 1.49 + 3),
              Math.max(13, (dy * c + dx * s) * 1.32 + 2),
              true,
            ) / mmScale(fitX, fitY)
        }
      }
      if (state.explode) rx += 0.35
      zoom = targetZoom
    }
    if (cmd === 'reset') {
      ;[rx, ry, rz] = home()
      targetZoom = 1
      panX = panY = 0
    }
    if (cmd === 'front') {
      rx = ry = rz = panX = panY = 0
      targetZoom = 1
    }
    if (cmd === 'back') {
      rz = panX = panY = 0
      rx = settings.reverseX ? Math.PI : 0
      ry = settings.reverseX ? 0 : Math.PI
      targetZoom = 1
    }
    if (cmd === 'left') ry -= 0.28
    if (cmd === 'right') ry += 0.28
    if (cmd === 'up') rx -= 0.28
    if (cmd === 'down') rx += 0.28
    if (cmd === 'in') zoomBy(1.18)
    if (cmd === 'out') zoomBy(1 / 1.18)
    schedule()
  }
  if (!remote) canvas.onkeydown = navigationKey(action)
  const obs = remote ? null : new ResizeObserver(size)
  if (host) obs?.observe(host)
  size()
  return {
    visibilityGroups,
    action,
    schedule,
    resize: size,
    refreshOptics: model.refreshOptics,
    photo: () => {
      if (!bracket?.visible) return lighting.photo('PartScope-' + product.id + '.png')
      bracket.visible = false
      try {
        return lighting.photo('PartScope-' + product.id + '.png')
      } finally {
        bracket.visible = true
        schedule()
      }
    },
    destroy() {
      if (closed) return
      closed = true
      if (bracket) {
        group.remove(bracket)
        bracket.geometry.dispose()
        bracket.material.dispose()
      }
      catcher.geometry.dispose()
      catcher.material.dispose()
      obs?.disconnect()
      cancelAnimationFrame(raf)
      clearTimeout(paint)
      state.clay = false
      materials()
      clay.dispose()
      surfaces.dispose()
      lighting.dispose()
      dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.onpointerdown =
        canvas.onpointermove =
        canvas.onpointerup =
        canvas.onpointercancel =
        canvas.onwheel =
        canvas.onkeydown =
        canvas.onpointerleave =
        canvas.oncontextmenu =
          null
    },
  }
}
