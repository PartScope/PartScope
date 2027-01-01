import type { Object3D, Mesh } from 'three'
import { isMesh, isInstancedMesh, isBatchedMesh } from '../objects.ts'
import * as T from 'three'

// Drawing and selection have different granularity. Keep the installed product
// tree intact for measurements, part IDs, tray clicks and undo. Only replace
// rigid opaque drawing leaves while that specific mounting is in use.
const proto = T.Object3D.prototype
type ReadyGeometry = T.BufferGeometry & {
  attributes: { position: T.BufferAttribute | T.InterleavedBufferAttribute }
}
type ReadyMesh = T.Mesh<ReadyGeometry, T.Material>
interface Entry {
  node: ReadyMesh
  matrix: T.Matrix4
}
interface Shot {
  vertices: number
  saved: number
  draw(): void
}
function eligible(o: Object3D): o is ReadyMesh {
  if (
    !isMesh(o) ||
    o.children.length ||
    isInstancedMesh(o) ||
    isBatchedMesh(o) ||
    ('isSkinnedMesh' in o && o.isSkinnedMesh) ||
    o.morphTargetInfluences ||
    o.customDepthMaterial ||
    o.customDistanceMaterial
  )
    return false
  if (
    o.layers.mask !== 1 ||
    o.onBeforeRender !== proto.onBeforeRender ||
    o.onAfterRender !== proto.onAfterRender
  )
    return false
  const m = o.material
  if (
    !m ||
    Array.isArray(m) ||
    !m.visible ||
    m.transparent ||
    ('transmission' in m && m.transmission) ||
    ('isShaderMaterial' in m && m.isShaderMaterial) ||
    m.onBeforeRender !== T.Material.prototype.onBeforeRender
  )
    return false
  const g = o.geometry,
    a = g.attributes
  if (
    !g.isBufferGeometry ||
    ('isInstancedBufferGeometry' in g && g.isInstancedBufferGeometry) ||
    !a.position ||
    g.drawRange.start ||
    g.drawRange.count < (g.index || a.position).count
  )
    return false
  return (
    !Object.keys(g.morphAttributes).length &&
    Object.keys(a).every(
      (k) =>
        ['position', 'normal', 'uv', 'uv1', 'uv2', 'color', 'tangent'].includes(k) &&
        a[k]!.itemSize <= 4 &&
        !('isInstancedBufferAttribute' in a[k]! && a[k]!.isInstancedBufferAttribute),
    )
  )
}
function stamp(o: ReadyMesh, order: number) {
  return [
    o.material.id,
    !!o.geometry.index,
    order,
    o.renderOrder,
    +o.castShadow,
    +o.receiveShadow,
    +o.frustumCulled,
    ...Object.entries(o.geometry.attributes)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => k + v.itemSize + v.normalized + v.array.constructor.name),
  ].join('/')
}
function attributes(first: T.BufferGeometry, n: number) {
  const g = new T.BufferGeometry()
  for (const [name, a] of Object.entries(first.attributes)) {
    g.setAttribute(name, new T.BufferAttribute(new Float32Array(n * a.itemSize), a.itemSize))
  }
  return g
}
function pack(list: Entry[], total: number) {
  const g = attributes(list[0]!.node.geometry, total)
  const map = Object.entries(g.attributes),
    idx = new (total > 65535 ? Uint32Array : Uint16Array)(
      list.reduce((n, { node: o }) => n + (o.geometry.index || o.geometry.attributes.position).count, 0),
    )
  let cursor = 0,
    base = 0
  const v = new T.Vector3(),
    normal = new T.Matrix3()
  for (const { node, matrix } of list) {
    const { attributes: a, index } = node.geometry
    const n = a.position.count
    normal.getNormalMatrix(matrix)
    for (const [name, target] of map) {
      const source = a[name]!
      if (name === 'position' || name === 'tangent' || name === 'normal') {
        for (let j = 0; j < n; j++) {
          v.fromBufferAttribute(source, j)
          if (name === 'position') v.applyMatrix4(matrix)
          else if (name === 'normal') v.applyNormalMatrix(normal)
          else v.transformDirection(matrix)
          target.setXYZ(base + j, v.x, v.y, v.z)
          if (name === 'tangent') target.setW(base + j, source.getW(j))
        }
      } else if (
        !source.normalized &&
        !('isInterleavedBufferAttribute' in source && source.isInterleavedBufferAttribute) &&
        !('isFloat16BufferAttribute' in source && source.isFloat16BufferAttribute)
      ) {
        target.array.set(source.array, base * source.itemSize)
      } else
        for (let j = 0; j < n; j++) {
          const t = (base + j) * source.itemSize
          target.array[t] = source.getX(j)
          target.array[t + 1] = source.getY(j)
          if (source.itemSize >= 3) target.array[t + 2] = source.getZ(j)
          if (source.itemSize === 4) target.array[t + 3] = source.getW(j)
        }
    }
    if (index) for (let j = 0; j < index.count; j++) idx[cursor++] = base + index.getX(j)
    else for (let j = 0; j < n; j++) idx[cursor++] = base + j
    base += n
  }
  g.setIndex(new T.BufferAttribute(idx, 1))
  return g
}
// The compressed whole-machine representation uses different shader programs
// from the individual components. Prime those too, while the loader can still
// stream the next item. Only metadata is needed to specialize the shader.
function canMulti(m: T.Material) {
  return (
    m.onBeforeCompile !== T.Material.prototype.onBeforeCompile &&
    /^appearance\/1(?:$|-)/.test(m.customProgramCacheKey()) &&
    !m.customProgramCacheKey().endsWith('native-metric')
  )
}
export async function warmBatches(group: T.Group, compile: (g: T.Group) => Promise<void>, multi: boolean) {
  const variants = new T.Group(),
    bins = new Map<string, { m: T.Material; repeat: Map<ReadyGeometry, number>; clip: number }>()
  group.traverseVisible((node) => {
    if (!eligible(node)) return
    const key = stamp(node, 0)
    let entry = bins.get(key)
    if (!entry) bins.set(key, (entry = { m: node.material, repeat: new Map(), clip: 0 }))
    const geom = node.geometry
    if (geom.attributes.position.count < 14000) entry.clip++
    entry.repeat.set(geom, (entry.repeat.get(geom) || 0) + 1)
  })
  for (const { m, repeat, clip } of bins.values()) {
    if (multi && clip >= 4 && canMulti(m)) {
      const sample = new T.BatchedMesh(1, 3, 3, m)
      const geo = attributes(repeat.keys().next().value!, 3)
      geo.setIndex([0, 1, 2])
      sample.addInstance(sample.addGeometry(geo))
      variants.add(sample)
      geo.dispose()
    } else if (m.onBeforeCompile === T.Material.prototype.onBeforeCompile) {
      for (const [geo, n] of repeat)
        if (n >= 3) {
          variants.add(new T.InstancedMesh(geo, m, 1))
          break
        }
    }
  }
  if (!variants.children.length) return
  try {
    await compile(variants)
  } finally {
    for (const item of variants.children) if (isInstancedMesh(item) || isBatchedMesh(item)) item.dispose()
  }
}
export function drawBatches(
  mounts: readonly { node: Object3D }[],
  motions: readonly { node: Object3D }[],
  options: { multi?: boolean; vertices?: number; opticalVertices?: number } = {},
) {
  const pivots = new Set(motions.map((p) => p.node))
  const batches: Mesh[] = []
  const sources = new Set<Object3D>()
  const proxies = new Set<Object3D>()
  // Bound extra GPU memory when several multi-million-triangle products
  // share the workbench. Repetition uses instance transforms only.
  const budget = options.vertices ?? 2200000
  const opticalBudget = options.opticalVertices ?? 2300000
  const opaque: Shot[] = [],
    optical: { vertices: number; saved: number; draw(): void }[] = []
  // Use the finite memory budget across the entire rig. A pair of large
  // panels must not displace hundreds of small components on a later board.
  function submit(list: Shot[], remaining: number) {
    list.sort((a, b) => a.vertices * b.saved - b.vertices * a.saved)
    for (const shot of list) {
      if (shot.vertices > remaining) continue
      shot.draw()
      remaining -= shot.vertices
    }
  }
  function add(root: Object3D, mesh: T.Mesh, list: Entry[]) {
    const first = list[0]!.node
    mesh.castShadow = first.castShadow
    mesh.receiveShadow = first.receiveShadow
    mesh.frustumCulled = first.frustumCulled
    mesh.renderOrder = first.renderOrder
    mesh.name = 'PartScope · ' + (first.material.name || first.name)
    mesh.matrixAutoUpdate = false
    root.add(mesh)
    proxies.add(mesh)
    batches.push(mesh)
    for (const { node } of list) {
      node.visible = false
      sources.add(node)
    }
  }
  function collect(root: Object3D) {
    const groups = new Map<string, Entry[]>()
    const local = root.matrixWorld.clone().invert()
    function visit(node: Object3D, order: number) {
      if (!node.visible) return
      if (
        node !== root &&
        (pivots.has(node) || ('isLOD' in node && node.isLOD) || node.userData.mountedRotor)
      )
        return
      if ('isGroup' in node && node.isGroup) order = node.renderOrder
      if (node !== root && order === 0 && eligible(node)) {
        const key = stamp(node, order)
        let list = groups.get(key)
        if (!list) groups.set(key, (list = []))
        const matrix = local.clone().multiply(node.matrixWorld)
        if (matrix.determinant() > 1e-20) list.push({ node, matrix })
      }
      for (const child of node.children) visit(child, order)
    }
    visit(root, 0)
    for (const list of groups.values()) {
      if (list.length < 2) continue
      // Micrograin, resin depth and etched labels in the v1 stock shader
      // sample *object* space. Multi-draw retains each local vertex and its
      // transform. Never bake such a surface to the mount's coordinates.
      const m = list[0]!.node.material
      if (m.onBeforeCompile !== T.Material.prototype.onBeforeCompile) {
        if (!options.multi || list.length < 4 || !canMulti(m)) continue
        const ids = new Map<ReadyGeometry, number>()
        const rows = list.filter(({ node: o }) => o.geometry.attributes.position.count < 14000)
        if (rows.length < 4) continue
        let vertices = 0,
          indices = 0
        for (const {
          node: { geometry: g },
        } of rows) {
          if (ids.has(g)) continue
          ids.set(g, 0)
          vertices += g.attributes.position.count
          indices += g.index?.count || 0
        }
        if (vertices > opticalBudget) continue
        optical.push({
          vertices,
          saved: rows.length - 1,
          draw() {
            const batch = new T.BatchedMesh(rows.length, vertices, indices, m)
            batch.sortObjects = false
            batch.perObjectFrustumCulled = false
            for (const g of ids.keys()) ids.set(g, batch.addGeometry(g))
            for (const { node, matrix } of rows)
              batch.setMatrixAt(batch.addInstance(ids.get(node.geometry)!), matrix)
            add(root, batch, rows)
          },
        })
        continue
      }
      const grouped = new Map<ReadyGeometry, Entry[]>()
      for (const item of list) {
        const g = item.node.geometry
        if (!grouped.has(g)) grouped.set(g, [])
        grouped.get(g)!.push(item)
      }
      const rest: Entry[] = []
      for (const [g, items] of grouped) {
        if (items.length < 3) {
          rest.push(...items)
          continue
        }
        const mesh = new T.InstancedMesh(g, items[0]!.node.material, items.length)
        for (const [i, { matrix }] of items.entries()) mesh.setMatrixAt(i, matrix)
        add(root, mesh, items)
      }
      if (rest.length < 2 || budget <= 0) continue
      const small = rest.filter(({ node: o }) => o.geometry.attributes.position.count <= 12000)
      const vertices = small.reduce((n, { node: o }) => n + o.geometry.attributes.position.count, 0)
      if (small.length < 2 || vertices > budget) continue
      opaque.push({
        vertices,
        saved: small.length - 1,
        draw() {
          add(root, new T.Mesh(pack(small, vertices), small[0]!.node.material), small)
        },
      })
    }
  }
  function dispose() {
    for (const o of sources) o.visible = true
    for (const batch of batches) {
      batch.removeFromParent()
      if (isInstancedMesh(batch) || isBatchedMesh(batch)) batch.dispose()
      else batch.geometry.dispose()
    }
    sources.clear()
    proxies.clear()
    batches.length = 0
  }
  try {
    for (const { node } of mounts) if (node.visible && !isMesh(node)) collect(node)
    submit(opaque, budget)
    submit(optical, opticalBudget)
  } catch (e) {
    dispose()
    throw e
  }
  return {
    count: batches.length,
    saved: sources.size - batches.length,
    // Raycast the original leaves, including tray IDs and individual drives.
    pick(root: Object3D, nodes: Mesh[]) {
      function visit(node: Object3D) {
        if (proxies.has(node) || (!node.visible && !sources.has(node))) return
        if (isMesh(node)) nodes.push(node)
        for (const child of node.children) visit(child)
      }
      visit(root)
    },
    dispose,
  }
}
