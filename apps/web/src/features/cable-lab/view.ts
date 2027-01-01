// SPDX-License-Identifier: AGPL-3.0-only
import type { Triple } from '@partscope/fit/types'
import type { LabLine, LabScene, Side, Images } from './types.ts'
import * as T from 'three'
import { loomMesh, signalHousing, powerHousing, inlineHousing } from '@partscope/renderer/assembly/harness'
import { trim } from './trim.ts'
import { keyOf } from './wiring.ts'
import { legend } from './profile.ts'
import { $ } from './dom.ts'
const cat: Record<string, number> = {
  eps: 0,
  atx: 1,
  gpu: 2,
  usb19: 3,
  usb2: 3,
  'type-e': 3,
  panel: 3,
  audio: 3,
  pwm: 4,
  sata: 5,
  hose: 6,
  ac: 5,
}
export const color = (h: LabLine) => legend[cat[h.family] ?? 3]?.[0] ?? '#cfabfa'
const dispose = (g: T.Group) => {
  const mats = new Set<T.Material>()
  g.traverse((c) => {
    if (!(c instanceof T.Mesh)) return
    c.geometry.dispose()
    if (Array.isArray(c.material)) c.material.forEach((material: T.Material) => mats.add(material))
    else mats.add(c.material)
  })
  for (const m of mats) m.dispose()
  g.clear()
}
function loadTex(src: string) {
  const img = new Image()
  img.src = src
  return img.decode().then(() => {
    const t = new T.Texture(img)
    t.flipY = false
    t.generateMipmaps = false
    t.magFilter = t.minFilter = T.NearestFilter
    t.colorSpace = T.NoColorSpace
    t.needsUpdate = true
    return t
  })
}
export function startView(pick: (id: string) => void) {
  const stage = $('#stage'),
    plate = $('#plate'),
    space = $('#art'),
    canvas = $('#cables'),
    box = $('#viewport')
  const scene = new T.Scene()
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    preserveDrawingBuffer: true,
    antialias: true,
    precision: 'highp',
  })
  const camera = new T.OrthographicCamera(),
    rays = new T.Raycaster(),
    world = new T.Group(),
    field = new T.Group()
  const depthTexture = { value: null as T.Texture | null }
  const depth = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
      uniforms: { plate: depthTexture },
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
      fragmentShader:
        'varying vec2 vUv; uniform sampler2D plate; void main(){vec2 rg=texture2D(plate,vUv).rg;gl_FragDepth=dot(rg,vec2(255./256.,255./65536.))+.000042;gl_FragColor=vec4(0.0);}',
    }),
  )
  depth.frustumCulled = false
  depth.renderOrder = -10000
  const sun = new T.DirectionalLight(0xfffbf3, 2.55),
    fill = new T.DirectionalLight(0xcce6ff, 1.32)
  scene.add(new T.HemisphereLight(0xfafcff, 0xbecce7, 1.72), sun, fill, world, depth)
  world.add(field)
  const map = new Map<string, { mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>; h: LabLine }>()
  let xray = false,
    highlight = '',
    tint = true,
    epoch = 0,
    zoom = 1,
    panX = 0,
    panY = 0,
    gesture: { x: number; y: number; ox: number; oy: number; id: number } | null = null,
    size = 0,
    timer: ReturnType<typeof setTimeout> | undefined,
    active = false
  const cache = new Map<string, Promise<T.Texture>>()
  const paint = () => {
    if (active) renderer.render(scene, camera)
  }
  const fit = () => {
    const px = space.offsetWidth || 500,
      pixel = Math.max(
        1050,
        Math.min(2680, Math.round(px * Math.min(2.75, Math.max(1.7, window.devicePixelRatio) * zoom))),
      )
    if (pixel !== size) {
      size = pixel
      renderer.setSize(size, size, false)
      paint()
    }
  }
  const redraw = () => {
    const limX = Math.max(0, (space.offsetWidth * zoom - box.clientWidth) / 2) + 30
    const limY = Math.max(0, (space.offsetHeight * zoom - box.clientHeight) / 2) + 30
    panX = Math.max(-limX, Math.min(limX, panX))
    panY = Math.max(-limY, Math.min(limY, panY))
    space.style.transform = 'translate3d(' + panX + 'px,' + panY + 'px,0) scale(' + zoom + ')'
    box.classList.toggle('pannable', zoom > 1)
    $('#pct').textContent = Math.round(zoom * 100) + '%'
    clearTimeout(timer)
    timer = setTimeout(fit, 140)
  }
  const zoomAt = (delta: number, px = 0, py = 0) => {
    const z = Math.max(1, Math.min(5.5, zoom * delta))
    panX = px - ((px - panX) * z) / zoom
    panY = py - ((py - panY) * z) / zoom
    zoom = z
    if (zoom === 1) {
      panX = panY = 0
    }
    redraw()
  }
  const home = () => {
    zoom = 1
    panX = panY = 0
    redraw()
  }
  box.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || (e.target instanceof Element && e.target.closest('button'))) return
      if (zoom <= 1 && e.deltaY > 0 && window.innerWidth < 960) return
      e.preventDefault()
      const b = box.getBoundingClientRect()
      zoomAt(
        Math.exp(-e.deltaY * 0.0016),
        e.clientX - (b.left + b.width / 2),
        e.clientY - (b.top + b.height / 2),
      )
    },
    { passive: false },
  )
  box.addEventListener('pointerdown', (e) => {
    if ((e.target instanceof Element && e.target.closest('button')) || e.button !== 0) return
    gesture = { x: e.clientX, y: e.clientY, ox: panX, oy: panY, id: e.pointerId }
    box.setPointerCapture(e.pointerId)
  })
  box.addEventListener('pointermove', (e) => {
    if (!gesture || gesture.id !== e.pointerId || zoom <= 1) return
    panX = gesture.ox + e.clientX - gesture.x
    panY = gesture.oy + e.clientY - gesture.y
    redraw()
  })
  const release = (e: PointerEvent) => {
    if (!gesture || gesture.id !== e.pointerId) return
    const drag = Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y)
    gesture = null
    if (e.type === 'pointerup' && drag < 5 && active && xray) {
      const q = space.getBoundingClientRect()
      rays.setFromCamera(
        new T.Vector2(((e.clientX - q.left) * 2) / q.width - 1, 1 - ((e.clientY - q.top) * 2) / q.height),
        camera,
      )
      const picked = rays.intersectObjects(
        [...map.values()].map((q) => q.mesh),
        false,
      )[0]
      if (picked && typeof picked.object.userData.key === 'string') pick(picked.object.userData.key)
    }
  }
  box.addEventListener('pointerup', release)
  box.addEventListener('pointercancel', release)
  box.addEventListener('dblclick', (e) => {
    if (e.target instanceof Element && e.target.closest('button')) return
    const b = box.getBoundingClientRect()
    if (zoom === 1) zoomAt(2.1, e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2)
    else home()
  })
  $('#plus').onclick = () => zoomAt(1.32)
  $('#minus').onclick = () => zoomAt(1 / 1.32)
  $('#pct').onclick = home
  new ResizeObserver(() => {
    fit()
    redraw()
  }).observe(space)
  function recolor() {
    const focus = map.has(highlight) || highlight.startsWith('@')
    const mono = !tint
    for (const [id, { mesh, h }] of map) {
      const selected =
          focus &&
          (id === highlight ||
            (highlight === '@rad' && (id.startsWith('cooler/rad-') || h.usage === 'link')) ||
            highlight === '@' + cat[h.family]),
        m = mesh.material,
        bright = selected || (!mono && !focus)
      const c = bright ? color(h) : focus ? '#242932' : '#212226'
      m.color.set(c)
      m.emissive.set(c)
      m.emissiveIntensity = selected ? 0.39 : bright ? 0.17 : 0.02
      m.roughness = h.kind === 'hose' ? 0.56 : 0.68
      m.transparent = xray && focus && !selected
      m.opacity = m.transparent ? 0.21 : 1
      m.depthWrite = !m.transparent
      m.needsUpdate = true
    }
    depth.visible = !xray
    stage.classList.toggle('xray', xray)
    paint()
  }
  function lay(d: LabScene) {
    dispose(field)
    map.clear()
    const shared = new Set<string | undefined>(),
      plastic = new T.MeshStandardMaterial({ color: 0x191a1f, roughness: 0.62, metalness: 0.025 })
    for (const s of d.sol) {
      const h = s.line,
        key = keyOf(s)
      if (!s.tracks?.length) throw Error('Disconnected wire ' + h.id)
      const tracks = s.tracks.map((t) => ({
        radius: t.r,
        points: [t.lead, ...t.p, t.tail].filter((v) => v !== undefined).map((v) => new T.Vector3(...v)),
      }))
      const counts = tracks.map((t) => t.points.length)
      if (Math.max(...counts) !== Math.min(...counts)) throw Error('Endpoint count mismatch for ' + h.id)
      const geo = loomMesh(tracks, h.kind === 'hose' ? 20 : 10)
      const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ roughness: 0.66, metalness: 0.025 }))
      field.add(mesh)
      mesh.userData.key = key
      map.set(key, { mesh, h })
      if (s.report.joint) field.add(inlineHousing(s.report.joint, plastic))
      if (h.boot) field.add(signalHousing(h.boot, 'boot', h.radius, plastic))
      const plugs = [...(h.plugs || [])]
      if (h.commonPlug && !shared.has(h.commonPlug.id)) {
        plugs.push(h.commonPlug)
        shared.add(h.commonPlug.id)
      }
      for (const p of plugs) {
        if (tracks.length > 1 && !h.flatFan && h.cores != null && h.cores > 4) {
          const branches =
            p === h.commonPlug && p.elbow
              ? d.sol
                  .filter((s) => s.line.commonPlug?.id === p.id)
                  .map((s) => s.line.commonPlug?.elbow)
                  .filter((e) => e !== undefined)
              : undefined
          field.add(powerHousing(p, p === h.commonPlug ? p.pins || 24 : h.cores, plastic, branches))
        } else field.add(signalHousing(p, h.family, h.radius, plastic))
      }
    }
    field.add(trim(d))
    recolor()
  }
  async function setSide(imgs: Images, side: Side, key: string) {
    const t = ++epoch
    const { image, meta, z } = imgs[side]
    const id = key + side
    active = false
    stage.classList.add('waiting')
    let texture = cache.get(id)
    if (!texture) {
      texture = loadTex(z)
      cache.set(id, texture)
    }
    const img = new Image()
    img.src = image
    const [tex] = await Promise.all([texture, img.decode()])
    if (t !== epoch) return
    if (cache.size > 4) {
      const old = [...cache.keys()].find((x) => x !== id)
      if (old) {
        cache.get(old)?.then((t) => t.dispose())
        cache.delete(old)
      }
    }
    const sign = side === 'f' ? 1 : -1
    sun.position.set(-1, 2, 1.8 * sign)
    fill.position.set(1.7, 0.48, -1.12 * sign)
    depthTexture.value = tex
    camera.matrix.fromArray(meta.pose).decompose(camera.position, camera.quaternion, camera.scale)
    camera.near = meta.near
    camera.far = meta.far
    camera.updateMatrixWorld(true)
    camera.projectionMatrix.fromArray(meta.projection)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    world.matrix.fromArray(meta.world)
    world.matrixAutoUpdate = false
    world.updateMatrixWorld(true)
    plate.src = image
    active = true
    fit()
    paint()
    stage.classList.remove('waiting')
  }
  function project(at: Triple): [number, number] {
    const p = new T.Vector3(...at).applyMatrix4(world.matrix).project(camera)
    return [(p.x + 1) * 50, (1 - p.y) * 50]
  }
  function focusAt(at: Triple, amount = 1.92) {
    let [x, y] = project(at)
    zoom = amount
    panX = (50 - x) * space.clientWidth * 0.01 * zoom
    panY = (50 - y) * space.clientHeight * 0.01 * zoom
    redraw()
  }
  const view = {
    setSide,
    lay,
    project,
    focusAt,
    home,
    display(f: string, x: boolean, t: boolean) {
      highlight = f
      xray = x
      tint = t
      recolor()
    },
  }
  return view
}
