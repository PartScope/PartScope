import type { MeshPhysicalMaterial } from 'three'
import * as T from 'three'
import { isMesh } from './objects.ts'
type SurfaceLayout = Record<string, [number, number, number, number]>

// Preserve planar surfaces on machined caps. Weld only geometric normals
// (never UVs or material boundaries) and weight by corner angle and area.
function weightedNormals(g: T.BufferGeometry) {
  const pos = g.getAttribute('position'),
    norm = g.getAttribute('normal')
  if (g.index || !pos || !norm) return
  const groups = new Map<string, { index: number; normal: T.Vector3; w: number }[]>(),
    a = new T.Vector3(),
    b = a.clone(),
    c = a.clone(),
    u = a.clone(),
    v = a.clone()
  for (let i = 0; i < pos.count; i += 3) {
    for (let j = 0; j < 3; j++) {
      const k = i + j
      a.fromBufferAttribute(pos, k)
      b.fromBufferAttribute(pos, i + ((j + 1) % 3))
      c.fromBufferAttribute(pos, i + ((j + 2) % 3))
      u.subVectors(b, a)
      v.subVectors(c, a)
      const angle = u.angleTo(v),
        n = u.cross(v),
        magnitude = n.length()
      if (magnitude < 1e-9) continue
      const key = [a.x, a.y, a.z].map((t) => Math.round(t * 1e4)).join('/')
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push({ index: k, normal: n.clone().normalize(), w: angle * Math.sqrt(magnitude) })
    }
  }
  for (const adjacent of groups.values()) {
    for (const item of adjacent) {
      if (Math.abs(item.normal.z) > 0.99999) {
        norm.setXYZ(item.index, 0, 0, Math.sign(item.normal.z))
        continue
      }
      a.setScalar(0)
      for (const other of adjacent)
        if (other.normal.dot(item.normal) > 0.61) a.addScaledVector(other.normal, other.w)
      a.normalize()
      norm.setXYZ(item.index, a.x, a.y, a.z)
    }
  }
  norm.needsUpdate = true
}
function grain(size: number, finish: string, seed: number) {
  let v = seed
  const rnd = () => (v = (Math.imul(v, 1664525) + 1013904223) >>> 0) / 4294967296
  const height = new Float32Array(size * size),
    p = new Uint8Array(size * size * 4),
    rock = finish === 'brush'
  const strokes = Array.from({ length: size }, () => rnd() - 0.5)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      height[i]! = rock
        ? strokes[y]! * 0.7 + (rnd() - 0.5) * 0.26 + 0.125 * Math.sin(((x + 2 * y) * Math.PI * 10) / size)
        : (rnd() - 0.5) * 0.86
    }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const sx = (height[y * size + ((x + 1) % size)]! - height[i]!) * 0.74
      const sy = (height[((y + 1) % size) * size + x]! - height[i]!) * 0.74
      const norm = 1 / Math.sqrt(1 + sx * sx + sy * sy)
      p[i * 4] = 128 + sx * norm * 127
      p[i * 4 + 1] = 128 + sy * norm * 127
      p[i * 4 + 2] = 128 + 127 * norm
      p[i * 4 + 3] = Math.max(10, Math.min(255, 197 + height[i]! * 97 + (rnd() - 0.5) * 15))
    }
  const t = new T.DataTexture(p, size, size, T.RGBAFormat)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}
function occlusion(layout?: SurfaceLayout) {
  // Contact print of the actual cover footprints in PCB UV space. It fades
  // during disassembly, leaving dynamic occlusion to the depth pass.
  const c = typeof document === 'undefined' ? new OffscreenCanvas(800, 987) : document.createElement('canvas')
  c.width = 800
  c.height = 987
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('Cannot initialize surface shading')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 800, 987)
  if (layout)
    for (const [x, y, w, h] of Object.values(layout)) {
      for (const [r, v] of [
        [26, 0.25],
        [10, 0.35],
        [3, 0.32],
      ] as const) {
        ctx.fillStyle = 'rgba(0,0,0,' + v + ')'
        ctx.shadowBlur = r
        ctx.shadowColor = 'rgba(0,0,0,.89)'
        ctx.fillRect(x + 1, y + 1, w - 2, h - 2)
      }
    }
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.NoColorSpace
  t.anisotropy = 4
  return t
}

export function finishModel(
  model: { group: T.Object3D; settings: { mm?: boolean; diffuser?: T.Object3D } },
  layout?: SurfaceLayout,
) {
  const { group, settings } = model
  const brush = grain(512, 'brush', 113),
    mold = grain(256, 'mold', 177),
    detail = grain(256, 'brush', 5673)
  const ao = occlusion(layout)
  const fade = { value: 1 }
  const converted = new Map<string, MeshPhysicalMaterial>(),
    old = new Set<T.Material>()
  const registry: MeshPhysicalMaterial[] = []
  // Keep linear reflectance values bounded. Glossy faces use procedurally
  // generated tangent normals in two bands and a packed roughness channel.
  function change(m: T.Material, mesh: T.Mesh): T.Material {
    if (
      !mesh.parent ||
      !(
        m instanceof T.MeshStandardMaterial ||
        m instanceof T.MeshBasicMaterial ||
        m instanceof T.MeshPhongMaterial ||
        m instanceof T.MeshLambertMaterial
      )
    )
      return m
    const metallic = m instanceof T.MeshStandardMaterial ? m.metalness : 0
    const ink = !!m.map
    if (m.userData?.finish || mesh === settings.diffuser || m.userData?.nativePhysical || m.transparent)
      return m
    const key = m.id + ':' + mesh.parent.name + ':' + mesh.geometry.type
    const cached = converted.get(key)
    if (cached) return cached
    const label = mesh.parent.name,
      board = ink && label === 'base' && layout,
      armor = ink && ['vrm', 'chipset', 'storage', 'fans', 'backFan', 'io-trim'].includes(label)
    const metal =
      armor ||
      (!ink && (metallic > 0.5 || (['vrm', 'storage', 'chipset'].includes(label) && metallic === 0.26)))
    const chroma = m.color.clone()
    const brass = metal && !ink && chroma.r > chroma.b * 1.5
    const isBlack = !ink && !metal && chroma.r + chroma.g + chroma.b < 0.12
    let rough = board
      ? 0.47
      : armor
        ? 0.405
        : ink
          ? 0.48
          : Math.max(0.245, m instanceof T.MeshStandardMaterial ? m.roughness : 0.54)
    if (isBlack) rough = 0.57
    const n = new T.MeshPhysicalMaterial({
      name: board ? 'Solder mask' : armor ? 'Anodized aluminum' : metal ? 'Metal' : 'Polymer',
      color: ink ? 0xffffff : chroma,
      map: m.map || null,
      metalness: board ? 0.12 : armor ? 0.61 : ink ? 0.26 : metal ? Math.max(0.78, metallic) : 0.04,
      roughness: rough,
      ior: board ? 1.54 : metal ? 1.49 : 1.51,
      clearcoat: board ? 0.16 : armor ? 0.07 : 0,
      clearcoatRoughness: board ? 0.36 : 0.31,
      anisotropy: metal && !brass ? (armor ? 0.45 : 0.26) : 0,
      anisotropyRotation: Math.PI * 0.5,
      side: m.side,
      alphaTest: m.alphaTest,
      depthWrite: m.depthWrite,
      depthTest: m.depthTest,
    })
    if (m.name === 'rearMask') {
      n.clearcoat = 0.035
      n.roughness = 0.62
      n.metalness = 0.03
      n.ior = 1.43
    } else if (board) {
      n.aoMap = ao
      n.aoMapIntensity = 0.56
      registry.push(n)
    }
    if (isBlack) n.color.multiplyScalar(1.3)
    if (metal && !ink && !brass) n.color.multiplyScalar(0.89)
    if (settings.mm) {
      n.roughness = rough
      if (!metal && !ink) {
        n.metalness = metallic
        n.ior = 1.5
      }
      if (label === 'base' && !metal && !ink) {
        n.clearcoat = 0.085
        n.clearcoatRoughness = 0.44
      }
    }
    const stock = metal ? brush : mold
    n.normalMap = stock
    const milled = settings.mm && metal && mesh.geometry.type === 'ExtrudeGeometry'
    n.normalScale.setScalar(milled ? 0.15 : metal ? 0.083 : 0.06)
    n.onBeforeCompile = (shader) => {
      shader.uniforms.secondaryGrain = { value: detail }
      shader.uniforms.grainSpan = {
        value: ink
          ? new T.Vector2(7, 8.5)
          : milled
            ? new T.Vector2(0.16, 0.23)
            : mesh.geometry.type === 'ExtrudeGeometry'
              ? new T.Vector2(5, 6)
              : new T.Vector2(0.66, 0.66),
      }
      shader.uniforms.relief = { value: metal ? 0.055 : 0.028 }
      shader.fragmentShader =
        'uniform sampler2D secondaryGrain;uniform vec2 grainSpan;uniform float relief;\n' +
        shader.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            `
      #include <roughnessmap_fragment>
      vec2 finishUV=vNormalMapUv*grainSpan;
      vec4 micro=texture2D(normalMap,finishUV);
      vec4 fine=texture2D(secondaryGrain,finishUV*vec2(3.6,2.3));
      roughnessFactor=clamp(roughnessFactor+(micro.a-.77)*.155+(fine.a-.77)*.115,.21,.93);
    `,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `
   vec3 scratch=micro.xyz*2.-1.;
      scratch.xy=scratch.xy*normalScale+(fine.xy*2.-1.)*relief;
      normal=normalize(tbn*normalize(scratch));
    `,
          )
      if (ink)
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          `
      #include <map_fragment>
      vec3 localMean=texture2D(map,vMapUv,3.).rgb;
      float broad=max(0.,dot(localMean,vec3(.2126,.7152,.0722)));
      // Partial de-lighting of low-frequency contrast. Keep printed legends.
      vec3 flatAlbedo=diffuseColor.rgb*clamp(.96*pow(.16/(broad+.035),.14),.69,1.32);
      diffuseColor.rgb=clamp(flatAlbedo,vec3(.009),vec3(.88));
    `,
        )
    }
    n.customProgramCacheKey = () => (ink ? 'photo-reflectance-2' : 'solid-finish-2')
    converted.set(key, n)
    old.add(m)
    return n
  }
  group.traverse((mesh) => {
    if (!isMesh(mesh)) return
    if (mesh.geometry.type === 'ExtrudeGeometry' || mesh.geometry.type === 'RoundedBoxGeometry')
      weightedNormals(mesh.geometry)
    mesh.castShadow =
      !(mesh.material instanceof T.MeshPhysicalMaterial && mesh.material.transmission) &&
      mesh.geometry.type !== 'PlaneGeometry' &&
      !mesh.parent?.userData.showFor
    mesh.receiveShadow = true
    mesh.frustumCulled = true
    if (Array.isArray(mesh.material)) mesh.material = mesh.material.map((m) => change(m, mesh))
    else mesh.material = change(mesh.material, mesh)
  })
  for (const m of old) m.dispose()
  return {
    update(value: number, hide: boolean) {
      fade.value = 1 - value
      for (const m of registry) m.aoMapIntensity = hide ? 0 : 0.54 * fade.value
    },
    dispose() {
      ;[brush, mold, ao, detail].forEach((t) => t.dispose())
    },
  }
}
