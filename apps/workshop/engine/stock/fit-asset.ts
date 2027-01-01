import type { ModelData, ModelProfile, BoardInfo, RigFields } from '@partscope/fit/types'
import type { ChassisSpec, RegisteredChassis } from '@partscope/contract/chassis'
import { at } from '../coordinates.ts'
import { need } from '../util.ts'
// Lower-cost derivative for whole-PC views only. Always read the reviewed
// assembly, never the other way around. Keep mounting references, sockets
// and removable lids separate when batching the static, closed assembly.
import type {
  Accessor as GltfAccessor,
  Document as GltfDocument,
  Mesh as GltfMesh,
  Node as GltfNode,
  Scene,
  Primitive,
  mat4,
} from '@gltf-transform/core'
import { NodeIO, Logger, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions'
import { join, dedup, prune, weld, reorder, quantize } from '@gltf-transform/functions'
import { gzipSync } from 'node:zlib'
import { MeshoptEncoder, MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer'
import sharp from 'sharp'
import { Box3, Matrix4, Vector3 } from 'three'
import validator from 'gltf-validator'
import { moduleOptions } from '@partscope/fit/cooling'
import { socketCovers } from '@partscope/fit/cpu-seat'
import { reference, x16Size } from '@partscope/fit/pcie'

import { reduceFitPrimitive, keepFrame, assertFitSurface } from './fit-surface.ts'
export const version = 'fit-11'

// An assembly can be generated from a catalog profile or a fitted part.
// Read only the fields that name mesh owners and moving components.
type OwnerSet = { ids: string[] }
type DriveOwner = Partial<NonNullable<ModelProfile['drives']>[number]> & {
  id?: string
  hide?: string[]
  members?: string[]
}
type CaseMounts = Pick<ChassisSpec, 'mounts' | 'groups' | 'boardSlides'>
interface FitProfile extends Partial<
  Pick<RegisteredChassis, 'profiles' | 'editions' | 'groups' | 'boardSlides'>
> {
  targets?: Record<string, string>
  pcbId?: string
  edge?: { id?: string }
  drives?: DriveOwner[]
  rules?: BoardInfo['rules']
  extension?: { members?: string[] }
  extensions?: { members?: string[] }[]
  coolerClips?: string[]
  shellOff?: OwnerSet
  expansionSlots?: { id: string; coverParts?: string[]; removableParts?: string[] }[]
  pegMount?: { kind: string }
  mounts?: CaseMounts['mounts'] | readonly object[]
  modules?: OwnerSet[] | RigFields['modules']
  bridge?: OwnerSet & { fasteners?: OwnerSet[] }
  fixedParts?: string[]
  fanParts?: string[]
  clipParts?: string[]
  fitHidden?: string[]
  trays?: { id?: string; hide?: string[] }[]
  radiator?: { parts?: string[] }
  rotors?: OwnerSet[]
  layout?: string
}
interface AssetData extends Pick<ModelData, 'inserts' | 'spin'> {
  skill?: Pick<NonNullable<ModelData['skill']>, 'defaultHidden' | 'boardPoses'>
  components?: { id: string; kind?: string; material?: string; size?: number[] }[]
  views?: { defaultHidden?: string[] }
  rotors?: OwnerSet[]
}
interface InterfaceRow {
  node: GltfNode
  prim: Primitive
  id: string
  box: Box3
  board: boolean
  rear: boolean
}
function ownerId(node: GltfNode) {
  const id = node.getExtras().partscopeId
  return (typeof id === 'string' && id) || node.getName()
}
function positions(prim: Primitive) {
  const p = prim.getAttribute('POSITION')
  need(p, 'Missing mesh positions')
  return p
}

// join() changes the destination coordinate frame. In glTF-Transform 4.x
// its tangent multiply can read the just-written x component when computing
// y. Transport a private copy in world space through the join. Re-express
// it in the surviving node's frame before welding or quantizing anything.
const WORLD_TANGENT = '_PARTSCOPE_WORLD_TANGENT'
function transport(doc: GltfDocument, src: GltfAccessor, matrix: Matrix4) {
  const determinant = matrix.determinant()
  if (!Number.isFinite(determinant) || !determinant) throw Error('Invalid tangent coordinate frame')
  const hand = Math.sign(determinant),
    dir = new Vector3(),
    v: [number, number, number, number] = [0, 0, 0, 0]
  const dst = doc
    .createAccessor()
    .setBuffer(src.getBuffer())
    .setType('VEC4')
    .setArray(new Float32Array(src.getCount() * 4))
  for (let i = 0; i < src.getCount(); i++) {
    src.getElement(i, v)
    dir.fromArray(v).transformDirection(matrix)
    if (!(dir.lengthSq() > 0.9999) || Math.abs(v[3]) !== 1) throw Error('Invalid tangent at vertex ' + i)
    dir.toArray(v)
    v[3] *= hand
    dst.setElement(i, v)
  }
  return dst
}
function stageTangents(doc: GltfDocument, mesh: GltfMesh, matrix: number[]) {
  const prims = mesh.listPrimitives()
  if (!prims.some((p) => p.getAttribute('TANGENT'))) return mesh
  const copy = mesh.clone(),
    world = new Matrix4().fromArray(matrix)
  for (const p of prims) {
    const t = p.getAttribute('TANGENT')
    if (!t) continue
    if (p.getAttribute(WORLD_TANGENT)) throw Error('Reserved tangent attribute in source')
    copy.removePrimitive(p).addPrimitive(
      p
        .clone()
        .setAttribute('TANGENT', null)
        .setAttribute(WORLD_TANGENT, transport(doc, t, world)),
    )
  }
  return copy
}
function restoreTangents(doc: GltfDocument, scene: Scene) {
  scene.traverse((node) => {
    for (const p of node.getMesh()?.listPrimitives() || []) {
      const t = p.getAttribute(WORLD_TANGENT)
      if (t)
        p.setAttribute(WORLD_TANGENT, null).setAttribute(
          'TANGENT',
          transport(doc, t, new Matrix4().fromArray(node.getWorldMatrix()).invert()),
        )
    }
  })
}
// GPU packages may mix the bracket, its markings and all the I/O sockets
// in a single mesh. Select mechanical primitives before join() can combine
// them with unrelated objects. The x16 tongue itself defines the local
// insertion plane, including on cards with a separate PCIe daughterboard.
function cardInterfaces(scene: Scene, profile: FitProfile | null | undefined, data?: AssetData) {
  const components = new Map((data?.components || []).map((o) => [o.id, o]))
  const edgeIds = new Set(
    [profile?.edge?.id, 'x16', 'X16', 'pcie-adapter-edge', 'card-edge', 'edge', 'EDGE'].filter(Boolean),
  )
  const rows: InterfaceRow[] = [],
    exact = new Map<GltfNode, { id: string; primitives: Set<Primitive> }>(),
    tongue = new Box3()
  const mark = ({ node, prim, id }: InterfaceRow) => {
    const entry = exact.get(node) ?? { id, primitives: new Set<Primitive>() }
    entry.primitives.add(prim)
    exact.set(node, entry)
  }
  scene.traverse((node) => {
    const mesh = node.getMesh()
    if (!mesh) return
    let owner: GltfNode | null = node
    while (
      owner &&
      !owner.getExtras()?.partscopeId &&
      !components.has(owner.getName()) &&
      !edgeIds.has(owner.getName())
    )
      owner = owner.getParentNode()
    const id = (owner && ownerId(owner)) || node.getName()
    const kind = components.get(id)?.kind ?? ''
    const edge =
      edgeIds.has(id) ||
      (kind === 'contact' && components.get(id)?.size?.every((s, i) => Math.abs(s - at(x16Size, i)) < 0.15))
    const board = kind === 'base' || kind === 'pcb' || /^(?:base|pcb|pcie-adapter|substrate)$/i.test(id)
    const rear =
      /^(?:guard|mount|socket|connector)$/.test(kind) || /bracket|shield|^ports$|^display-card$/i.test(id)
    if (!edge && !board && !rear) return
    const matrix = new Matrix4().fromArray(node.getWorldMatrix())
    for (const prim of mesh.listPrimitives()) {
      const p = positions(prim)
      const box = new Box3(
        new Vector3(...p.getMinNormalized([])),
        new Vector3(...p.getMaxNormalized([])),
      ).applyMatrix4(matrix)
      box.min.multiplyScalar(1000)
      box.max.multiplyScalar(1000)
      const row = { node, id, prim, box, board, rear }
      if (edge) {
        tongue.union(box)
        mark(row)
      } else rows.push(row)
    }
  })
  const size = tongue.getSize(new Vector3())
  if (tongue.isEmpty() || size.toArray().some((s, i) => Math.abs(s - at(x16Size, i)) > 0.2)) return exact
  const edge = tongue.getCenter(new Vector3())
  const face = edge.x - reference.keyToTipX - reference.keyToFace
  const meetsTongue = (row: InterfaceRow) => {
    // Large banks of copper vias can have nearly the same bounds as the
    // substrate. A physical edge cut has vertices at the tongue shoulders.
    const coords = positions(row.prim),
      m = new Matrix4().fromArray(row.node.getWorldMatrix())
    const v = new Vector3(),
      p: number[] = []
    for (let i = 0; i < coords.getCount(); i++) {
      coords.getElement(i, p)
      v.fromArray(p).applyMatrix4(m).multiplyScalar(1000)
      if (
        Math.abs(v.y - tongue.max.y) < 0.5 &&
        (Math.abs(v.x - tongue.min.x) < 0.5 || Math.abs(v.x - tongue.max.x) < 0.5)
      )
        return true
    }
    return false
  }
  for (const row of rows) {
    const { min, max } = row.box,
      span = row.box.getSize(new Vector3())
    // A physical substrate continues the connector across its top seam.
    // Exclude silkscreen planes and copper patches remote from the slot.
    if (
      row.board &&
      span.z >= 0.85 &&
      span.z <= size.z + 0.12 &&
      Math.abs((min.z + max.z) / 2 - edge.z) < 0.2 &&
      min.y <= tongue.max.y + 0.3 &&
      max.y >= tongue.max.y &&
      min.x <= tongue.min.x + 0.3 &&
      max.x >= tongue.max.x - 0.3 &&
      meetsTongue(row)
    )
      mark(row)
    if (!row.rear) continue
    // CEM bearing sheet, folded returns, lower guide tabs and port mouths.
    // Keep the rear lips, not the field of pins and components behind them.
    const sheet =
      min.x < face + 1 && max.x > face - 12 && max.x < face + 4 && span.x > 0.1 && span.x < 16 && span.z > 7
    const mouth =
      Math.abs(min.x - face) < 1.25 &&
      span.x > 1.5 &&
      span.x < 18 &&
      span.y > 4 &&
      span.y < 110 &&
      span.z > 2.5
    if (sheet || mouth) mark(row)
  }
  return exact
}
async function validateFit(bytes: Uint8Array) {
  const { issues } = await validator.validateBytes(
    new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length),
    { maxIssues: 0 },
  )
  if (issues.numErrors)
    throw Error(
      'Invalid fit geometry: ' + JSON.stringify(issues.messages.filter((m) => m.severity === 0).slice(0, 3)),
    )
}
// Exporters must retain the owner IDs that the installed view can hide.
export function removableOwners(info?: FitProfile | null) {
  const owners = new Set([
    ...(Array.isArray(info?.drives)
      ? info.drives
          .flatMap((d) => [d?.id, ...(d?.hide || []), ...(d?.members || [])])
          .filter((id): id is string => !!id)
      : []),
    ...(info?.rules?.frame?.replaceableILM || []),
    ...(info?.extension?.members || []),
    ...(info?.extensions || []).flatMap((e) => e.members || []),
    ...(info?.coolerClips || []),
    ...(info?.shellOff?.ids || []),
    ...(info?.expansionSlots || []).flatMap((s) => [...(s.coverParts || []), ...(s.removableParts || [])]),
  ])
  // Different faces may use the same slot number. Keep the physical IDs.
  if (info?.pegMount?.kind === 'rear-direct')
    for (const slot of info.expansionSlots || []) owners.add(slot.id)
  const add = (ids?: string[]) => {
    for (const id of ids || []) owners.add(id)
  }
  const register = (spec?: Partial<CaseMounts> | FitProfile | null) => {
    if (!spec?.mounts || !('gpu' in spec.mounts)) return
    const m = spec.mounts
    for (const p of m?.board?.posts || []) owners.add(p.id)
    if (!m?.gpu) return
    const { covers, rearDirect, riser, receiver } = m.gpu
    add(Object.values(spec.groups || {}).flat())
    add(covers?.flat())
    add(rearDirect?.frontCovers?.flat())
    add(riser?.direct?.covers?.flat())
    for (const w of receiver?.windows || []) add(w.lock?.screws)
    for (const slide of spec.boardSlides || []) add(slide.owners)
    if (riser)
      add([
        riser.owner,
        riser.host.owner,
        ...(riser.host.follow?.ids || []),
        ...(riser.host.covers || []).flatMap((c) => c.ids),
      ])
    for (const part of [
      ...(riser?.positions || []),
      ...(m.psu?.positions || []),
      ...(m.fans || []),
      ...(m.radiators || []),
    ]) {
      if ('hide' in part) add(part.hide)
      if ('show' in part) add(part.show)
      if ('retain' in part) add(part.retain)
      if ('move' in part) add(part.move)
      if ('installed' in part) add(part.installed)
      if ('moves' in part) for (const move of part.moves || []) add(move.ids)
    }
  }
  register(info)
  for (const e of info?.editions?.options || []) add(e.hide)
  for (const option of info?.profiles?.options || []) {
    add(option.hide)
    for (const move of option.moves || []) add(move.ids)
    register(option.spec)
  }
  return [...owners]
}

export async function buildFitAsset(
  bytes: Uint8Array,
  kind: string,
  profile?: FitProfile | null,
  removable: string[] = [],
  data?: AssetData,
) {
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready, MeshoptDecoder.ready])
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
  io.setLogger(new Logger(Logger.Verbosity.ERROR))
  const doc = await io.readBinary(bytes),
    root = doc.getRoot(),
    scene = root.listScenes()[0]
  if (!scene || root.listAnimations().length || root.listSkins().length)
    throw Error('Expected a static component assembly')
  const accurate = new Set(
    kind === 'board'
      ? ['PCB', 'pcb', profile?.pcbId, profile?.targets?.back, profile?.targets?.cpu].filter(
          (id): id is string => !!id,
        )
      : [],
  )
  // DIMM keys and socket contact rows have sub-millimetre clearances.
  // Preserve the bearing surfaces in the installed asset as well as the atlas.
  if (kind === 'ram') for (const key of ['PCB', 'pcb', 'edge', 'EDGE', 'contacts']) accurate.add(key)
  if (kind === 'cpu')
    for (const key of ['lands', 'contacts', 'substrate', 'ihs', 'carrier']) accurate.add(key)
  // A single-sided M.2 is seated at the substrate end and pad mid-plane.
  // Keep these owners at full precision even when the rest of the drive is batched.
  if (kind === 'ssd') {
    for (const key of [
      'pcb',
      'PCB',
      'board',
      'm2',
      'm-key',
      'tail',
      'edge',
      'mount',
      'test',
      'contacts',
      'fingers',
      'interface',
      'connector',
    ])
      accurate.add(key)
    for (const c of data?.components || [])
      if (
        c.id &&
        /(pcb|board|contacts?|edge|finger|mount|label|sticker|decal|seal|foil|insulator|plating)/i.test(c.id)
      )
        accurate.add(c.id)
  }
  // An attached PCB can carry drilled vias as small as those on its host.
  // Preserve each declared substrate owner before joining static surfaces.
  if (kind === 'board' || kind === 'ram')
    for (const c of data?.components || [])
      if (c.id && c.material === 'pcb' && (c.kind === 'base' || c.kind === 'pcb')) accurate.add(c.id)
  const rearBoard = kind === 'board' && profile?.targets?.peg && removable.includes(profile.targets.peg)
  if (rearBoard) for (const owner of removable) accurate.add(owner)
  // Each rear bracket is an independent mesh, even in a reduced GPU.
  if (kind === 'gpu')
    for (const option of moduleOptions(data?.inserts)) for (const id of option.ids) accurate.add(id)
  const rotating = new Set([...(data?.spin || []), ...(data?.rotors || []).flatMap((r) => r.ids || [])])
  const fasteners = (profile?.drives || [])
    .flatMap((d) => [
      d.cover,
      ...(d.coverParts || []),
      ...Object.values(d.hideByLength || {}).flat(),
      ...Object.values(d.moveByLength || {}).flat(),
    ])
    .filter(Boolean)
  const separate = new Set([
    ...accurate,
    ...removable,
    ...rotating,
    ...(data?.skill?.defaultHidden || []),
    ...(data?.views?.defaultHidden || []),
    ...socketCovers(data, profile ?? undefined),
    'x16',
    'X16',
    'pcie-adapter-edge',
    'edge',
    'EDGE',
    'contacts',
    'interface',
    ...fasteners,
  ])
  // A complete DIMM kit has several edge datums. Retain their owners,
  // including the fasteners whose separation follows the selected sockets.
  const memoryOwners =
    kind === 'ram' && Array.isArray(profile?.modules)
      ? [...profile.modules, profile.bridge, ...(profile.bridge?.fasteners || [])].flatMap(
          (q) => q?.ids || [],
        )
      : []
  for (const id of memoryOwners) separate.add(id)
  // Meshes in a perforated case are shared across hole rows. Flattening
  // destroys sharing, and decimation can close the holes or move their lips.
  // Keep the reviewed instances and named removable subassemblies verbatim.
  if (['chassis', 'cooler', 'fan', 'bay', 'aic', 'support'].includes(kind)) {
    const ids = new Set<string>()
    let triangles = 0,
      primitives = 0
    scene.traverse((node) => {
      const meshes = node.getMesh()?.listPrimitives() || []
      if (meshes.length)
        for (let owner: GltfNode | null = node; owner; owner = owner.getParentNode()) ids.add(ownerId(owner))
      for (const p of meshes) {
        triangles += (p.getIndices()?.getCount() || positions(p).getCount()) / 3
        primitives++
      }
    })
    const mounted =
      kind === 'chassis'
        ? removableOwners(profile)
        : [
            ...(profile?.fixedParts || []),
            ...(profile?.fanParts || []),
            ...(profile?.clipParts || []),
            ...(profile?.fitHidden || []),
            ...(profile?.shellOff?.ids || []),
            ...(profile?.trays || []).flatMap((tray) => tray.hide || []),
            ...(profile?.radiator?.parts || []),
            ...(profile?.rotors || []).flatMap((q) => q.ids),
          ]
    for (const key of mounted) if (!ids.has(key)) throw Error('Missing removable part ' + key)
    for (const key of rotating) if (!ids.has(key)) throw Error('Missing rotating part ' + key)
    if (kind === 'chassis' && (profile?.profiles || profile?.layout === 'bkb')) {
      const { inspectChassis } = await import('@partscope/contract/chassis')
      const { issues } = inspectChassis(profile, { components: [...ids].map((id) => ({ id })) })
      if (issues.length) throw Error(issues.join(' · '))
    }
    await validateFit(bytes)
    // The audit counts the unique meshes, while rendering counts each
    // instance. This branch never rewrites the source geometry.
    const { triangles: uniqueTriangles } = assertFitSurface(doc, 'source')
    const asset = gzipSync(bytes, { level: 5 })
    return {
      asset,
      stats: { bytes: asset.length, triangles: Math.round(triangles), uniqueTriangles, primitives },
    }
  }
  const groups = new Map<string, GltfNode>(),
    batch: [GltfMesh, string, mat4][] = []
  const interfaces = kind === 'gpu' ? cardInterfaces(scene, profile, data) : null
  scene.traverse((node) => {
    const mesh = node.getMesh()
    if (!mesh) return
    let parent: GltfNode | null = node
    while (parent && !separate.has(ownerId(parent))) parent = parent.getParentNode()
    const key = (parent && ownerId(parent)) || 'static',
      matrix = node.getWorldMatrix()
    const keep = interfaces?.get(node)
    if (!keep) {
      batch.push([mesh, key, matrix])
      return
    }
    // Never split an animated, hidden or removable owner across draw groups.
    const id = parent ? key : keep.id
    accurate.add(id)
    if (parent || keep.primitives.size === mesh.listPrimitives().length) {
      batch.push([mesh, id, matrix])
      return
    }
    const precise = mesh.clone(),
      rest = mesh.clone()
    // Mesh.clone() shares primitive objects. Per-mesh quantization rewrites
    // them in place, so repeated sockets must own their own primitives.
    for (const p of mesh.listPrimitives()) {
      precise.removePrimitive(p)
      rest.removePrimitive(p)
      const dst = keep.primitives.has(p) ? precise : rest
      dst.addPrimitive(p.clone())
    }
    batch.push([precise, id, matrix], [rest, key, matrix])
  })
  for (const [source, key, matrix] of batch) {
    let group = groups.get(key)
    if (!group) {
      group = doc.createNode(key).setExtras({ partscopeId: key })
      groups.set(key, group)
      scene.addChild(group)
    }
    group.addChild(
      doc
        .createNode()
        .setMesh(stageTangents(doc, source, matrix))
        .setMatrix(matrix),
    )
  }
  const keepGroups = new Set(groups.values())
  for (const child of scene.listChildren()) if (!keepGroups.has(child)) scene.removeChild(child)
  for (const ext of root.listExtensionsUsed())
    if (['KHR_materials_variants'].includes(ext.extensionName)) ext.dispose()
  // Whole-machine images are viewed at a fraction of the package inspector's
  // resolution. Normal and roughness textures stay in their original encoding.
  await doc.transform(prune())
  for (const t of root.listTextures()) {
    const image = t.getImage()
    if (!image || !['image/jpeg', 'image/png', 'image/webp'].includes(t.getMimeType())) continue
    const im = sharp(image)
    const m = await im.metadata()
    const side = kind === 'board' ? 1536 : 768
    if (Math.max(m.width, m.height) <= side) continue
    t.setImage(await im.resize(side, side, { fit: 'inside', withoutEnlargement: true }).toBuffer())
  }
  const local = new Set(root.listMeshes().filter(keepFrame))
  await doc.transform(
    dedup({ propertyTypes: [PropertyType.MATERIAL, PropertyType.TEXTURE] }),
    join({
      filter: (node: GltfNode) => {
        const mesh = node.getMesh()
        return !mesh || !local.has(mesh)
      },
    }),
  )
  restoreTangents(doc, scene)
  await doc.transform(weld())
  const reduction = { preserved: 0, retry: 0, local: local.size }
  {
    // A normalized error on a 244 mm substrate can close a 3.2 mm hole.
    // Protect every face of the substrate (including its drilled walls).
    // Splitting out that owner before join also keeps the child pads separate.
    const exact = new Set<GltfMesh>()
    for (const id of accurate)
      groups.get(id)?.traverse((n) => {
        const mesh = n.getMesh()
        if (mesh) exact.add(mesh)
      })
    for (const mesh of root.listMeshes())
      if (!exact.has(mesh))
        for (const prim of mesh.listPrimitives()) reduceFitPrimitive(prim, 0.16, reduction)
  }
  // Standard KHR_mesh_quantization + gzip works with script-src 'self'.
  // No WebAssembly bytecode or evaluator needs to run in the browser.
  await doc.transform(
    prune(),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(?!POSITION$)/, quantizeNormal: 13, quantizeTexcoord: 15 }),
  )
  // Position bounds span the entire board. Even 16-bit positions can snap
  // two points on a spring together. Preserve float32 coordinates. This
  // extension is also required for normalized integer normals and tangents.
  if (
    root
      .listMeshes()
      .some((m) =>
        m.listPrimitives().some((p) => ['NORMAL', 'TANGENT'].some((k) => p.getAttribute(k)?.getNormalized())),
      )
  )
    doc.createExtension(KHRMeshQuantization).setRequired(true)
  const asset = await io.writeBinary(doc)
  await validateFit(asset)
  const check = await io.readBinary(asset)
  assertFitSurface(check, 'encoded')
  const set = new Set(
    check
      .getRoot()
      .listNodes()
      .map((n) => n.getExtras()?.partscopeId),
  )
  for (const key of groups.keys())
    if (key !== 'static' && !set.has(key)) throw Error('Missing mounting reference ' + key)
  for (const key of rotating) if (!set.has(key)) throw Error('Missing rotating part ' + key)
  if (rearBoard)
    for (const key of removable) if (!set.has(key)) throw Error('Missing rear board owner ' + key)
  for (const key of memoryOwners) if (!set.has(key)) throw Error('Missing DIMM kit owner ' + key)
  const faces = check
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
  if (!faces.length || faces.some((p) => !p.getAttribute('POSITION')?.getCount()))
    throw Error('Fit mesh is empty')
  const triangles = Math.round(
    faces.reduce((total, p) => total + (p.getIndices()?.getCount() || positions(p).getCount()), 0) / 3,
  )
  const packed = gzipSync(asset, { level: 4 })
  return { asset: packed, stats: { bytes: packed.length, primitives: faces.length, triangles, reduction } }
}
