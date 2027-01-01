import type {
  AtlasMarker,
  AtlasParts,
  AtlasScene,
  AtlasShot,
  AtlasView,
  BoardProfile,
  CaseMarker,
  HardwareProduct,
  ModelData,
  Pair,
  Triple,
} from '@partscope/fit/types'
import type { Quaternion, Vector3 } from 'three'
import type { AtlasState, ClassicPick, ClassicView } from '../classic-types.ts'
import type {
  StageHit,
  StageLighting,
  StageModel,
  StagePlan,
  StageProject,
  StageStatus,
  Insets,
} from '../studio/types.ts'
import { map3 } from '../../../fit/src/axes.ts'
import { shellView } from './shell-view.ts'
import { canIsolate, isolatedPackage } from '../studio/preview-host.ts'
import { assemblyProfile } from './assembly-profile.ts'
import { partGroups, hiddenOwners, hiddenLabels, pickedPart } from '../part-visibility.ts'
import { mountStage } from '../studio/stage.ts'
import { profileFor, indexFor } from './index.ts'
import { projectLanes } from '../lane-view.ts'
import { accepts, widthOf, lengthOf, sataFace, drivePoint } from './board.ts'
import { layoutLabels } from '../label-view.ts'
import { caseView } from './case-view.ts'
import { chassisMarkers, chassisMarkerVisible } from './chassis-markers.ts'

type Projection = Pair | null
type Quad = [Projection, Projection, Projection, Projection]
type Guide = [SVGElement, Projection, Projection, Projection, Projection]
function footprintLayer(
  root: HTMLElement,
  def: BoardProfile,
  parts: AtlasParts,
  state: AtlasState,
  project: StageProject,
  omitted: Set<string>,
) {
  const point = (node: SVGTextElement, a: number, b: number) => {
    node.setAttribute('x', String(a))
    node.setAttribute('y', String(b))
  }
  const polygon = (node: Element | null, corners: Pair[]) =>
    node?.setAttribute('points', corners.map((a) => a.join(',')).join(' '))
  const projected = (points: Quad): points is [Pair, Pair, Pair, Pair] => points.every(Boolean)
  function apply(g: SVGElement, tag: Projection, socket: Quad, drive?: Quad, lines: Guide[] = []) {
    const visible = !!tag && projected(socket) && (!drive || projected(drive))
    g.style.visibility = visible ? '' : 'hidden'
    if (!visible) return
    polygon(g.querySelector('.socket'), socket)
    if (drive) polygon(g.querySelector('.drive'), drive)
    for (const [node, a, b, c, t] of lines) {
      if (!a || !b || !c || !t) continue
      const line = node.querySelector('line'),
        circle = node.querySelector('circle')
      const text = node.querySelector('text')
      if (!line || !circle || !text) continue
      for (const [k, v] of Object.entries({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] }))
        line.setAttribute(k, String(v))
      circle.setAttribute('cx', String(c[0]))
      circle.setAttribute('cy', String(c[1]))
      point(text, t[0], t[1] + 3)
      text.style.display = !state.length && (state.tracking || root.clientWidth < 625) ? 'none' : ''
    }
    let scale = root.clientWidth < 625 ? 0.72 : 0.89
    if (drive && state.selected === indexFor(def, 'm2all'))
      scale = Math.max(
        0.57,
        Math.min(0.94, Math.hypot(drive[0][0] - drive[3][0], drive[0][1] - drive[3][1]) / 26),
      )
    g.querySelector('.socketTag')?.setAttribute(
      'transform',
      'translate(' + tag.join(' ') + ') scale(' + scale + ')',
    )
  }
  const corners = (
    fn: (u: number, v: number) => Projection,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
  ): Quad => [fn(x0, y0), fn(x1, y0), fn(x1, y1), fn(x0, y1)]
  for (const g of root.querySelectorAll<SVGElement>('.footprints .foot')) {
    const n = Number(g.dataset.foot)
    const owner =
      state.groupMode === 'm2'
        ? def.drives.find((d) => d.n === n)?.part
        : state.groupMode === 'dimm'
          ? def.memory.parts[n]
          : def.sataParts?.[n] || def.targets.sata
    if (!owner || omitted.has(owner)) {
      g.style.visibility = 'hidden'
      continue
    }
    if (state.groupMode === 'm2') {
      const d = def.drives.find((q) => q.n === n)
      if (!d) continue
      const at = (u: number, v: number, up = 0) => project(drivePoint(d, u, v, up), d.part)
      const len = lengthOf(state.length) || d.lengths.at(-1),
        half = widthOf(state.length) / 2
      if (len === undefined) continue
      const lines = Array.from(g.querySelectorAll<SVGElement>('.lengthLine'), (el): Guide => {
        const m = Number(el.dataset.mm)
        return [el, at(m, -half), at(m, half), at(m, 0), at(m, m === len ? -7 : 7)]
      })
      const tag = at(d.name.length > 6 ? -22 : -14, 0, 2)
      apply(g, tag, corners(at, -4.3, 3.7, -11.4, 11.4), corners(at, 0, len, -half, half), lines)
    } else if (state.groupMode === 'dimm') {
      const id = owner,
        q = parts.get(id)
      if (!q) continue
      const [x, y, z] = q.center,
        [a, b] = def.memory.axis || [0, 1]
      const at = (u: number, v: number) =>
        project([x + b * u + a * v, y - a * u + b * v, z + q.size[2] / 2], id)
      apply(g, at(n % 2 ? 14 : -15, n % 2 ? 32 : -32), corners(at, -3.5, 3.5, -66, 66))
    } else if (state.groupMode === 'sata') {
      const id = owner,
        q = parts.get(id)
      if (!q) continue
      const [x, y, z] = q.center
      const origin = def.sataOrigins?.[n]
      const { normal, across, up } = sataFace(def, n)
      if (state.tracking && def.sataParts && !normal[2]) {
        const stacked = origin && def.sataParts.filter((p) => p === id).length > 1
        const at = (u: number, v: number) =>
          project(
            normal[1]
              ? [(origin?.[0] ?? x) + v, y + u, z + q.size[2] / 2]
              : [x + u, (origin?.[1] ?? y) + v, z + q.size[2] / 2],
            id,
          )
        const dx = q.size[normal[1] ? 1 : 0] / 2,
          low = stacked && origin[2] < z
        apply(
          g,
          at(17 + (stacked && low ? 13 : 0), stacked ? (low ? 4 : -4) : 0),
          corners(at, stacked && !low ? 0 : -dx, stacked && low ? 0 : dx, -6.98, 6.98),
        )
        continue
      }
      const center: Triple = origin || [
        x + ((normal[0] ?? 0) * q.size[0]) / 2,
        y + ((normal[1] ?? 0) * q.size[1]) / 2,
        z + ((normal[2] ?? 0) * q.size[2]) / 2 + (def.sataParts ? 0 : n ? 3.015 : -3.015),
      ]
      const portZ = center[2]
      const at = (u: number, v: number) =>
        project(
          map3(center, (t, i) => t + (across[i] ?? 0) * u + (up[i] ?? 0) * v),
          id,
        )
      const label = origin
        ? at(0, portZ < z ? -10.4 : 10.4)
        : def.sataParts
          ? at(0, n % 2 ? -12 : 12)
          : at(n ? 13 : -13, n ? 5 : -5)
      apply(g, label, corners(at, -6.98, 6.98, -2.52, 2.52))
    }
  }
}
import { spreadCovers } from './spread.ts'
import { powerPose } from '../power-path.ts'
type Planned = StagePlan & { padding: Insets }
function shot(s: AtlasShot | undefined, key: string): AtlasView | undefined {
  const item = s?.[key]
  if (item && isView(item)) return item
}
function isView(item: AtlasView | Record<string, AtlasView>): item is AtlasView {
  return typeof item.view === 'string'
}
function placement(root: HTMLElement, def: AtlasScene, state: AtlasState, parts: AtlasParts): Planned {
  const w = root.clientWidth,
    h = root.clientHeight
  const compact = w < 865 || h < 480
  const selected = def.parts[state.selected]
  const s = selected && def.shots[selected.id]
  const hole = state.hole ? 'hole' + state.hole : ''
  const overview = def.views[state.bare ? 'bare' : state.explode ? 'explode' : state.side] || def.views.normal
  if (!overview) throw Error('Missing overview camera')
  const main =
    (state.edgeFace && s?.contact?.[state.edgeFace]) ||
    (state.lightPoint && s?.points?.[state.lightPoint]) ||
    shot(s, state.vramMode || state.wifiView || hole) ||
    (state.joint && s?.released) ||
    s?.main
  const a = state.tracking ? s?.route : shot(s, state.socketMode) || main
  const plan: AtlasView & { joint: number; padding: Insets } = {
    padding: [0, 0, 0, 0],
    ...(a || (!def.assembly && state.explode ? spreadCovers(overview, def, parts) : overview)),
    clay: state.clay,
    joint: state.joint,
  }
  // The back and the I/O face are viewing modes. Full-surface selection glow
  // on the metal hides the original colour and the stamped holes.
  if (
    !def.assembly &&
    ['back', 'rear'].includes(selected?.view ?? '') &&
    !state.tracking &&
    plan.lit?.length === 1
  )
    plan.lit = []
  const panel = root.querySelector<HTMLElement>('.routeControl'),
    tip = root.querySelector<HTMLElement>('.tip:not(.hovered),.groupGuide')
  const layers = root.querySelector<HTMLElement>('.cpuLayers')
  const finish = layers?.classList?.contains('timedSpread') && root.querySelector<HTMLElement>('.stageFinish')
  const stacked = finish && finish.offsetTop > h * 0.5 ? h - finish.offsetTop + 8 : 0
  const lower = tip
    ? Math.min(tip.offsetHeight + 22, h * 0.5)
    : layers
      ? Math.max(layers.offsetHeight + 22, stacked)
      : 0
  if (state.explode && !s && state.cpuSpread !== undefined && Number.isFinite(state.cpuSpread))
    plan.amount = (overview.amount ?? 1) * state.cpuSpread
  const reserve = compact ? Math.min(51, h * 0.15) : Math.min(60, h * 0.14)
  plan.padding = [10, reserve, 10, lower || reserve * 0.8]
  if (!s && state.side === 'trays' && state.trayBank?.[0]) {
    // A dock on a card has no pull-out tray. Keep the board and retainers
    // in view and expose the socket using its authored inspection mask.
    if (state.cardBays) {
      const covers = state.trayBank.flatMap((t) => def.shots[t.id]?.main?.hidden || [])
      return {
        ...plan,
        view: 'angle',
        amount: 0,
        lit: plan.lit && new Set(plan.lit),
        direction: state.trayBank[0].m2
          ? state.trayBank[0].normal
          : def.views.inside?.direction || plan.direction,
        hidden: new Set(covers),
      }
    }
    const keep = new Set(state.trayBank.flatMap((t) => [t.id, ...(t.members || [])]))
    // A carrier can have subparts driven by its parent, e.g. a light pipe.
    for (const part of parts.values()) if (part.parent && keep.has(part.parent)) keep.add(part.id)
    const { normal, along } = state.trayBank[0]
    let direction: Triple | undefined
    if (normal && along) {
      const [x, y, z] = normal,
        [i, j, k] = along
      const out: Triple = [z * j - y * k, x * k - z * i, y * i - x * j]
      direction = map3(out, (v, n) => v * 0.91 - normal[n] * 0.48 + (n === 1 ? 0.91 : 0))
    }
    return {
      view: 'angle',
      amount: 0,
      frame: [...keep],
      clay: state.clay,
      direction,
      fit: 1.15,
      hidden: new Set([...parts.keys()].filter((k) => !keep.has(k))),
      padding: plan.padding,
    }
  }
  if (state.power) {
    const bar = root.querySelector<HTMLElement>('.powerPanel')
    const padding: Insets = compact
      ? [8, reserve, 10, Math.min(h * 0.46, (bar?.offsetHeight || 140) + 15)]
      : [(bar?.offsetWidth || 280) + 36, reserve, 18, 32]
    return powerPose(state.power, def, padding, state.clay)
  }
  if (state.tracking) {
    const panelHeight = panel?.offsetHeight || 100
    plan.padding = compact
      ? [8, reserve, 10, Math.min(h * 0.46, panelHeight + 15)]
      : [(panel?.offsetWidth || 230) + 37, reserve, 20, 35]
    if (state.tracking !== 'm2all') {
      // Fit only the requested signal group. Reserve the same space for inactive
      // and active lanes so toggling a device never pans or rescales the board.
      const frameKeys = state.plan?.frameKeys
      if (compact && state.plan?.tags?.some((t) => t.connector)) plan.padding[2] = Math.min(76, w * 0.18)
      const coords: (Pair | Triple)[] =
        !frameKeys && state.plan?.scoped
          ? state.plan.links.flatMap((g) => g.paths.flat())
          : (frameKeys || def.routes?.[state.tracking] || []).flatMap((k) =>
              (def.wires?.[k] || []).flatMap((g) => g.paths.flat()),
            )
      if (coords.length) {
        if (state.tracking === 'ram')
          for (const id of def.memory?.parts || []) {
            const part = def.parts.find((q) => q.id === id)
            const [a, b] = def.memory?.axis || [0, 1]
            if (part?.anchor)
              for (const d of [-73, 73]) coords.push([part.anchor[0] + d * a, part.anchor[1] + d * b])
          }
        const bounds = (i: 0 | 1): [number, number] => [
          Math.min(...coords.map((q) => q[i])),
          Math.max(...coords.map((q) => q[i])),
        ]
        const [x0, x1] = bounds(0),
          [y0, y1] = bounds(1)
        plan.frame = '@tracks'
        plan.center = [(x0 + x1) / 2, (y0 + y1) / 2, -13]
        plan.width = Math.max(128, x1 - x0 + 72)
        plan.fitHeight = Math.max(97, y1 - y0 + 55)
        plan.direction = [0, -0.115, 1]
      }
    }
  } else if (!s && state.side === 'normal' && !state.explode && !state.bare) {
    plan.fitY = def.assembly ? 1.12 : 1.045
    plan.fitX = compact ? 1.045 : 1.22
  }
  if (s && selected && def.drives && selected.id === def.targets.m2all) {
    const [l, t, r, b] = plan.padding
    const wide = !s.tall || (w - l - r) / (h - t - b) > 1.08
    Object.assign(plan, wide ? main : s.tall, { clay: state.clay, fitX: 1.058, fitY: 1.075 })
    plan.frame = [
      def.pcbId || 'PCB',
      ...new Set(
        def.drives.flatMap((d) => [d.cover, ...(d.coverParts || [])]).filter((id): id is string => !!id),
      ),
    ]
    if (state.length) plan.lit = def.drives.filter((d) => accepts(d, state.length)).map((d) => d.part)
  }
  const gatePart = state.mux?.part
  const pose = gatePart && def.shots[gatePart]?.main
  if (state.mux && gatePart && pose) {
    const m = state.mux
    const planForGate: Planned = {
      ...pose,
      hidden: new Set(pose.hidden || []),
      lit: new Set(m.packages.map((p) => p.part || gatePart)),
      padding: plan.padding,
      fitX: 1.92,
      fitY: 2.14,
      clay: state.clay,
      direction: m.side === 'back' ? [0.04, -0.24, -1] : [0.04, -0.24, 1],
    }
    return planForGate
  }
  if (state.cardBays && state.bayDrives?.some((u) => u.key === selected?.id)) {
    // The connector's empty end-on shot looks straight into a seated drive.
    // Fit the full assembly, even while that drive is still streaming.
    const tray = state.trayBank?.find((t) => t.id === selected?.id)
    plan.direction = tray?.m2 ? tray.normal : def.views.normal?.direction || plan.direction
    plan.frame = [...parts.keys()]
    plan.fit = 1.1
  }
  let hidden = plan.hidden ? new Set(plan.hidden) : undefined
  if (def.assembly && s && selected) hidden?.delete(selected.id)
  // A board shot can include a boolean inserts flag. Track active owners separately.
  if (state.inserts) hidden = new Set([...(hidden || []), ...state.insertHidden])
  return {
    ...plan,
    hidden,
    lit: plan.lit && new Set(plan.lit),
    insertOwners: state.inserts && new Set(state.inserts),
  }
}
// Focus shots are curated for close-ups. All visible dies still need a
// pickable marker in the open view, including sibling compute and I/O dies.
// The regular occlusion test suppresses buried dies until they separate.
function packageMarkers(p: HardwareProduct, def: AtlasScene, parts: AtlasParts) {
  if (p.chassis) return chassisMarkers(parts, p.chassis)
  const markers = def.markers || []
  if (p.type !== 1 || !p.scene || !def.assembly) return markers
  const named = new Set(markers.map((m) => m.part))
  const result = [...markers]
  for (const [id, c] of parts) {
    if (c.kind !== 'die' || c.hotspot === false || named.has(id) || !c.center || !c.size) continue
    const [x, y, z] = c.center
    const rear = c.side === 'back'
    result.push({
      part: id,
      owner: id,
      covered: true,
      rear,
      origin: [x, y, z + (rear ? -0.5 : 0.5) * c.size[2]],
    })
  }
  return result
}

type Marker = (AtlasMarker | (CaseMarker & { toLocal?: Quaternion })) & { i: number }
function stageModel(model: ModelData | undefined): model is StageModel {
  const dimensions = model?.dimensions
  return (
    !!model &&
    Array.isArray(model.components) &&
    !!dimensions &&
    Number.isFinite(dimensions.width) &&
    Number.isFinite(dimensions.height) &&
    Number.isFinite(dimensions.depth)
  )
}
function isBoard(scene: AtlasScene): scene is BoardProfile {
  return 'hubs' in scene && Array.isArray(scene.hubs)
}
export function mountPackage(
  root: HTMLElement,
  p: HardwareProduct,
  state: AtlasState,
  onPick: ClassicPick,
  onHover: (index: number) => void,
  report: (event: StageStatus) => void,
  threadFallback?: () => void,
): ClassicView {
  const data = p.data
  if (!stageModel(data)) throw Error('Missing model dimensions or components')
  const supportsSample = !!data.skill
  const scene =
    p.scene || (p.assembly ? assemblyProfile({ ...p, data, assembly: p.assembly }) : profileFor(p))
  const host = root.querySelector<HTMLElement>('.packageHost')
  if (!scene || !host) throw Error('Missing model scene or viewport')
  const def: AtlasScene = scene
  const parts = new Map(data.components.map((q) => [q.id, q]))
  const hasShell = root.hasAttribute('data-shell-off')
  let shellOff = !!state.shellHidden,
    orbit: Triple | undefined
  const groups = partGroups(def, data.components)
  let hiddenKey = '',
    omitted = new Set<string>(),
    hidden = new Set<number>()
  const layerOwners =
    p.type === 1
      ? new Set(
          data.components
            .filter((c) => ['ihs', 'die', 'tim', 'pcb', 'interconnect'].includes(c.kind ?? ''))
            .map((c) => c.id),
        )
      : null
  const tags = [...root.querySelectorAll<HTMLElement>('.pin')],
    lines = [...root.querySelectorAll<SVGPolylineElement>('.connector')]
  function hideLabel(i: number) {
    const tag = tags[i],
      line = lines[i]
    if (tag) tag.hidden = true
    if (line) line.style.display = 'none'
  }
  const trays: Marker[] = (state.trayBank || [])
    .map((t) => {
      const c = parts.get(t.id)
      if (!c || !Array.isArray(t.normal) || !Array.isArray(t.along)) return
      const [x, y, z] = t.normal,
        [i, j, k] = t.along
      const delta: Triple = [z * j - y * k, x * k - z * i, y * i - x * j]
      const origin = map3(
        c.center,
        (v, axis) => v + delta[axis] * c.size[axis] * 0.46 * (axis === 1 ? -1 : 1),
      )
      return { origin, part: t.id, i: indexFor(def, t.id) }
    })
    .filter((t): t is NonNullable<typeof t> => !!t && t.i >= 0)
  const readCase = () =>
    p.chassis?.profiles
      ? caseView(
          p.chassis,
          state.caseProfile ?? '',
          def,
          parts,
          data.dimensions,
          state.caseInsert,
          state.caseEdition,
        )
      : undefined
  let profileId = state.caseProfile,
    editionId = state.caseEdition,
    insertId = state.insertId,
    chassis = readCase()
  // Install the initial pose before the first GLB frame, including in a worker.
  const casePose = chassis?.pose
  const markers = (): Marker[] =>
    (chassis?.markers || packageMarkers(p, def, parts))
      .map((m) => ({ ...m, i: indexFor(def, m.part) }))
      .filter((m) => m.i >= 0)
  let labels = markers()
  const match = (hit: StageHit | null) =>
    !hit || chassis?.pose.hidden.has(hit.id) || state.shellHidden?.has(hit.id)
      ? -1
      : pickedPart(groups, def.pick, hidden, hit?.id)
  let shape = '',
    fx = '',
    layoutKey = '',
    surfaceKey: string | undefined = '',
    rotorKey = '',
    loaded = false,
    closed = false
  let stage: Pick<ReturnType<typeof mountStage>, 'act' | 'arrange' | 'overlay' | 'capture' | 'close'>,
    bayKey = ''
  const source = p.modelUrl || window.PS_ASSETS?.[p.id + '-glb']
  if (!source) throw new Error('模型包缺少 GLB 入口')
  const selected = (v: StageHit) => onPick(match(v))
  const hover = (v: StageHit | null) => onHover(match(v))
  function status(o: StageStatus) {
    if (closed) return
    state.hdr = o.hdr
    if (o.trayStatus) state.displaced = o.trayStatus.displaced
    if (o.loaded && !loaded) {
      loaded = true
      queueMicrotask(() => sync(true))
    }
    report(o)
  }
  for (const t of tags) t.hidden = true
  if (threadFallback && canIsolate()) {
    const covered = layerOwners
      ? labels.filter((m) => m.covered).map((m) => ({ id: m.owner || m.part, origin: m.origin }))
      : []
    stage = isolatedPackage(host, source, data, status, {
      casePose,
      pick: selected,
      hover,
      covered,
      blockers: layerOwners,
      fallback: threadFallback,
    })
  } else stage = mountStage(host, source, data, status, { pick: selected, hover, casePose })
  // A shared link may start with the shell off. Queue the same mask before
  // the first GLB frame, including while an offscreen canvas is loading.
  const readPlan = () => shellView(placement(root, chassis?.def || def, state, parts), state.shellHidden)
  if (state.shellHidden) stage.arrange({ ...readPlan(), plate: state.plate, instant: true })
  const canvas = host.querySelector('canvas')
  if (!canvas) {
    stage.close()
    throw Error('Missing viewport canvas')
  }
  canvas.tabIndex = 0
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', root.getAttribute('aria-label') || p.name)
  function overlay(project: StageProject, w: number, h: number, direction: Vector3, world: number[]) {
    if (hasShell) orbit = direction.toArray()
    if (state.tracking && state.plan) projectLanes(root, state.plan, project)
    if (state.groupMode && isBoard(def)) footprintLayer(root, def, parts, state, project, omitted)
    if (def.parts[state.selected]?.kind === 'mounts' && isBoard(def)) {
      for (const el of root.querySelectorAll<SVGElement>('[data-bore]')) {
        const m = def.mounts?.[Number(el.dataset.bore) - 1],
          xy = m && project(m.origin)
        el.style.display = xy ? '' : 'none'
        if (xy) el.setAttribute('transform', 'translate(' + xy.join(' ') + ')')
      }
    }
    const visible: Parameters<typeof layoutLabels>[0] = []
    const overview = state.side === 'trays' && state.selected < 0
    const bank =
      overview && w < 660 && trays.length > 4
        ? trays.filter((m, i) => i % 2 === 0 || m.part === state.activeTray)
        : trays
    const activeLabels = overview ? bank : labels
    const viewHidden = (chassis?.def || def).views[state.side]?.hidden
    if (trays.length) {
      for (const { i } of [...labels, ...trays]) {
        if (activeLabels.some((m) => m.i === i)) continue
        hideLabel(i)
      }
    }
    for (const marker of activeLabels) {
      const { i, origin, part, owner, rear, covered, cover } = marker
      const tag = tags[i],
        link = lines[i]
      const blockers = covered && state.labels && state.selected < 0 ? layerOwners : null
      const pt = project(origin, owner || part, blockers)
      const face = overview
        ? true
        : 'axis' in marker
          ? chassisMarkerVisible(
              marker,
              marker.toLocal ? direction.clone().applyQuaternion(marker.toLocal) : direction,
              state.explode ? 'explode' : state.side || 'normal',
              state.explode ? undefined : viewHidden,
            )
          : rear
            ? direction.z < -0.055
            : direction.z > 0.055
      const blocked =
        !overview &&
        def.assembly &&
        !state.explode &&
        ('chassis' in def && def.chassis
          ? viewHidden?.includes(owner || part) || (covered && !['frame', 'inside'].includes(state.side))
          : (covered && state.side !== 'inside') || (cover && state.side === 'inside'))
      const show =
        pt &&
        !!tag &&
        state.selected < 0 &&
        face &&
        !blocked &&
        !omitted.has(owner || part) &&
        !hidden.has(i) &&
        !state.displaced?.includes(owner || part) &&
        !state.insertHidden?.includes(owner || part) &&
        !state.shellHidden?.has(owner || part) &&
        !state.shellHidden?.has(part) &&
        !state.bare &&
        pt[0] > 12 &&
        pt[1] > 22 &&
        pt[0] < w - 12 &&
        pt[1] < h - 22
      if (!tag || !link) continue
      tag.hidden = !show
      link.style.display = show ? '' : 'none'
      if (!show) continue
      const [x, y] = pt,
        side = x < w * 0.5 ? -1 : 1,
        label = tag.querySelector('span')
      if (label) visible.push({ x, y, i, side, dy: side * 0.04, tag, label, visible: true })
    }
    layoutLabels(visible, lines, w, h, state, 1, root)
    root.querySelectorAll('.axis g').forEach((g, i) => {
      const x = world[i],
        vertical = world[4 + i],
        line = g.querySelector('line'),
        text = g.querySelector('text')
      if (x === undefined || vertical === undefined || !line || !text) return
      const y = -vertical
      line.setAttribute('x2', String(x * 24))
      line.setAttribute('y2', String(y * 24))
      text.setAttribute('x', String(x * 33))
      text.setAttribute('y', String(y * 33 + 3))
    })
  }
  stage.overlay(overlay)
  let lensSetting: number | undefined
  function sync(instant = false, force = false) {
    if (closed || !loaded) return
    if (lensSetting !== state.focal) {
      lensSetting = state.focal
      stage.act('focal', lensSetting)
    }
    const visibilityKey = state.hiddenParts?.join(',') || ''
    if (visibilityKey !== hiddenKey) {
      hiddenKey = visibilityKey
      omitted = hiddenOwners(groups, state.hiddenParts)
      hidden = hiddenLabels(groups, state.hiddenParts)
      stage.act('hiddenParts', [...omitted])
    }
    if (state.bayDrives) {
      const key = state.bayAttempt + '|' + state.bayDrives.map((u) => u.key + '=' + u.src).join('|')
      if (key !== bayKey) {
        bayKey = key
        stage.act('trayDrives', state.bayDrives)
      }
    }
    if (surfaceKey !== state.finish?.id) {
      surfaceKey = state.finish?.id
      stage.act('finish', state.finish?.materials || null)
    }
    const shafts = state.diagram || !root.clientWidth || !root.clientHeight ? null : state.rotors
    const mark = shafts?.length ? shafts.join('|') + '@' + state.spinRatio : ''
    if (mark !== rotorKey) {
      stage.act('impellers', shafts ? { ids: shafts, scale: state.spinRatio } : null)
      rotorKey = mark
    }
    if (state.diagram || !root.clientWidth || !root.clientHeight) {
      if (fx !== 'suspend') {
        stage.act('lighting', { suspended: true })
        fx = 'suspend'
      }
      return
    }
    const profileChanged =
      editionId !== state.caseEdition ||
      profileId !== state.caseProfile ||
      (!!chassis && insertId !== state.insertId)
    if (profileChanged) {
      profileId = state.caseProfile
      editionId = state.caseEdition
      insertId = state.insertId
      chassis = readCase()
      for (const { i } of labels) {
        hideLabel(i)
      }
      labels = markers()
    }
    const next = [
      state.selected,
      state.side,
      state.tracking,
      state.screen,
      state.explode,
      state.bare,
      state.wifiView,
      state.joint,
      state.hole,
      state.mux?.id,
      state.plan?.branch?.value,
      state.power?.node.id,
      state.power?.whole,
      state.fanLimit,
      state.lightPoint,
      state.edgeFace,
      state.vramMode,
      state.socketMode,
      state.cardBays ? bayKey : '',
      state.plate,
    ].join('|')
    // Reserve the controls in projection space: the drawing canvas and
    // picking coordinates still cover exactly the same viewport.
    const desk = root.querySelector<HTMLElement>('.rgb-desk')
    const compactDesk = desk && root.clientWidth <= 600
    const inset: Insets | null = desk
      ? compactDesk
        ? [
            8,
            Math.min(
              root.clientHeight * 0.32,
              (root.querySelector<HTMLElement>('.stageTop')?.getBoundingClientRect().bottom || 0) -
                root.getBoundingClientRect().top +
                8,
            ),
            8,
            Math.min(root.clientHeight * 0.54, desk.offsetHeight + 15),
          ]
        : desk.classList.contains('on-left')
          ? [desk.offsetWidth + 28, 0, 10, 0]
          : [10, 0, desk.offsetWidth + 28, 0]
      : null
    const tool = (chassis || hasShell) && root.querySelector<HTMLElement>('.stageTop')
    const dock = (chassis || state.inserts) && root.querySelector<HTMLElement>('.coolingDock')
    const topInset = tool ? tool.offsetTop + tool.offsetHeight + 6 : 0
    const lowInset = dock ? root.clientHeight - dock.offsetTop + 6 : 0
    const k = [
      root.clientWidth,
      root.clientHeight,
      inset?.join(','),
      topInset,
      lowInset,
      state.length,
      state.clay,
      state.cpuSpread,
      state.insertId,
      state.caseProfile,
      state.caseEdition,
      root.querySelector<HTMLElement>('.routeControl')?.offsetHeight,
      root.querySelector<HTMLElement>('.tip:not(.hovered),.groupGuide')?.offsetHeight,
    ].join('|')
    const viewChanged = shape !== next
    const shellChanged = shellOff !== !!state.shellHidden
    if (viewChanged || layoutKey !== k || force || shellChanged) {
      const plan = readPlan()
      // A card can grow past the old crop when the shell is put back. Refit
      // its new bounds along the user's viewing direction, also in a worker.
      if (shellChanged && !viewChanged && !force && orbit) plan.direction = [...orbit]
      shellOff = !!state.shellHidden
      if (hasShell && root.clientWidth < 550 && state.selected < 0)
        plan.padding[2] = Math.max(
          plan.padding[2],
          (root.querySelector<HTMLElement>('.cam')?.offsetWidth || 0) + 12,
        )
      if (tool) plan.padding[1] = Math.max(plan.padding[1], Math.min(root.clientHeight * 0.38, topInset))
      if (chassis && profileChanged) plan.casePose = chassis.pose
      if (dock) plan.padding[3] = Math.max(plan.padding[3], Math.min(root.clientHeight * 0.32, lowInset))
      if (inset) {
        for (const i of [0, 1, 2, 3] as const) plan.padding[i] = Math.max(inset[i], plan.padding[i])
      }
      const keep =
        !viewChanged &&
        !force &&
        layoutKey.split('|').slice(0, 5).join('|') === k.split('|').slice(0, 5).join('|')
      shape = next
      layoutKey = k
      stage.arrange({
        ...plan,
        plate: state.plate,
        ...(state.selector ? { offset: state.selector } : {}),
        instant: instant || !viewChanged || force || profileChanged || shellChanged,
        stay: keep && !shellChanged && (!profileChanged || (state.selected < 0 && !state.explode)),
      })
    }
    const settings: Partial<StageLighting> = {
      suspended: false,
      clay: state.clay,
      ao: state.ao,
      gi: state.gi,
      ev: state.ev,
      rgb: state.rgb,
      lighting: state.lighting || null,
      pixelScreen: state.pixelScreen || null,
      identify: state.identify || null,
      yaw: state.yaw,
      photography: state.photography,
      paper: state.paper,
      ...(state.recipe ? { recipe: state.recipe } : {}),
    }
    if (supportsSample) settings.sample = state.sample || null
    const lightKey = JSON.stringify(settings)
    if (fx !== lightKey) {
      fx = lightKey
      stage.act('lighting', settings)
    }
    stage.overlay(overlay)
  }
  const obs = new ResizeObserver(() => sync(true))
  obs.observe(root)
  function action(cmd: string) {
    if (['reset', 'focus', 'front', 'back'].includes(cmd)) sync(false, true)
    if (['in', 'out'].includes(cmd)) stage.act('zoom', cmd === 'in' ? 1 / 1.18 : 1.18)
    const directions: Record<string, Pair> = {
      left: [-0.28, 0],
      right: [0.28, 0],
      up: [0, 0.28],
      down: [0, -0.28],
    }
    const dir = directions[cmd]
    if (dir) stage.act('orbit', dir)
  }
  canvas.onkeydown = (e) => {
    const bindings: Record<string, string> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowRight: 'right',
      ArrowLeft: 'left',
      '+': 'in',
      '=': 'in',
      '-': 'out',
      Home: 'focus',
      0: 'focus',
    }
    const code = bindings[e.key]
    if (code) {
      action(code)
      e.preventDefault()
    }
  }
  return {
    visibilityGroups: groups.members,
    action,
    schedule: () => sync(),
    photo: async () => {
      const blob = await stage.capture(),
        url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'PartScope-' + p.id + '.png'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    },
    destroy() {
      closed = true
      obs.disconnect()
      stage.close()
    },
  }
}
