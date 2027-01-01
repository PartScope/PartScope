import type { ModelOptions, RenderAsset, Anchors } from './types.ts'
import type { ModelData, MemoryInfo, AtlasAssembly, HardwareProduct, RigFields } from '@partscope/fit/types'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import type { SurfaceLibrary } from '../studio/surface.ts'
import { isMesh, isRenderable, isInstancedMesh, isTexture } from '../objects.ts'
import type { Object3D, Group } from 'three'
import { modelBuffer, modelJSON } from '../remote.ts'
import { resourceQueue } from './resource-queue.ts'
import { point3, tongueSize } from '@partscope/fit/pcie'
import { moduleOptions } from '@partscope/fit/cooling'
import { measuredFan } from '@partscope/fit/installed-ports'
import { caseProfiles } from '@partscope/fit/case-profiles'
import { riserOwners } from '@partscope/fit/riser'
import { recipeImages } from '../studio/recipe-images.ts'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { packagePlanes, packageXY, retentionParts } from '@partscope/fit/cpu-seat'
import { profileFor } from '../boards/index.ts'
import { memoryEdgeTurn, powerDatum } from '@partscope/fit/placement'
import { bindShafts } from './flow.ts'
import { radiatorKit } from './radiator.ts'
import { surfaceLibrary } from '../studio/surface.ts'
import { productOptics } from '../studio/product-optics.ts'
import { atlas, lightProfile } from '../studio/rgb-atlas.ts'
import { lampProfile } from '../studio/skillLight.ts'
import { recipeSources, guideSources } from './bounce.ts'
import { lightDevice } from './sync.ts'
import { castingFor } from '../resources.ts'

export function disposeTree(object: Object3D) {
  const freed = new Set<{ dispose(): void }>()
  function free(o: { dispose(): void }) {
    if (!o || freed.has(o)) return
    freed.add(o)
    o.dispose?.()
    if (isTexture(o)) {
      const image: unknown = o.image
      if (image && typeof image === 'object' && 'close' in image && typeof image.close === 'function')
        image.close()
    }
  }
  object.traverse((o) => {
    if (isInstancedMesh(o)) free(o)
    if (!isRenderable(o)) return
    free(o.geometry)
    for (const m of [o.material].flat().filter(Boolean)) {
      const fields: unknown[] = Object.values(m)
      for (const t of fields) if (isTexture(t)) free(t)
      free(m)
    }
  })
}
const v = () => new T.Vector3()
const box = (obj: Object3D) => new T.Box3().setFromObject(obj, true)
const idOf = (o: Object3D): string =>
  (typeof o.userData.partscopeId === 'string' && o.userData.partscopeId) || o.name
// A compact export can retain empty transform nodes while baking their
// geometry into the PCB. The same cached card must support either shell.
function hasCardParts(scene: T.Group, info: RigFields, axes: string[]) {
  const drives = Array.isArray(info.drives) ? info.drives.map((drive) => drive?.hide) : []
  const ids = [axes, info.shellOff?.ids, info.fitHidden, ...drives]
    .filter((items): items is string[] => Array.isArray(items))
    .flat()
    .filter((id) => typeof id === 'string')
  if (!ids.length) return true
  const missing = new Set(ids.map((id) => id.toLowerCase()))
  const hasMesh = (node: Object3D): boolean => isMesh(node) || node.children.some(hasMesh)
  scene.traverse((node) => {
    const id = idOf(node)?.toLowerCase()
    if (missing.has(id) && hasMesh(node)) missing.delete(id)
  })
  return missing.size === 0
}
type ModelProduct = Partial<HardwareProduct> & Pick<HardwareProduct, 'type' | 'id'>
function hasRecipeData(p: ModelProduct): p is HardwareProduct {
  return (
    typeof p.brand === 'string' &&
    typeof p.name === 'string' &&
    Array.isArray(p.parts) &&
    Array.isArray(p.specs) &&
    Array.isArray(p.tags) &&
    !!p._bundle
  )
}
export async function readModel<P extends ModelProduct>(
  p: P,
  signal: AbortSignal,
  draw: () => void,
  { compact = false, aniso = 8, base, storage }: ModelOptions = {},
): Promise<Omit<RenderAsset, 'p'> & { p: P }> {
  const address = (url: string) => (base ? new URL(url, base).href : url)
  // In a module worker, relative paths start at the worker chunk. Resolve
  // package entries against the SPA's base (including any deployment prefix).
  let decoded: Awaited<ReturnType<typeof recipeImages>> | null | undefined
  const read = async <Data extends object>(url: string): Promise<Data> => {
    const payload = await modelJSON(address(url), signal)
    if (!payload || typeof payload !== 'object' || Array.isArray(payload))
      throw Error('Invalid model metadata')
    return payload as Data
  }
  globalThis.__partscopeLoad?.(p.id, 'read')
  const details = p.viewerUrl ? await read<Pick<HardwareProduct, 'data' | 'profile'>>(p.viewerUrl) : p
  const assembly = !details.data && p.assemblyUrl ? await read<AtlasAssembly>(p.assemblyUrl) : undefined
  const data: ModelData | undefined =
    details.data ||
    (assembly && {
      id: p.id,
      dimensions: p.assembly,
      rotors: p.rig?.info?.rotors || measuredFan(p)?.rotors,
      print: assembly.print,
      lighting: assembly.lighting,
      finishes: assembly.finishes,
      components: assembly.components ?? [],
    })
  globalThis.__partscopeLoad?.(p.id, 'metadata')
  const card = p.type === 10 ? p.rig?.info : undefined
  const motion =
    Array.isArray(card?.rotors) && !data?.rotors?.length
      ? { components: [], ...data, rotors: card.rotors }
      : data
  const profile = details.profile || profileFor(p)
  const url =
    assembly?.print?.url ||
    p.assembly?.print?.url ||
    p.modelUrl ||
    globalThis.window?.PS_ASSETS?.[p.id + '-glb']
  const driver = lampProfile(data, atlas) || data?.lighting?.profile || p.id
  let group: Group,
    procedural: ReturnType<typeof import('../scene.ts').geometry> | undefined,
    model: GLTF | null | undefined,
    optics: ReturnType<typeof productOptics> | undefined,
    surfaces: SurfaceLibrary | undefined,
    kit: Group | undefined,
    reduced = false
  if (url) {
    const loader = new GLTFLoader()
    const load = async (path: string) => {
      const source = await modelBuffer(address(path), signal)
      signal.throwIfAborted()
      globalThis.__partscopeLoad?.(p.id, 'buffer', source.byteLength)
      return loader.parseAsync(source, new URL('.', base || location.href).href)
    }
    const memory = p.type === 3 ? (p.rig?.info as MemoryInfo | undefined) : undefined
    const owners = Array.isArray(memory?.modules)
      ? [...memory.modules, memory.bridge, ...(memory.bridge?.fasteners || [])].flatMap((q) => q?.ids || [])
      : []
    const axes = [
      ...(motion?.spin || []),
      ...(motion?.rotors?.flatMap((r) => r.ids) || []),
      ...owners,
      ...(profile?.drives || []).flatMap((d) => [
        ...Object.values(d.moveByLength || {}).flat(),
        ...Object.values(d.hideByLength || {}).flat(),
      ]),
      ...(p.removeILM ? retentionParts(p.rig?.info, data?.components) : []),
      ...moduleOptions(data?.inserts).flatMap((o) => o.ids),
      ...Object.values(data?.brackets || {}).flatMap((b) => b.hide),
      ...riserOwners(p.chassis),
      ...(p.chassis ? caseProfiles(p.chassis) : []).flatMap(({ spec, hide, moves }) => [
        ...(hide || []),
        ...(moves || []).flatMap((m) => m.ids),
        ...riserOwners(spec),
        ...((spec || p.chassis)?.mounts?.gpu.covers?.flat() || []),
        ...((spec || p.chassis)?.mounts?.gpu.rearDirect?.frontCovers?.flat() || []),
      ]),
    ]
    // Fitted proxies can merge optically distinct primitives. Never simplify
    // registered light paths, even at the compact quality setting.
    const packed = compact && !lightProfile(driver) && p.fitUrl
    if (packed)
      try {
        model = await load(packed)
        reduced = true
        // Some older exports merged fans and removable parts into the body.
        // Fetch the full asset only when a required part has been lost.
        if (axes.length || card) {
          const nodes: { extras?: { partscopeId?: string }; name?: string }[] = model.parser.json.nodes
          const names = new Set(nodes.map((n) => n.extras?.partscopeId || n.name))
          if (axes.some((id) => !names.has(id)) || (card && !hasCardParts(model.scene, card, axes))) {
            disposeTree(model.scene)
            reduced = false
            model = null
          }
        }
      } catch {
        signal.throwIfAborted()
      }
    if (!model) model = await load(url)
    if (data?.brackets) {
      try {
        for (const alt of Object.values(data.brackets)) {
          const extra = await load(alt.url)
          model.scene.add(...extra.scene.children.slice())
        }
      } catch (e) {
        disposeTree(model.scene)
        throw e
      }
    }
    if (!reduced && data?.ioLayer?.url) {
      try {
        const io = await load(data.ioLayer.url)
        io.scene.traverse((node) => {
          if (isMesh(node)) node.userData.ioPrimitive = io.parser.associations.get(node)?.primitives ?? 0
        })
        model.scene.add(...io.scene.children.slice())
      } catch (err) {
        disposeTree(model.scene)
        throw err
      }
    }
    group = new T.Group()
    group.add(model.scene)
    group.scale.setScalar(1000)
    if (p.type === 8 && p.kitUrl) {
      try {
        const extra = await load(p.kitUrl)
        kit = new T.Group()
        kit.add(extra.scene)
        kit.scale.setScalar(1000)
        kit.traverse((o) => {
          if (isMesh(o)) {
            o.castShadow = Array.isArray(o.material) || !o.material?.transparent
            o.receiveShadow = true
          }
        })
      } catch (err) {
        disposeTree(group)
        throw err
      }
    }
  } else {
    if (!hasRecipeData(p)) throw Error('Missing model recipe data for ' + p.id)
    const [kit, parts, casting] = await Promise.all([
      import('../scene.ts'),
      import('../recipes/index.ts'),
      castingFor(p, signal, base),
    ])
    signal.throwIfAborted()
    const options = {
      workshop: true,
      fitSockets: profile?.drives,
      casting: casting?.cuts,
      standard: casting?.stock,
    }
    try {
      decoded = base ? await recipeImages(p, base, signal) : null
      procedural = kit.geometry(p, draw, { ...options, ...decoded?.options }, parts)
    } catch (err) {
      decoded?.release()
      throw err
    }
    group = procedural.group
  }
  const dispose = () => {
    group.removeFromParent()
    if (kit) {
      kit.removeFromParent()
      disposeTree(kit)
    }
    if (procedural) {
      procedural.dispose()
      decoded?.release()
    } else {
      optics?.dispose()
      disposeTree(group)
      surfaces?.dispose()
    }
  }
  if (signal.aborted) {
    dispose()
    signal.throwIfAborted()
  }
  try {
    globalThis.__partscopeLoad?.(p.id, 'decoded')
    const parts = new Map<string, Object3D>()
    const spill: { mesh: T.Mesh; key: string; u: number }[] = []
    const components = new Map(data?.components?.map((c) => [c.id, c]))
    if (model && data && !reduced) {
      surfaces = surfaceLibrary(1000)
      const m2Edge = !!data.dimensions?.receipt?.gauges?.some((g) => g.type === 'm2-m' || g.type === 'm2-bm')
      optics = productOptics({ data, surfaces, gltf: model, parts: components, aniso, m2Edge, spill })
    }
    function walk(o: Object3D, owner = '', stock?: string) {
      stock = o.userData.stockModel || stock
      const index = model?.parser.associations.get(o)?.nodes
      const name: string =
        o.userData.partscopeId || (index != null && model?.parser.json.nodes?.[index]?.name) || o.name
      if (components.has(name)) owner = name
      if (o.userData.fitLoose || o.userData.inspectOnly !== undefined) o.visible = false
      if (isMesh(o)) {
        if (optics) optics.bind(o, owner, stock)
        else {
          o.castShadow =
            Array.isArray(o.material) ||
            (!o.material?.transparent && !('transmission' in o.material && o.material.transmission))
          o.receiveShadow = true
        }
        if (!Array.isArray(o.material) && o.material?.userData?.partscopeMark === 'sample') o.visible = false
      }
      if (idOf(o)) parts.set(idOf(o).toLowerCase(), o)
      const covers: unknown = o.userData.fitCovers
      if (Array.isArray(covers))
        for (const key of covers as unknown[])
          if (typeof key === 'string') parts.set('fit-lid-' + key.toLowerCase(), o)
      for (const child of o.children) walk(child, owner, stock)
    }
    walk(group)
    optics?.prime(true)
    const apply = procedural?.settings?.light
    if (procedural) recipeSources(group)
    const bounce = guideSources(group, spill)
    const light = lightDevice(
      p.id,
      driver,
      apply
        ? (on, rig) => apply(on, 0.001, rig)
        : optics?.linked
          ? (on, rig) => {
              optics?.update(on, rig)
              bounce(on, rig)
            }
          : null,
      storage,
    )
    const bounds = box(group),
      size = bounds.getSize(v())
    if (bounds.isEmpty() || size.x > 1500 || size.z < 0.1) throw Error('尺寸校验失败')
    const center = bounds.getCenter(v()),
      anchors: Anchors = { center }
    // The catalog cable loop can extend > 40 mm beyond a fan frame.
    // Locate from the four mounting bores, never from the cable's bounds.
    if (
      p.type === 5 &&
      Array.isArray(p.rig?.info?.center) &&
      p.rig.info.center.length === 3 &&
      p.rig.info.center.every(Number.isFinite)
    ) {
      anchors.center = new T.Vector3(...p.rig.info.center)
    } else if (p.type === 5 && procedural?.settings?.bores?.length) {
      const holes = procedural.settings.bores
      const cx = holes.reduce((n, a) => n + a.x, 0) / holes.length
      const cy = holes.reduce((n, a) => n + a.y, 0) / holes.length
      anchors.center = new T.Vector3(cx - procedural.W / 2, procedural.H / 2 - cy, 0)
    }
    if (p.type === 6) {
      const datum = powerDatum(p.rig?.info, data, model?.parser.json)
      if (datum) anchors.center = new T.Vector3(...datum)
    }
    if (p.type === 8) {
      if (!point3(p.rig?.info?.contact)) throw Error('Missing cooler contact')
      anchors.contact = new T.Vector3(...p.rig.info.contact)
      if (p.rig.info.radiator?.parts?.some((id) => !parts.has(id.toLowerCase())))
        throw Error('冷排安装分件缺失，停止装入')
    }
    if (p.type === 1) {
      const z = packagePlanes(p.rig?.info)?.contactZ
      const valid = z != null && z >= bounds.min.z - 0.025 && z < bounds.max.z
      anchors.bottom = new T.Vector3(...packageXY(p.rig?.info, bounds), valid ? z : bounds.min.z)
    }
    if (p.type === 2) {
      const registered = p.rig?.info?.edge?.id
      const edge =
        (typeof registered === 'string' && parts.get(registered.toLowerCase())) ||
        parts.get('x16') ||
        parts.get('pcie-adapter-edge')
      if (!edge) throw Error('尚无 PCIe 安装基准')
      // Artwork and identification labels share the explosion group with
      // the tongue in older cards. Only the connector is an insertion gauge.
      const bounds = new T.Box3()
      edge.traverse((n) => {
        if (isMesh(n) && /^pcie-x16(?:-cem4)?$/.test(n.userData?.profile)) bounds.union(box(n))
      })
      if (bounds.isEmpty()) bounds.copy(box(edge))
      anchors.peg = bounds.getCenter(v())
      const tip = p.rig?.info?.edge?.tip
      if (tongueSize(bounds.getSize(v()).toArray())) {
        anchors.pegTip = anchors.peg.clone().setY(bounds.min.y)
        if (point3(tip) && anchors.pegTip.distanceTo(new T.Vector3(...tip)) > 0.025)
          throw Error('显卡金手指末端与登记位置不一致')
      } else if (point3(tip)) anchors.pegTip = new T.Vector3(...tip)
    }
    if (p.type === 3) {
      const edge = parts.get('edge') || parts.get('contacts') || parts.get('interface')
      const contacts = edge && box(edge)
      const point = contacts ? contacts.getCenter(v()) : new T.Vector3(0, 0, 0)
      anchors.edgeTurn = memoryEdgeTurn(edge, contacts, p.rig?.info)
      point.y = bounds.min.y
      anchors.edge = point
    }
    if (p.type === 4) {
      // M.2 seats against the PCB end and the mid-plane of the contact
      // fingers. A single-sided drive is asymmetric about its body centre.
      const pcb = parts.get('pcb') || parts.get('board')
      const contact = parts.get('fingers') || parts.get('contacts')
      const card = p.rig?.info?.form === 'M.2' && pcb ? box(pcb) : null
      const datum = card && !card.isEmpty() ? card : bounds
      anchors.plug = datum.getCenter(v())
      anchors.plug.x = datum.max.x
      if (card && contact) {
        const fingers = box(contact)
        if (!fingers.isEmpty()) anchors.plug.z = fingers.getCenter(v()).z
      }
    }
    const rotating = bindShafts(motion ?? { components: [] }, parts, group)
    const fitLoop = p.type === 2 ? radiatorKit(parts, anchors.peg) : null
    return { p, data, profile, rotating, group, kit, parts, size, anchors, fitLoop, light, reduced, dispose }
  } catch (e) {
    dispose()
    throw e
  }
}

export function resources(
  update: () => void,
  draw: () => void,
  compile: (group: T.Group, id: string) => Promise<void>,
  options: ModelOptions,
) {
  return resourceQueue<HardwareProduct, RenderAsset>(readModel, update, draw, compile, options)
}
