import type { Object3D, Vector3, Group } from 'three'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { studio } from './studio.ts'
import { isStandard, caseGlass, surfaceLibrary, packageFinish } from './surface.ts'

// Source used by the GLB inspection worker. It runs inside the same Three
// release and HDR studio as the local workshop, without loading a SPA or
// requesting any assets from a remote URL.
export interface ProofSettings {
  width: number
  height: number
  only?: string[]
  focus?: string[]
  angle: string
  lights: boolean
  yaw: number
  exposure: number
  custom?: number[]
  up?: number[]
  flat?: boolean
  offsets?: Record<string, number[]>
}
const isMesh = (item: Object3D): item is T.Mesh => item instanceof T.Mesh
export async function renderProof({
  width,
  height,
  only,
  angle,
  focus,
  lights,
  yaw,
  exposure,
  custom,
  up,
  flat = false,
  offsets,
}: ProofSettings) {
  const r = new T.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  })
  r.setSize(width, height, false)
  r.outputColorSpace = T.SRGBColorSpace
  r.toneMapping = T.NeutralToneMapping
  r.shadowMap.enabled = true
  r.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene(),
    anchor = new T.Group()
  scene.add(anchor)
  let rig: ReturnType<typeof studio> | undefined, root: Group
  const surfaces = surfaceLibrary(1000)
  try {
    let response = await fetch('/asset.glb')
    const total = Number(response.headers.get('X-Asset-Bytes'))
    let data = await response.arrayBuffer()
    if (total > data.byteLength) {
      const all = new Uint8Array(total)
      all.set(new Uint8Array(data))
      let offset = data.byteLength
      while (offset < total) {
        response = await fetch('/asset.glb?offset=' + offset)
        const part = new Uint8Array(await response.arrayBuffer())
        if (!response.ok || !part.length || offset + part.length > total) throw Error('影棚分段加载失败')
        all.set(part, offset)
        offset += part.length
      }
      data = all.buffer
    }
    root = (await new GLTFLoader().parseAsync(data, '')).scene
    anchor.add(root)
    root.updateMatrixWorld(true)
    if (offsets) {
      const motion: [Object3D, Vector3][] = []
      root.traverse((o) => {
        const step = offsets[o.userData.partscopeId]
        if (step && Array.isArray(step))
          motion.push([o, o.getWorldPosition(new T.Vector3()).addScaledVector(new T.Vector3(...step), 0.001)])
      })
      for (const [node, world] of motion) {
        node.position.copy(node.parent ? node.parent.worldToLocal(world) : world)
        node.updateMatrix()
        node.updateWorldMatrix(false, true)
      }
    }
    const include = new Set(only),
      aim = new Set(focus),
      all = new T.Box3(),
      frame = new T.Box3(),
      found = new Set<string>()
    const anisotropy = Math.min(16, r.capabilities.getMaxAnisotropy())
    const keyOf = (node: T.Object3D | null): string => {
      while (node) {
        if (node.userData.partscopeId) return String(node.userData.partscopeId)
        node = node.parent
      }
      return ''
    }
    root.traverse((o) => {
      if (!isMesh(o)) return
      const key = keyOf(o)
      o.visible =
        (!include.size || include.has(key)) &&
        (!Array.isArray(o.material) && o.material.userData?.partscopeMark) !== 'sample'
      if (!o.visible) return
      o.material = Array.isArray(o.material)
        ? o.material.map((m) => packageFinish(surfaces, m))
        : packageFinish(surfaces, o.material)
      o.castShadow = Array.isArray(o.material) || !o.material.transparent
      o.receiveShadow = true
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        caseGlass(mat)
        if (!isStandard(mat)) continue
        if (!lights) mat.emissiveIntensity = 0
        for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.emissiveMap])
          if (t) t.anisotropy = anisotropy
      }
      o.geometry.computeBoundingBox()
      if (!o.geometry.boundingBox) throw Error('Missing mesh bounds')
      const box = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
      all.union(box)
      if (!aim.size || aim.has(key)) {
        frame.union(box)
        found.add(key)
      }
    })
    if (frame.isEmpty()) throw Error('选中范围在当前 GLB 中没有可见实体')
    const mid = frame.getCenter(new T.Vector3()),
      size = frame.getSize(new T.Vector3())
    anchor.position.copy(mid).negate()
    const directions: Record<string, number[]> = {
      top: [0, 0, 1],
      bottom: [0, 0, -1],
      front: [0, -1, 0],
      north: [0, 1, 0],
      side: [1, 0, 0],
      left: [-1, 0, 0],
      hero: [-0.58, -0.45, 1],
      inboard: [0.55, -0.45, 1],
      rear: [-0.38, -0.52, -1],
      low: [-0.75, -1, 0.43],
      rim: [0.72, 0.18, 0.65],
    }
    const dir = new T.Vector3(...(custom || directions[angle] || [-0.58, -0.45, 1])).normalize()
    if (dir.lengthSq() < 0.5) throw Error('请指定观察方向')
    const camera = new T.PerspectiveCamera(27, height ? width / height : 1, 0.00005, 5)
    if (Math.abs(dir.z) < 0.01) camera.up.set(0, 0, 1)
    if (angle === 'bottom') camera.up.set(0, 1, 0)
    if (up) {
      const axis = new T.Vector3(...up).normalize()
      if (Math.abs(axis.dot(dir)) > 0.99999) throw Error('机位与朝上方向平行')
      camera.up.copy(axis)
    }
    camera.position.copy(dir)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const rot = new T.Matrix4().extractRotation(camera.matrixWorldInverse)
    let dist = 0
    const slope = Math.tan((camera.fov * Math.PI) / 360)
    for (let i = 0; i < 8; i++) {
      const p = new T.Vector3(...size.toArray().map((v, k) => v * (i & (1 << k) ? 0.5 : -0.5))).applyMatrix4(
        rot,
      )
      dist = Math.max(dist, p.z + (1.1 * Math.max(Math.abs(p.x) / camera.aspect, Math.abs(p.y))) / slope)
    }
    camera.position.copy(dir).multiplyScalar(dist)
    camera.near = Math.max(0.00004, dist - size.length() * 0.56)
    // A view into a socket with the cover removed intentionally excludes
    // nearby foreground parts. Whole-product views retain the original depth.
    if (aim.size) camera.near = Math.max(0.00004, dist * 0.08)
    camera.far = Math.max(0.2, dist + all.getSize(new T.Vector3()).length() * 1.25)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    scene.updateMatrixWorld(true)
    const span = Math.max(0.045, Math.min(0.46, Math.max(...size.toArray()) * 1.16))
    const state = {
      ao: !flat,
      gi: !flat,
      rgb: lights,
      ev: exposure,
      yaw,
      paper: false,
      clay: false,
      lighting: { bloom: 65 },
    }
    let finish!: () => void, ready!: (ok: boolean) => void
    const settled = new Promise<void>((ok) => (finish = ok)),
      env = new Promise<boolean>((ok) => (ready = ok))
    rig = studio(
      r,
      scene,
      camera,
      state,
      { mm: true, shadowRadius: span, samples: 8, light: lights ? () => {} : undefined, finished: finish },
      ready,
      0.001,
    )
    const ibl = await env
    if (!ibl) throw Error('影棚 HDR 资源未加载')
    await rig.warm()
    rig.render(false)
    if (rig.hdr) await settled
    if (r.getContext().isContextLost()) throw Error('WebGL 设备已丢失')
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    const g = c.getContext('2d')
    if (!g) throw Error('Missing 2D canvas')
    const bg = g.createLinearGradient(0, 0, 0, height)
    bg.addColorStop(0, '#172433')
    bg.addColorStop(0.63, '#293543')
    bg.addColorStop(1, '#182432')
    g.fillStyle = bg
    g.fillRect(0, 0, width, height)
    g.drawImage(r.domElement, 0, 0)
    return {
      url: c.toDataURL('image/png'),
      ibl,
      hdr: !!rig.hdr,
      parts: found.size,
      sizeMM: size.toArray().map((x) => +(x * 1000).toFixed(3)),
    }
  } finally {
    rig?.dispose()
    surfaces.dispose()
    r.dispose()
    r.forceContextLoss()
  }
}
