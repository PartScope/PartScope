import type {
  LoomTrack,
  LoomInput,
  LoomResult,
  Motor,
  MatrixUndo,
  RenderAsset,
  RenderAssets,
} from './types.ts'
import type {
  ModelData,
  RouteReport,
  SampledPath,
  Radiator,
  MountedRadiator,
  CoolerInfo,
} from '@partscope/fit/types'
import { isMesh, isInstancedMesh, isBatchedMesh } from '../objects.ts'
import { completeWire } from '@partscope/fit/flex'
import type { Object3D, MeshStandardMaterial } from 'three'
import { planInstallation } from '@partscope/fit/installed-routing'
import { fanTap } from './fan-tap.ts'
import { routePlanner } from './route-planner.ts'
import { renderRetainers } from './retainers.ts'
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
function multiLoom(tracks: LoomTrack[]) {
  const parts = tracks.map((t) => loomMesh([t]))
  const geo = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  return geo
}
import {
  conductorPaths,
  loomMesh,
  powerHousing,
  inlineHousing,
  signalHousing,
  lightHarness,
} from './harness.ts'
import { loopSeatTransforms } from './loop-seat.ts'
import { powerLines, routingSpace, waterLines } from '@partscope/fit/routing'
import { shafts } from '@partscope/fit/cooling'
const V = (a = [0, 0, 0]) => new T.Vector3(...a)
const frame = (p: T.Vector3, q: T.Quaternion) => new T.Matrix4().makeRotationFromQuaternion(q).setPosition(p)
const rotScale = 1.38

// Worker paths are parameterised by distance. Supply Frenet frames to TubeGeometry
// without resampling a polyline as a spline or changing its terminal tangents.
class SampledCurve extends T.Curve<T.Vector3> {
  readonly path: SampledPath
  constructor(path: SampledPath) {
    super()
    this.path = path
  }
  override getPoint(t: number, target = new T.Vector3()) {
    return target.copy(this.path.getPoint(t))
  }
  override getPointAt(t: number, target?: T.Vector3) {
    return this.getPoint(t, target)
  }
  override getTangentAt(t: number, target = new T.Vector3()) {
    return target.copy(this.path.getTangent(t))
  }
}

// Hold a component at the measured shaft, not its bounding-box centre.
// The rotor is a child of the pivot, so a subsequent remount can still
// reposition the entire stack, including its motor and the stationary grid.
// Early GLBs specify a shaft in drawing coordinates (top-left in mm).
// Procedural parts store the pivot in their own parent's coordinates.
// Never estimate a hub from the extents of an odd number of blades.
export function mountAxes(info: ModelData, parts: Map<string, Object3D>) {
  const rotors = shafts(info)
  const used = new Set(rotors.flatMap((r) => r.ids.map((id) => id.toLowerCase())))
  const { width, height } = info?.dimensions || {}
  if (
    width != null &&
    height != null &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    Array.isArray(info.spin)
  )
    for (const id of info.spin) {
      if (typeof id !== 'string' || used.has(id.toLowerCase())) continue
      const xy = info.shafts?.[id]
      if (!Array.isArray(xy) || xy.length !== 2 || !xy.every(Number.isFinite)) continue
      used.add(id.toLowerCase())
      rotors.push({
        ids: [id],
        center: [xy[0] - width / 2, height / 2 - xy[1], 0],
        axis: [0, 0, 1],
        sign: parts.get(id.toLowerCase())?.userData.partscopeSpinSign,
      })
    }
  for (const [id, part] of parts) {
    const spin: { x: number; y: number; dir: number } | undefined = part.userData.spin
    if (
      !part.parent ||
      used.has(id) ||
      !spin ||
      ![spin.x, spin.y, spin.dir].every(Number.isFinite) ||
      Math.abs(spin.dir) !== 1
    )
      continue
    const parent = part.parent.matrixWorld
    rotors.push({
      ids: [id],
      center: new T.Vector3(spin.x, spin.y, 0).applyMatrix4(parent).toArray(),
      axis: new T.Vector3(0, 0, 1).transformDirection(parent).toArray(),
      sign: spin.dir,
    })
    used.add(id)
  }
  return rotors
}
export function bindShafts(info: ModelData, parts: Map<string, Object3D>, group: T.Group) {
  group.updateMatrixWorld(true)
  const rotors = mountAxes(info, parts)
  if (!rotors.length) return false
  for (const [i, shaft] of rotors.entries())
    for (const id of shaft.ids) {
      const part = parts.get(id.toLowerCase()),
        parent = part?.parent
      if (!parent || !part) continue
      const origin = V(shaft.center).applyMatrix4(parent.matrixWorld.clone().invert())
      const pivot = new T.Group()
      pivot.name = 'mount.' + id
      pivot.position.copy(origin)
      parent.add(pivot)
      pivot.updateMatrixWorld(true)
      pivot.attach(part)
      const axis = V(shaft.axis).transformDirection(parent.matrixWorld.clone().invert())
      pivot.userData.mountedRotor = {
        owner: id,
        axis: axis.toArray(),
        rate: rotScale * (shaft.sign === 1 ? 1 : -1) * Math.min(3, (shaft.rpm || 2000) / 2000),
        key: i,
      }
      parts.set(id.toLowerCase(), pivot)
    }
  return true
}

interface PlacementData {
  psPlacementHidden?: boolean
  mountedRotor?: { owner: string }
  partscopeId?: string
}

// A reused root or its clone can still carry another slot's selection.
// Undo only placement overrides, leaving normally hidden geometry alone.
export function placeVisibility(root: T.Object3D, hide: string[] = []) {
  const hidden = new Set(hide.map((id) => id.toLowerCase()))
  root.traverse((node) => {
    const data: PlacementData = node.userData
    if (data.psPlacementHidden) {
      node.visible = true
      delete data.psPlacementHidden
    }
    const owner: unknown = data.mountedRotor?.owner || data.partscopeId || node.name
    if (node.visible && typeof owner === 'string' && owner && hidden.has(owner.toLowerCase())) {
      node.visible = false
      data.psPlacementHidden = true
    }
  })
}

function drawable(node: Object3D): node is T.Mesh {
  return (
    isMesh(node) &&
    (Array.isArray(node.material) || node.material?.visible !== false) &&
    !(isInstancedMesh(node) && !node.count)
  )
}

function hasVisibleMesh(node: T.Object3D): boolean {
  return node.visible && (drawable(node) || node.children.some(hasVisibleMesh))
}

export function motorSet(root: T.Group, rotors: Motor[], rpmOffset = 0) {
  const groups = new Set<number>()
  root.traverseVisible((node) => {
    const motion: { key: number; rate: number; axis: number[] } | undefined = node.userData.mountedRotor
    if (!motion || !hasVisibleMesh(node)) return
    groups.add(motion.key)
    rotors.push({
      node,
      axis: V(motion.axis),
      rate: motion.rate + (Math.sign(motion.rate) * rotScale * rpmOffset) / 2000,
      base: node.quaternion.clone(),
    })
  })
  return groups.size
}
export function visibleBounds(group: T.Group) {
  const box = new T.Box3(),
    part = new T.Box3()
  group.updateMatrixWorld(true)
  group.traverseVisible((node) => {
    if (!drawable(node)) return
    const g = isInstancedMesh(node) || isBatchedMesh(node) ? node : node.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    if (g.boundingBox) box.union(part.copy(g.boundingBox).applyMatrix4(node.matrixWorld))
  })
  return box
}

// A woven textile normal map is tiled at constant physical scale. No
// photographed highlights. One small shared texture per installed pair.
function braid() {
  const n = 64,
    texels = new Uint8Array(n * n * 4)
  const height = (u: number, v: number) =>
    Math.cos(((u + v) * Math.PI) / 8) * 0.47 +
    Math.sin(((u - v) * Math.PI) / 8) * 0.54 +
    Math.cos(((v - u) * Math.PI) / 2) * 0.09
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = height(x - 1, y) - height(x + 1, y),
        dy = height(x, y - 1) - height(x, y + 1)
      const s = 127 / Math.hypot(dx, dy, 1)
      texels.set([128 + dx * s, 128 + dy * s, 128 + s, 255], 4 * (y * n + x))
    }
  const map = new T.DataTexture(texels, n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}
export function installLoop(
  asset: Pick<RenderAsset, 'parts'>,
  wrap: T.Group,
  loop: Radiator | undefined,
  pose: MountedRadiator,
  undo: MatrixUndo[],
  datum: number[],
) {
  if (!loop?.at || !loop.parts) return
  wrap.updateMatrixWorld(true)
  const body = frame(wrap.position, wrap.quaternion).multiply(
    new T.Matrix4().makeTranslation(V(datum).negate()),
  )
  const from = new T.Matrix4().makeTranslation(V(loop.at).negate()).multiply(body.clone().invert())
  const place = (axes: number[][], at: number[]) =>
    new T.Matrix4().makeBasis(V(axes[0]), V(axes[1]), V(axes[2])).setPosition(V(at)).multiply(from)
  const move = place(pose.axes, pose.at)
  const fanMove = pose.fanGap && pose.fanAt ? place(pose.fanAxes || pose.axes, pose.fanAt) : move
  const bank = new Set<T.Object3D>()
  if (pose.fanGap)
    for (const f of loop.fans || []) {
      for (const id of [f.frame, f.rotor, f.guard, f.screws, ...(f.extra || [])]
        .flat()
        .filter((id) => id != null)) {
        const part = asset.parts.get(id.toLowerCase())
        if (!part) continue
        bank.add(part)
        // Some recipes group all fan frames under one remote node.
        part.traverseAncestors((p) => bank.add(p))
      }
    }
  const seated = new Map<T.Object3D, T.Matrix4>()
  for (const [id, adjustment] of loopSeatTransforms(loop)) {
    const node = asset.parts.get(id)
    if (node)
      seated.set(node, fanMove.clone().multiply(body).multiply(adjustment).multiply(body.clone().invert()))
  }
  const remote = new Set<T.Object3D>(
    loop.parts.map((id) => asset.parts.get(id.toLowerCase())).filter((n) => n != null),
  )
  for (const node of remote) {
    let skip = false
    node.traverseAncestors((o) => {
      if (remote.has(o)) skip = true
    })
    if (!node.parent || skip) continue
    undo.push({ node, base: node.matrix.clone() })
    node.matrix
      .copy(node.parent.matrixWorld)
      .invert()
      .multiply(seated.get(node) || (bank.has(node) ? fanMove : move))
      .multiply(node.matrixWorld)
    node.matrix.decompose(node.position, node.quaternion, node.scale)
    node.matrixWorldNeedsUpdate = true
  }
}

// Start pathfinding as soon as placement data is decoded. The rendering
// thread is free to compile materials and present the solid parts meanwhile.
export function loom() {
  const planner = routePlanner()
  function assemble(
    { result, layout, assets, config, hide, world, aux, pump, gpuPump, clones, onProgress }: LoomInput,
    prepare = false,
  ): LoomResult {
    const hoses = [
      ...(pump ? waterLines(result, layout, config) : []),
      ...(gpuPump ? waterLines(result, layout, config, 'gpu') : []),
    ]
    const space = routingSpace(result, layout, assets)
    const cables = powerLines(result, layout, assets, config, space)
    if (!(hoses.length + cables.length)) {
      planner.cancel()
      return {}
    }
    const { lines, meta } = planInstallation([...hoses, ...cables], space, config)
    const data = planner.get(lines, space, prepare, onProgress)
    if (!data) return {}
    if ('pending' in data || 'error' in data) return data
    if (prepare || !world || !aux || !clones || !hide) return {}
    const { solved, retainers } = data
    const tubing = new T.Group(),
      cardLines = new T.Group(),
      wiring = new T.Group(),
      wires = new T.Group()
    tubing.name = 'installed-hoses'
    wires.name = 'installed-wires'
    const resultRows: RouteReport[] = []
    let strain: MeshStandardMaterial,
      nylon: MeshStandardMaterial,
      black: MeshStandardMaterial,
      insulation: MeshStandardMaterial | undefined
    function material(wire: boolean) {
      if (wire)
        return (nylon ??= new T.MeshStandardMaterial({
          color: 0x24252a,
          roughness: 0.68,
          metalness: 0.02,
          normalMap: braid(),
          normalScale: new T.Vector2(0.42, 0.42),
        }))
      return (black ??= new T.MeshStandardMaterial({
        color: 0x29292d,
        roughness: 0.73,
        metalness: 0.07,
        normalMap: braid(),
        normalScale: new T.Vector2(0.48, 0.48),
      }))
    }
    const sharedPlugs = new Set<string | undefined>()
    for (const [i, h] of data.fitted.entries()) {
      const { path, report } = solved[i]!
      const wire = h.kind === 'wire'
      const row: RouteReport = wire
        ? {
            ...report,
            ties: retainers.byLine[i]!.map(({ id, owner, at, label, names, style, channel }) => ({
              id,
              owner,
              at,
              label,
              names,
              style,
              channel,
            })),
            connectionKey: h.connectionKey,
            slot: h.slot,
            header: h.header,
            family: h.family,
            requiredWindow: h.requiredWindow,
            available: null,
            overall: h.overall,
            leadSource: h.source,
            datumGrade: h.datumGrade,
            nativeLength: h.nativeLength,
            slack: null,
            lengthLimit: null,
            lengthMode: 'free',
          }
        : report
      resultRows.push(row)
      if (!path || !completeWire(h) || (wire && (config.hideWires || (h.owner && hide.has(h.owner)))))
        continue
      if (h.terminal) {
        // The original stowed connector is hidden. Borrow its materials and
        // meshes for the fitted terminal, outside the disposable tube group.
        const plug = assets.chassis?.parts.get(h.terminal.id.toLowerCase())
        if (plug) {
          plug.updateWorldMatrix(true, false)
          const copy = plug.clone(true)
          const local = world.matrixWorld.clone().invert().multiply(plug.matrixWorld)
          copy.matrix.fromArray(h.terminal.matrix).multiply(local)
          copy.matrix.decompose(copy.position, copy.quaternion, copy.scale)
          copy.visible = true
          copy.traverse((node) => {
            if (isInstancedMesh(node)) clones.push(node)
          })
          wiring.add(copy)
        }
      }
      const installed = solved[i]!.tracks
      const tracks =
        wire && installed?.length
          ? installed.map((t) => ({
              radius: t.r,
              points: [t.lead, ...t.p, t.tail].filter((x) => x != null).map(V),
            }))
          : (wire && h.cores && conductorPaths(path, h)) || undefined
      const geo = tracks
        ? tracks.every((t) => t.points.length === tracks[0]!.points.length)
          ? loomMesh(tracks)
          : multiLoom(tracks)
        : new T.TubeGeometry(
            path instanceof T.Curve ? path : new SampledCurve(path),
            Math.min(600, Math.max(88, Math.ceil(path.length / (wire ? 1.5 : 2)))),
            h.radius,
            wire ? 14 : 20,
            false,
          )
      const uv = geo.attributes.uv,
        period = wire ? 2 : 3
      for (let k = 0; uv && k < uv.count; k++)
        uv.setXY(
          k,
          (uv.getX(k) * path.length) / period,
          uv.getY(k) * Math.round((Math.PI * 2 * h.radius) / period),
        )
      if (tracks) {
        insulation ??= new T.MeshStandardMaterial({ color: 0x2c2c30, roughness: 0.48, metalness: 0.025 })
        if (tracks.length > 1) row.cores = tracks.length
        const lengths = tracks.map((t) =>
          t.points.reduce((s, p, i) => (i ? s + p.distanceTo(t.points[i - 1]!) : 0), 0),
        )
        row.longest ??= Math.round(Math.max(...lengths) * 10) / 10
      }
      const line = new T.Mesh(geo, tracks ? insulation : material(wire))
      line.name = h.id ?? ''
      line.castShadow = line.receiveShadow = true
      const parent = wire ? wires : h.kind === 'gpu-hose' ? cardLines : tubing
      parent.add(line)
      if (wire && h.fixedCores?.length) {
        const strands = h.fixedCores.map(({ p, r }) => ({ points: p.map(V), radius: r }))
        const cores = new T.Mesh(loomMesh(strands, 16), line.material)
        cores.name = h.id + ' / exposed cores'
        cores.castShadow = cores.receiveShadow = true
        const end = new T.Mesh(new T.CircleGeometry(h.radius, 24), line.material)
        end.position.copy(V(h.from))
        end.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), V(h.fromAxis).negate())
        parent.add(cores, end)
      } else if (wire && h.fixed && h.fixed.length > 1) {
        const fixed = new T.CatmullRomCurve3(h.fixed.map((p) => new T.Vector3(...p)))
        const sleeve = new T.Mesh(
          new T.TubeGeometry(fixed, h.fixed.length * 6, h.radius, 10, false),
          material(true),
        )
        sleeve.name = h.id + ' / strain relief'
        parent.add(sleeve)
      }
      if (h.module && report.exitIndex != null && Number.isInteger(report.exitIndex)) {
        strain ??= new T.MeshStandardMaterial({ color: 0x1e1e22, roughness: 0.53, metalness: 0.02 })
        parent.add(fanTap(h.module, report.exitIndex, strain))
      }
      if (report.lightLoom) {
        strain ??= new T.MeshStandardMaterial({ color: 0x1e1e22, roughness: 0.56, metalness: 0.025 })
        parent.add(lightHarness(report.lightLoom, strain))
      }
      if (report.joint) {
        strain ??= new T.MeshStandardMaterial({ color: 0x1e1e22, roughness: 0.56, metalness: 0.025 })
        parent.add(inlineHousing(report.joint, strain))
      }
      if (h.splitter) {
        strain ??= new T.MeshStandardMaterial({ color: 0x17191c, roughness: 0.52 })
        const { core, axis, volume, ends, id } = h.splitter
        const head = new T.Group()
        head.name = 'PWM · ' + id
        const block = (pos: number[], size: number[], name: string) => {
          const m = new T.Mesh(new T.BoxGeometry(...size), strain)
          m.name = name
          m.position.copy(V(pos))
          m.castShadow = m.receiveShadow = true
          head.add(m)
        }
        block(
          core,
          volume.max.map((v, n) => v - volume.min[n]!),
          'splitter',
        )
        ends.forEach((at, j) =>
          block(
            at.map((n, k) => n - axis[k]! * 0.55),
            axis[0] ? [1, 11.6, 6.7] : [11.6, 1, 6.7],
            'PWM ' + (j + 1),
          ),
        )
        parent.add(head)
      }
      if (h.boot) {
        strain ??= new T.MeshStandardMaterial({ color: 0x191a1c, roughness: 0.62, metalness: 0.03 })
        parent.add(signalHousing(h.boot, 'boot', h.radius, strain))
      }
      const fittings = [...(h.plugs || [])]
      if (h.commonPlug && !sharedPlugs.has(h.commonPlug.id)) {
        sharedPlugs.add(h.commonPlug.id)
        fittings.push(h.commonPlug)
      }
      for (const p of fittings) {
        if (tracks && tracks.length > 1 && h.cores && h.plugs?.[0]?.up) {
          strain ??= new T.MeshStandardMaterial({ color: 0x1e1e22, roughness: 0.53, metalness: 0.02 })
          const common = p === h.commonPlug
          const branches =
            common && p.elbow
              ? data.fitted
                  .filter((q) => q?.commonPlug?.id === p.id)
                  .map((q) => q.commonPlug?.elbow)
                  .filter((e) => e != null)
              : undefined
          parent.add(powerHousing(p, common ? (p.pins ?? 24) : h.cores, strain, branches))
          continue
        }
        strain ??= new T.MeshStandardMaterial({ color: 0x191a1c, roughness: 0.62, metalness: 0.03 })
        parent.add(signalHousing(p, h.family, h.radius, strain))
      }
    }
    for (const [parent, bundle] of [
      [pump, tubing],
      [gpuPump, cardLines],
    ] as const) {
      if (!parent || typeof parent === 'boolean' || !bundle.children.length) continue
      parent.updateMatrix()
      parent.matrix.clone().invert().decompose(bundle.position, bundle.quaternion, bundle.scale)
      parent.add(bundle)
      aux.push(bundle)
    }
    if (wires.children.length) {
      const fitted = retainers.bands.filter(
        (b) =>
          (!b.owner || !hide.has(b.owner)) &&
          b.lines.every((i) => !hide.has(lines[i]?.owner ?? '') && solved[i]?.path),
      )
      if (fitted.length && !config.hideWires) renderRetainers(fitted, wires)
      wiring.add(wires)
      world.add(wiring)
      aux.push(wires)
    }
    return {
      ...meta,
      hoses: resultRows.slice(0, hoses.length),
      wires: resultRows.slice(hoses.length),
      holder: wiring,
    }
  }
  assemble.prepare = (input: LoomInput) => assemble(input, true)
  assemble.retry = planner.retry
  assemble.dispose = planner.dispose
  return assemble
}

// Hose sweeps are in installation millimetres, as is the radiator pose.
// Apply exactly the same hinge transform to both the port and its ferrule.
export function installSwivels(assets: RenderAssets, hoses: RouteReport[], undo: MatrixUndo[]) {
  for (const { ok, swivel: s, kind } of hoses) {
    if (!ok || !s?.angle) continue
    const asset = assets[kind === 'gpu-hose' ? 'gpu' : 'cooler']
    if (!asset?.parts) continue
    const move = new T.Matrix4()
      .makeTranslation(...s.pivot)
      .multiply(new T.Matrix4().makeRotationAxis(V(s.axis), (s.angle * Math.PI) / 180))
      .multiply(new T.Matrix4().makeTranslation(V(s.pivot).negate()))
    const nodes = new Set<T.Object3D>(
      s.parts.map((id) => asset.parts.get(id.toLowerCase())).filter((n) => n != null),
    )
    for (const node of nodes) {
      let nested = false
      node.traverseAncestors((p) => {
        if (nodes.has(p)) nested = true
      })
      if (nested || !node.parent) continue
      // Work in the wrapper's installation frame, before the stage's
      // centring / exploded-view transform is applied.
      const base = node.matrix.clone()
      undo.push({ node, base })
      node.matrix.copy(node.parent.matrixWorld).invert().multiply(move).multiply(node.matrixWorld)
      node.matrix.decompose(node.position, node.quaternion, node.scale)
      node.matrixWorldNeedsUpdate = true
    }
  }
}

// Apply in the unrotated assembly frame. Restore the original local
// matrices on teardown, including when reusing the same cached asset.
export function translateParts(
  asset: Pick<RenderAsset, 'parts'>,
  wrap: T.Group,
  undo: MatrixUndo[],
  ids: string[],
  d: number[],
) {
  if (!d.some(Boolean)) return
  wrap.updateMatrixWorld(true)
  const delta = new T.Matrix4().makeTranslation(V(d))
  const nodes = new Set<T.Object3D>(
    ids.map((id) => asset.parts.get(id.toLowerCase())).filter((n) => n != null),
  )
  for (const node of nodes) {
    let p = node.parent
    while (p && !nodes.has(p)) p = p.parent
    if (p || !node.parent) continue
    if (!undo.some((item) => item.node === node)) undo.push({ node, base: node.matrix.clone() })
    node.matrix.copy(node.parent.matrixWorld).invert().multiply(delta).multiply(node.matrixWorld)
    node.matrix.decompose(node.position, node.quaternion, node.scale)
    node.matrixWorldNeedsUpdate = true
  }
}

export function positionTower(
  asset: Pick<RenderAsset, 'parts'>,
  wrap: T.Group,
  t: T.Group,
  cooler: CoolerInfo | undefined,
  undo: MatrixUndo[],
) {
  if (!cooler) return
  const pose = cooler.frontFit || cooler.airFit
  if (!pose) return
  t.position.add(V(pose.local))
  const anchored = new Set(cooler.fixedParts || [])
  const move = (ids: string[], d: number[]) => translateParts(asset, wrap, undo, ids, d)
  // Board-side hardware is cloned outside the rotating group. Resolve
  // its offset in the motherboard frame, also on the 180° installation.
  move(
    [...anchored].filter((id) => !pose.fixed.includes(id)),
    pose.offset.map((x, i) => x - pose.local[i]!),
  )
  move(
    pose.fixed,
    pose.local.map((x) => -x),
  )
  if ('slides' in pose && pose.slides) for (const slide of pose.slides) move(slide.parts, slide.lift)
  else if ('parts' in pose && !pose.single) move(pose.parts, pose.lift)
}
