import type { HardwareProduct } from '@partscope/fit/types'
// Reproducible studio portraits of actual assembled meshes. No camera controls,
// saved user preferences, UI layers, or inspection screenshots enter this pass.
import * as T from 'three'
import { caseGlass } from '@partscope/renderer/studio/surface'
import { catalogPose } from '../../workshop/engine/stock/catalog-pose.ts'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'

import { geometry as compose } from '@partscope/renderer/scene'
import * as parts from '@partscope/renderer/recipes'
export type StudioInput = {
  id: string
  type: number
  turn?: number
  back?: boolean
  adjust?: number
} & ({ model: true; p: null } | { model: false; p: HardwareProduct })

declare global {
  interface Window {
    makePortrait: typeof studio
  }
}

const dom = document.createElement('canvas')
const renderer = new T.WebGLRenderer({
  canvas: dom,
  alpha: true,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance',
})
const scene = new T.Scene(),
  cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.2, 9)
renderer.setSize(1536, 1536, false)
renderer.setClearColor(0, 0)
renderer.outputColorSpace = T.SRGBColorSpace
renderer.toneMapping = T.NeutralToneMapping
renderer.toneMappingExposure = 1.11
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
cam.position.z = 4
RectAreaLightUniformsLib.init()
const soft = (pos: [number, number, number], w: number, h: number, power: number, c: number) => {
  const light = new T.RectAreaLight(c, power, w, h)
  light.position.set(...pos)
  light.lookAt(0, 0, 0)
  scene.add(light)
}
soft([1.75, -0.23, 1.55], 2, 1.26, 3.3, 0xe1edff)
soft([0.7, 2, -1], 4.1, 0.4, 8.2, 0xe5efff)
soft([-1.48, 1.6, 2.4], 2.4, 1.3, 2.7, 0xfff8ec)
soft([-2.1, -0.35, 0.42], 0.21, 2.5, 6.3, 0xf2f8ff)
const key = new T.DirectionalLight(0xfff6ec, 1.78)
key.position.set(-2.23, 2.26, 3.06)
key.castShadow = true
Object.assign(key.shadow.camera, { left: -1.3, right: 1.3, top: 1.3, bottom: -1.3, near: 0.1, far: 9 })
key.shadow.camera.updateProjectionMatrix()
key.shadow.mapSize.set(2048, 2048)
key.shadow.bias = -0.00009
key.shadow.normalBias = 0.001
key.shadow.radius = 3
scene.add(key)
const sky = async () => {
  const raw = await new HDRLoader().loadAsync('./assets/studio.hdr')
  const probe = new T.PMREMGenerator(renderer)
  const env = probe.fromEquirectangular(raw)
  raw.dispose()
  probe.dispose()
  scene.environment = env.texture
  scene.environmentIntensity = 0.52
  scene.environmentRotation.y = -0.38
}

let active = 0
const broken: string[] = []
const manager = T.DefaultLoadingManager
const start = manager.itemStart.bind(manager),
  end = manager.itemEnd.bind(manager)
manager.itemStart = (url: string) => {
  active++
  start(url)
}
manager.itemEnd = (url: string) => {
  end(url)
  active--
}
manager.onError = (url) => broken.push(url.slice(0, 80))
const ready = sky()
const tick = () => new Promise((r) => setTimeout(r, 16))
function materials(value: T.Material | T.Material[]) {
  return Array.isArray(value) ? value : [value]
}
function discard(root: T.Group) {
  const freed = new Set<{ dispose(): void }>()
  function free(obj: { dispose(): void }) {
    if (!obj || freed.has(obj)) return
    freed.add(obj)
    obj.dispose()
    if (obj instanceof T.Texture && obj.image instanceof ImageBitmap) obj.image.close()
  }
  root.traverse((n) => {
    if (!(n instanceof T.Mesh || n instanceof T.Line || n instanceof T.Points)) return
    free(n.geometry)
    if (n instanceof T.InstancedMesh) free(n)
    for (const mat of materials(n.material).filter(Boolean)) {
      const properties: unknown[] = Object.values(mat)
      for (const map of properties) if (map instanceof T.Texture) free(map)
      free(mat)
    }
  })
}
const V = () => new T.Vector3()
const boxOf = (root: T.Group) => new T.Box3().setFromObject(root, true)
async function studio({ id, type, model, turn = 0, back = false, adjust = 0, p }: StudioInput) {
  await ready

  const source = model ? null : compose(p, () => {}, { workshop: true }, parts)
  const part = source ? source.group : (await new GLTFLoader().loadAsync('/render.glb')).scene
  const pose = new T.Group(),
    pivot = new T.Group()
  pose.add(pivot)
  pivot.add(part)
  scene.add(pose)
  try {
    for (let n = 0; source && active > 0 && n < 360; n++) await tick()
    if ((source && active > 0) || broken.length)
      throw Error('Incomplete studio resources ' + active + ' ' + broken.splice(0).join(';'))
    const initial = boxOf(part),
      size = initial.getSize(V())
    if (initial.isEmpty() || !size.z) throw Error('No solid mesh: ' + id)
    part.position.sub(initial.getCenter(V()))
    part.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.castShadow = true
        o.receiveShadow = true
        for (const mat of materials(o.material)) caseGlass(mat)
      }
    })
    // y-up, +Z is the presentation side. Put rear I/O to the left and
    // storage connectors to the right. All products share the same roll.
    const { pitch, yaw, roll, rotate } = catalogPose(type, size.x, size.y, turn, back)
    pivot.rotation.set(back ? Math.PI : 0, 0, T.MathUtils.degToRad(rotate), 'ZYX')
    pose.rotation.set(
      T.MathUtils.degToRad(pitch),
      T.MathUtils.degToRad(yaw),
      T.MathUtils.degToRad(roll),
      'ZYX',
    )
    pose.scale.setScalar(1 / Math.max(size.x, size.y, size.z))
    const tilted = boxOf(pose),
      v = tilted.getSize(V())
    const k = 1.94 / Math.max(v.x, v.y)
    pose.scale.multiplyScalar(k)
    pose.position.copy(tilted.getCenter(V())).multiplyScalar(-k)
    renderer.toneMappingExposure = 1.1 * 2 ** adjust
    renderer.render(scene, cam)
    // A bounded exposure adjustment separates matte black hardware from the
    // dark shelf. Meter only opaque surfaces. Never paint over the product.
    const probe = document.createElement('canvas')
    probe.width = probe.height = 84
    const g = probe.getContext('2d', { willReadFrequently: true })
    if (!g) throw Error('Missing 2D context for portrait exposure')
    g.drawImage(dom, 0, 0, 84, 84)
    const px = new DataView(g.getImageData(0, 0, 84, 84).data.buffer)
    let sum = 0,
      n = 0
    for (let i = 0; i < px.byteLength; i += 4)
      if (px.getUint8(i + 3) > 210) {
        sum += px.getUint8(i) * 0.213 + px.getUint8(i + 1) * 0.715 + px.getUint8(i + 2) * 0.072
        n++
      }
    const mean = sum / Math.max(n, 1)
    if (mean < 41) {
      renderer.toneMappingExposure *= Math.min(2.55, (41 / Math.max(1, mean)) ** 1.8)
      renderer.render(scene, cam)
    }
    if (renderer.getContext().isContextLost()) throw Error('Context lost')
    return { png: dom.toDataURL('image/png').slice('data:image/png;base64,'.length), turn: rotate }
  } finally {
    scene.remove(pose)
    if (source) source.dispose()
    else discard(part)
    renderer.renderLists.dispose()
  }
}
window.makePortrait = studio
