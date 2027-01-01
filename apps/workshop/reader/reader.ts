import type { StageRecord } from '../engine/crew/checkpoint.ts'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

if (window.parent !== window)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') window.parent.postMessage('partscope.close-stage', location.origin)
  })
type ReviewAsset = NonNullable<StageRecord['asset']>
const $ = <E extends HTMLElement = HTMLElement>(s: string) => {
  const node = document.querySelector<E>(s)
  if (!node) throw new Error('Missing review element ' + s)
  return node
}
const mount = $('#scene'),
  status = $('#state'),
  info: StageRecord = JSON.parse($('#record').textContent),
  a = info.asset
const message = (s: string) => {
  status.hidden = false
  status.textContent = s
}
const tabs = [...document.querySelectorAll<HTMLElement>('[data-section]')]
function section(k: string | undefined) {
  for (const e of tabs) {
    e.setAttribute('aria-selected', String(e.dataset.section === k))
    e.tabIndex = e.dataset.section === k ? 0 : -1
  }
  for (const panel of document.querySelectorAll<HTMLElement>('[data-panel]'))
    panel.hidden = panel.dataset.panel !== k
  $('#scroll').scrollTop = 0
}
for (const [i, btn] of tabs.entries()) {
  btn.onclick = () => section(btn.dataset.section)
  btn.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    const other = tabs[(i + (e.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length]
    other?.click()
    other?.focus()
  }
}
function filter(input: HTMLInputElement | null, items: NodeListOf<HTMLElement>) {
  if (!input) return
  input.oninput = () => {
    const q = input.value.trim().toLowerCase()
    let count = 0
    for (const el of items) {
      el.hidden = !el.textContent.toLowerCase().includes(q)
      if (!el.hidden) count++
    }
    const zero = input.parentElement?.querySelector<HTMLElement>('.zero')
    if (zero) zero.hidden = count > 0
  }
}
filter(document.querySelector<HTMLInputElement>('#query'), document.querySelectorAll<HTMLElement>('.finding'))
filter(
  document.querySelector<HTMLInputElement>('#find-part'),
  document.querySelectorAll<HTMLElement>('.inventory .part'),
)
filter(document.querySelector<HTMLInputElement>('#search'), document.querySelectorAll<HTMLElement>('.source'))
filter(document.querySelector<HTMLInputElement>('#spec'), document.querySelectorAll<HTMLElement>('.fact'))
for (const btn of document.querySelectorAll<HTMLElement>('[data-jump]'))
  btn.onclick = () => section(btn.dataset.jump)
const download = (data: BlobPart, name: string) => {
  const url = URL.createObjectURL(new Blob([data]))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
$('#json').onclick = () => download(JSON.stringify(info, null, 2), (info.id || 'work') + '.json')
async function bytesOf(file: string | undefined, bytes: number) {
  if (file) {
    const r = await fetch(file)
    if (!r.ok) throw Error('固定模型读取失败，仍可查看右侧报告。')
    return r.arrayBuffer()
  }
  const el = $('#binary'),
    raw = el.textContent.trim(),
    out = new Uint8Array(bytes)
  for (let i = 0, j = 0; i < raw.length; i += 262144) {
    const v = atob(raw.slice(i, i + 262144))
    for (let k = 0; k < v.length; k++) out[j++] = v.charCodeAt(k)
  }
  el.remove()
  return out.buffer
}
async function show(a: ReviewAsset) {
  const data = await bytesOf(mount.dataset.file, a.bytes)
  if (data.byteLength !== a.bytes) throw Error('模型长度与这份交付记录不符。')
  const save = $<HTMLButtonElement>('#save')
  save.disabled = false
  save.onclick = () => download(data, info.id + '-r' + a.rev + '.glb')
  message('加载装配 · ' + a.components.length + ' 个分件')
  const container = mount
  const renderer = new T.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  })
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const canvas = renderer.domElement
  canvas.setAttribute('aria-label', '三维模型，左键旋转、右键平移、滚轮缩放')
  canvas.tabIndex = 0
  container.prepend(canvas)
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(29, 1, 0.001, 30)
  const studio = new RoomEnvironment(),
    pmrem = new T.PMREMGenerator(renderer)
  const env = pmrem.fromScene(studio, 0.035)
  scene.environment = env.texture
  scene.environmentIntensity = 0.85
  studio.dispose()
  pmrem.dispose()
  const key = new T.DirectionalLight(0xfff6ea, 2.12),
    rim = new T.DirectionalLight(0xd7e9ff, 1.8)
  key.position.set(2, 3, 5)
  rim.position.set(-3, -1, -4)
  scene.add(key, rim)
  const control = new OrbitControls(cam, canvas)
  control.enableDamping = false
  control.zoomToCursor = true
  control.screenSpacePanning = true
  const model = (await new GLTFLoader().parseAsync(data, '')).scene
  scene.add(model)
  const bounds = new T.Box3().setFromObject(model),
    center = bounds.getCenter(new T.Vector3()),
    size = bounds.getSize(new T.Vector3())
  const span = Math.max(...size.toArray())
  if (!(span > 0 && Number.isFinite(span))) throw Error('无法读取模型的装配边界。')
  // Use the same scale-aware depth range as the live stage. Thin ink and
  // metallic decals can be a few microns above the shell.
  const updateDepth = () => {
    const d = cam.position.distanceTo(control.target)
    cam.near = Math.max(span * 0.000015, d * 0.016, cam.position.distanceTo(center) - size.length() * 0.59)
    cam.far = cam.position.distanceTo(center) + size.length() * 1.5
    cam.updateProjectionMatrix()
  }
  control.minDistance = span / 100
  control.maxDistance = span * 12
  let initial = true,
    scheduled = false,
    disposed = false
  const draw = () => {
    if (scheduled || disposed) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      if (!disposed) {
        updateDepth()
        renderer.render(scene, cam)
      }
    })
  }
  // A review item may refer to a fixture, an evidence ticket or an older
  // assembly. Only resolve an exact, unambiguous node of this GLB and BOM.
  const nodes = new Map<string, T.Object3D | null>(),
    parts = new Map(a.components.map((q) => [q.id, q])),
    tools = $('#focus')
  model.traverse((n) => {
    const id: unknown = n.userData?.partscopeId
    if (typeof id === 'string' && id && parts.has(id)) nodes.set(id, nodes.has(id) ? null : n)
  })
  let selection: {
    btn: HTMLButtonElement
    local: T.Object3D
    outline: T.Box3Helper
    center: T.Vector3
    size: T.Vector3
  } | null = null
  const context = $('#isolate')
  const buttons: HTMLButtonElement[] = []
  function leave() {
    if (!selection) return
    scene.remove(selection.local, selection.outline)
    selection.outline.dispose()
    model.visible = true
    tools.hidden = true
    selection = null
    for (const el of buttons) el.setAttribute('aria-pressed', 'false')
    delete mount.dataset.part
    delete mount.dataset.mode
  }
  function isolate(only: boolean) {
    if (!selection) return
    model.visible = !only
    selection.local.visible = only
    selection.outline.visible = !only
    context.textContent = only ? '看装配位置' : '只看部件'
    context.setAttribute('aria-pressed', String(only))
    context.setAttribute(
      'aria-label',
      only ? '当前为部件特写，切换至装配位置' : '当前为装配位置，切换至部件特写',
    )
    mount.dataset.mode = only ? 'part' : 'assembly'
    draw()
  }
  function select(id: string, btn: HTMLButtonElement) {
    if (selection?.btn === btn) {
      reset()
      return
    }
    const node = nodes.get(id)
    if (!node) return
    const box = new T.Box3().setFromObject(node)
    const extent = box.getSize(new T.Vector3())
    if (box.isEmpty() || !Number.isFinite(extent.length()) || !extent.length()) return
    leave()
    // Keep original world registration; share the geometry and materials.
    const local = node.clone()
    local.matrixAutoUpdate = false
    local.matrix.copy(node.matrixWorld)
    const outline = new T.Box3Helper(box, 0x60ffdf)
    for (const material of Array.isArray(outline.material) ? outline.material : [outline.material]) {
      material.depthTest = false
      material.depthWrite = false
      material.transparent = true
      material.opacity = 0.87
      material.toneMapped = false
    }
    outline.renderOrder = 1000
    scene.add(local, outline)
    selection = { btn, local, outline, center: box.getCenter(new T.Vector3()), size: extent }
    tools.hidden = false
    const title = $('#focus b')
    title.textContent = parts.get(id)?.label || id
    title.title = id + ' · ' + title.textContent
    btn.setAttribute('aria-pressed', 'true')
    mount.dataset.part = id
    if (gallery && !gallery.hidden) document.querySelector<HTMLElement>('#return-model')?.click()
    isolate(true)
    initial = true
    pose('angle')
    if (matchMedia('(max-width:850px)').matches) mount.scrollIntoView({ block: 'nearest' })
  }
  context.onclick = () => isolate(model.visible)
  for (const item of document.querySelectorAll<HTMLButtonElement>('.inventory [data-item]')) {
    const id = a.components[Number(item.dataset.item)]?.id
    if (!id || !nodes.get(id)) continue
    item.disabled = false
    item.onclick = () => select(id, item)
    buttons.push(item)
  }
  for (const el of document.querySelectorAll<HTMLElement>('.finding')) {
    const id = info.pending[Number(el.dataset.index)]?.part
    if (!id || !nodes.get(id)) continue
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = '定位部件'
    b.setAttribute('aria-label', '定位部件 ' + id)
    b.setAttribute('aria-pressed', 'false')
    b.dataset.locate = id
    b.onclick = () => select(id, b)
    el.append(b)
    buttons.push(b)
  }
  function reset() {
    leave()
    initial = true
    pose('angle')
  }
  $('#unfocus').onclick = reset
  function pose(name: string) {
    const target = selection?.center || center,
      extents = selection?.size || size
    const poses: Record<string, T.Vector3Tuple> = {
      front: [0, 0, 1],
      back: [0, 0, -1],
      side: [-1, 0.05, 0.02],
      angle: [-0.47, 0.47, 1],
    }
    const v = poses[name] || [0, 0, 1]
    const dir = new T.Vector3(...v).normalize()
    cam.up.set(0, 1, 0)
    cam.position.copy(target).addScaledVector(dir, span * 2)
    cam.lookAt(target)
    cam.updateMatrixWorld(true)
    const t = Math.tan(T.MathUtils.degToRad(cam.fov / 2))
    let d = 0
    for (let k = 0; k < 8; k++) {
      const corner = new T.Vector3(
        ...extents.toArray().map((n, i) => ((k >> i) & 1 ? 0.5 : -0.5) * n),
      ).applyQuaternion(cam.quaternion.clone().invert())
      d = Math.max(d, corner.z + Math.max(Math.abs(corner.y) / t, Math.abs(corner.x) / (t * cam.aspect)))
    }
    control.target.copy(target)
    cam.position
      .copy(target)
      .addScaledVector(dir, Math.max(control.minDistance, d * (selection ? 1.44 : 1.13)))
    control.update()
    draw()
    for (const e of document.querySelectorAll<HTMLElement>('[data-pose]'))
      e.setAttribute('aria-pressed', String(e.dataset.pose === name))
  }
  const fit = () => {
    const w = container.clientWidth,
      h = container.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    cam.aspect = w / h
    cam.updateProjectionMatrix()
    if (initial) pose('angle')
    draw()
  }
  const observer = new ResizeObserver(fit)
  observer.observe(container)
  control.addEventListener('change', draw)
  control.addEventListener('start', () => {
    initial = false
    for (const b of document.querySelectorAll<HTMLElement>('[data-pose]'))
      b.setAttribute('aria-pressed', 'false')
  })
  for (const e of document.querySelectorAll<HTMLElement>('[data-pose]'))
    e.onclick = () => {
      initial = false
      pose(e.dataset.pose || 'angle')
    }
  $('#reset').onclick = reset
  for (const e of document.querySelectorAll<HTMLElement>('[data-scale]'))
    e.onclick = () => {
      initial = false
      const diff = cam.position.clone().sub(control.target)
      const dist = T.MathUtils.clamp(
        diff.length() * Number(e.dataset.scale),
        control.minDistance,
        control.maxDistance,
      )
      cam.position.copy(control.target).addScaledVector(diff.normalize(), dist)
      control.update()
    }
  fit()
  status.hidden = true
  $('#views').hidden = false
  $('#zoom').hidden = false
  mount.dataset.ready = 'true'
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return
    disposed = true
    leave()
    observer.disconnect()
    control.dispose()
    const textures = new Set<T.Texture>(),
      materials = new Set<T.Material>()
    model.traverse((m) => {
      if (!(m instanceof T.Mesh || m instanceof T.Line || m instanceof T.Points)) return
      m.geometry.dispose()
      const material: T.Material | T.Material[] = m.material
      for (const mat of Array.isArray(material) ? material : [material]) materials.add(mat)
    })
    for (const mat of materials) {
      const values: unknown[] = Object.values(mat)
      for (const value of values) if (value instanceof T.Texture) textures.add(value)
      mat.dispose()
    }
    for (const t of textures) {
      const source: unknown = t.source?.data
      if (source && typeof source === 'object' && 'close' in source && typeof source.close === 'function')
        source.close()
      t.dispose()
    }
    env.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  })
}
if (a)
  show(a).catch((e: unknown) => {
    message('三维预览暂不可用。' + ((e instanceof Error && e.message) || '请查看工单记录。'))
    console.error(e)
  })

const gallery = document.querySelector<HTMLElement>('.proof-photos')
if (gallery) {
  const selectPhoto = (i: string | undefined) => {
    for (const el of gallery.querySelectorAll<HTMLElement>('[data-pic]')) el.hidden = el.dataset.pic !== i
    for (const el of gallery.querySelectorAll<HTMLElement>('[data-photo]'))
      el.setAttribute('aria-pressed', String(el.dataset.photo === i))
  }
  for (const b of gallery.querySelectorAll<HTMLElement>('[data-photo]'))
    b.onclick = () => selectPhoto(b.dataset.photo)
  const toggle = (shown: boolean) => {
    gallery.hidden = !shown
    mount.inert = shown
    if (shown)
      gallery.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus({ preventScroll: true })
    else document.querySelector<HTMLButtonElement>('button[data-gallery]')?.focus({ preventScroll: true })
  }
  for (const b of document.querySelectorAll<HTMLElement>('[data-gallery]')) b.onclick = () => toggle(true)
  const back = document.querySelector<HTMLElement>('#return-model')
  if (back) back.onclick = () => toggle(false)
  if (!a) mount.inert = true
}
