import type { BomPart, Vector } from '../../project-types.ts'
import type { PixelBox } from '../view-types.ts'
export interface RenderQuery {
  view: string
  part?: string
  turn?: number
  edge?: 'top' | 'bottom' | 'left' | 'right'
  reverse?: boolean
  yaw?: number
  pitch?: number
  peel?: string[]
  source?: string
}
type RenderPart = Pick<BomPart, 'id' | 'kind' | 'explode'>
type VisiblePart = RenderPart & { code: number }
export interface CaptureOptions {
  query: RenderQuery
  parts: RenderPart[]
  labels: string[]
  width: number
  height: number
  region?: PixelBox
}
declare global {
  interface Window {
    capture: typeof capture
  }
}
// This module runs in the isolated, offline renderer. Inputs are a stored
// binary glTF and the currently bound BOM, never a product-specific builder.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

const palette = new Set(['guard', 'spreader', 'bearing', 'rotor'])
const views: Record<string, Vector> = {
  front: [0, 0, 1],
  clay: [0, 0, 1],
  inside: [0, 0, 1],
  back: [0, 0, -1],
  side: [0, 1, 0],
  detail: [0, 0, 1],
}
const axes: Record<NonNullable<RenderQuery['edge']>, Vector> = {
  top: [0, 1, 0],
  bottom: [0, -1, 0],
  left: [-1, 0, 0],
  right: [1, 0, 0],
}
const vec = (...v: number[]) => new T.Vector3(...v)
const orbit = (yaw: number, elev: number): [number, number, number] => [
  Math.sin(yaw) * Math.cos(elev),
  Math.sin(elev),
  Math.cos(yaw) * Math.cos(elev),
]

export async function capture({ query, parts, labels, width, height, region }: CaptureOptions) {
  const { view, part, turn = 0, edge = 'top', reverse = false, yaw = -27, pitch = 23, peel = [] } = query
  const src = await fetch('/asset.glb', { cache: 'no-store' })
  if (!src.ok) throw Error('工坊模型未加载')
  const gltf = await new GLTFLoader().parseAsync(await src.arrayBuffer(), '')
  const scene = new T.Scene()
  scene.add(gltf.scene)
  scene.updateMatrixWorld(true)
  const ledger = new Map(parts.map((p, i) => [p.id, { ...p, code: i + 1 }]))
  const hidden = new Set(peel),
    moved = new Set<string>(),
    owners = new Set<string>()
  const active: { mesh: T.Mesh; owner: VisiblePart; mat: T.Material & { map?: T.Texture | null } }[] = []
  if (view === 'inside' || view === 'detail') {
    for (const p of parts) if (p.id !== part && palette.has(p.kind)) hidden.add(p.id)
    // A detail of a shroud, cooler or fan should retain the target itself.
    if (part) hidden.delete(part)
  }
  const sphere = new T.Box3(),
    bounds = new T.Box3(),
    target = new T.Box3()
  gltf.scene.traverse((node) => {
    if (!(node instanceof T.Mesh)) return
    let owner: VisiblePart | undefined
    for (let a: T.Object3D | null = node; a && !owner; a = a.parent) {
      const n = gltf.parser.associations.get(a)?.nodes
      if (n != null) owner = ledger.get(labels[n] || '')
    }
    if (!owner) throw Error('渲染节点没有对应的物料标识 ' + node.name)
    if (hidden.has(owner.id)) return
    const mat: T.Material & { map?: T.Texture | null } = node.material
    if (!mat || Array.isArray(mat)) throw Error('网格材质未正规化')
    const mesh = new T.Mesh(node.geometry, mat)
    mesh.matrixAutoUpdate = false
    mesh.matrix.copy(node.matrixWorld)
    if (view === 'explode' && owner.explode.some((v) => v !== 0)) {
      const [x = 0, y = 0, z = 0] = owner.explode
      mesh.matrix.premultiply(new T.Matrix4().makeTranslation(x * 0.001, -y * 0.001, z * 0.001))
      moved.add(owner.id)
    }
    mesh.matrixWorld.copy(mesh.matrix)
    sphere.setFromObject(mesh, true)
    bounds.union(sphere)
    if (owner.id === part) target.union(sphere)
    active.push({ mesh, owner, mat })
    owners.add(owner.id)
  })
  if (bounds.isEmpty() || (view === 'detail' && target.isEmpty())) throw Error('未找到此视角的可见实体')
  if (view === 'explode' && !moved.size) throw Error('分解向量没有产生位移')
  scene.remove(gltf.scene)
  const clay = new T.MeshStandardMaterial({ color: 0xb8b6ae, roughness: 0.65, metalness: 0.04 })
  for (const { mesh } of active) {
    if (view === 'clay') mesh.material = clay
    scene.add(mesh)
  }
  const focalTurn = view === 'detail' && (query.yaw != null || query.pitch != null)
  const direction = vec(
    ...(view === 'side'
      ? axes[edge]
      : focalTurn
        ? orbit(((query.yaw || 0) * Math.PI) / 180, ((query.pitch || 0) * Math.PI) / 180)
        : views[view] || orbit((yaw * Math.PI) / 180, (pitch * Math.PI) / 180)),
  ).normalize()
  if (reverse) direction.z *= -1
  const up = Math.abs(direction.y) > 0.999 ? vec(0, 0, -Math.sign(direction.y)) : vec(0, 1, 0)
  up.applyAxisAngle(direction, (-turn * Math.PI) / 180)
  const focus = view === 'detail' ? target : bounds
  const center = focus.getCenter(vec())
  const distance = Math.max(0.2, bounds.getSize(vec()).length() * 2.2)
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.00001, distance * 3)
  camera.position.copy(center).addScaledVector(direction, distance)
  camera.up.copy(up)
  camera.lookAt(center)
  camera.updateMatrixWorld()
  // Fit the real projected part extents, not eight corners of a diameter cube.
  const box = new T.Box3(),
    v = vec(),
    mat = new T.Matrix4()
  for (const { mesh, owner } of active) {
    if (view === 'detail' && owner.id !== part) continue
    mat.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
    const pos = mesh.geometry.getAttribute('position')
    for (let j = 0; j < pos.count; j++) box.expandByPoint(v.fromBufferAttribute(pos, j).applyMatrix4(mat))
  }
  const size = box.getSize(vec()),
    c = box.getCenter(vec()),
    span = Math.max(size.x / width, size.y / height) * (view === 'detail' ? 1.32 : 1.09)
  if (!Number.isFinite(span) || span <= 0) throw Error('投影无面积')
  camera.left = c.x - (width * span) / 2
  camera.right = c.x + (width * span) / 2
  camera.top = c.y + (height * span) / 2
  camera.bottom = c.y - (height * span) / 2
  if (region) camera.setViewOffset(width, height, ...region)
  camera.updateProjectionMatrix()
  const w = region ? Math.max(1, Math.round((1350 * region[2]) / Math.max(region[2], region[3]))) : width
  const h = region ? Math.max(1, Math.round((1350 * region[3]) / Math.max(region[2], region[3]))) : height
  const renderer = new T.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  })
  const pmrem = new T.PMREMGenerator(renderer)
  const studio = new RoomEnvironment()
  const env = pmrem.fromScene(studio, 0.028)
  studio.dispose()
  const shaders = new Map<string, T.ShaderMaterial>()
  const reads = new T.WebGLRenderTarget(w, h, { depthBuffer: true, samples: 0 })
  try {
    const errors: string[] = []
    renderer.debug.onShaderError = (_gl: unknown) => errors.push('着色器编译失败')
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    renderer.setClearColor(0, 0)
    renderer.outputColorSpace = T.SRGBColorSpace
    renderer.toneMapping = T.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.11
    scene.environment = env.texture
    const relief = view === 'clay'
    scene.environmentIntensity = relief ? 0.34 : 0.86
    if (relief) {
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = T.PCFShadowMap
    }
    const lamps: [number, number, number, number, number][] = relief
      ? [
          [-1.23, 0.85, 0.81, 2.8, 0xfff7eb],
          [1, 0.17, 0.85, 0.49, 0xe5eaff],
          [0.32, 1.1, -1.35, 0.61, 0xf3f7ff],
        ]
      : [
          [-0.8, 1, 1.4, 1.87, 0xfff2de],
          [1, 0.17, 0.8, 0.85, 0xd9e8ff],
          [0.32, 1.1, -1.35, 1.44, 0xdfeaff],
        ]
    for (const [x, y, z, intensity, color] of lamps) {
      const light = new T.DirectionalLight(color, intensity)
      light.position.set(x, y, z).applyQuaternion(camera.quaternion).normalize().multiplyScalar(distance)
      if (relief && x < 0) {
        // An untextured PCB contains many mutually parallel top faces.
        // Grazing shadows make their actual heights and cavities legible.
        light.castShadow = true
        const reach = bounds.getSize(vec()).length() * 0.57
        Object.assign(light.shadow.camera, {
          left: -reach,
          right: reach,
          top: reach,
          bottom: -reach,
          near: Math.max(0.00001, distance - reach),
          far: distance + reach,
        })
        light.shadow.camera.updateProjectionMatrix()
        light.shadow.mapSize.set(2048, 2048)
        light.shadow.bias = -0.00008
        light.shadow.normalBias = reach * 0.00055
        for (const { mesh } of active) mesh.castShadow = mesh.receiveShadow = true
      }
      scene.add(light)
    }
    renderer.render(scene, camera)
    if (!renderer.info.render.triangles || errors.length) throw Error('渲染器未完成实体绘制')
    const triangles = renderer.info.render.triangles
    const png = renderer.domElement.toDataURL('image/png').split(',')[1]
    // Render a second, unlit ID mask with a fresh depth buffer. Interior
    // chip details cannot be accepted using a nice shot of an opaque cover.
    scene.environment = null
    renderer.shadowMap.enabled = false
    for (const { mesh, owner, mat } of active) {
      const key = owner.code + '/' + mat.uuid
      if (!shaders.has(key)) {
        const id = owner.code
        const marker = new T.ShaderMaterial({
          uniforms: {
            tag: { value: vec(id & 255, (id >> 8) & 255, (id >> 16) & 255).multiplyScalar(1 / 255) },
            tex: { value: mat.map },
            opacity: { value: mat.opacity },
          },
          vertexShader:
            'varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
          fragmentShader:
            'uniform vec3 tag;uniform sampler2D tex;uniform float opacity;varying vec2 st;void main(){if(opacity' +
            (mat.map ? '*texture2D(tex,st).a' : '') +
            '<' +
            Math.max(0.21, mat.alphaTest || 0).toFixed(3) +
            ')discard;gl_FragColor=vec4(tag,1.0);}',
          side: mat.side,
          blending: T.NoBlending,
          toneMapped: false,
        })
        shaders.set(key, marker)
      }
      mesh.material = shaders.get(key)!
    }
    renderer.setRenderTarget(reads)
    renderer.render(scene, camera)
    const pixels = new Uint8Array(w * h * 4),
      counts = new Uint32Array(parts.length + 1)
    renderer.readRenderTargetPixels(reads, 0, 0, w, h, pixels)
    if (errors.length) throw Error('几何遮挡通道渲染失败')
    let painted = 0
    for (let i = 0; i < pixels.length; i += 4) {
      const k = pixels[i]! | (pixels[i + 1]! << 8) | (pixels[i + 2]! << 16)
      if (k && k <= parts.length) {
        counts[k] = counts[k]! + 1
        painted++
      }
    }
    const hits = parts
      .map((p, i): [string, number] => [p.id, counts[i + 1]!])
      .filter((r) => r[1] > 0)
      .sort((a, b) => b[1] - a[1])
    const metrics = {
      width: w,
      height: h,
      triangles,
      shown: owners.size,
      visible: hits.length,
      surface: hits.slice(0, 32),
      moved: moved.size,
      hidden: hidden.size,
      painted,
      partPixels: part ? counts[ledger.get(part)?.code ?? 0] || 0 : null,
      mmPerPixel: span * 1000 * (region ? region[2] / w : 1),
      ndc: new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).toArray(),
    }
    return { png, metrics }
  } finally {
    reads.dispose()
    env.dispose()
    pmrem.dispose()
    clay.dispose()
    for (const m of shaders.values()) m.dispose()
    for (const { mesh, mat } of active) {
      mesh.geometry.dispose()
      mat.dispose()
    }
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
window.capture = capture
