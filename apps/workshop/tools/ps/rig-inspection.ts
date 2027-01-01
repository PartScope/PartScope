import type {
  Evaluation,
  CaseFit,
  GpuInfo,
  AssemblyLayout,
  AssemblyAsset,
  AssemblyAssets,
  HardwareRole,
  ChassisInfo,
  HardwareProduct,
} from '@partscope/fit/types'
// ps-rig uses the builder's solved poses and the original GLBs. All reports,
// including the witnesses on the panels, are in the solver's millimetres.
import { Matrix4, Vector3 } from 'three'
import { at, vector as xyz } from '../../engine/coordinates.ts'
import {
  inspectionProduct,
  inspectionViewer,
  type InspectionPart,
  type InspectionCandidate,
} from './inspection-input.ts'
import type { BuildInput } from './station.ts'
import { inventory, exampleFor } from '@partscope/fit/inventory'
import { sanitize, evaluate } from '@partscope/fit/selection'
import { plan, caseMatrices, powerDatum } from '@partscope/fit/placement'
import { profileBasis, profileCheckKey } from '@partscope/fit/case-profiles'
import { fanSeat, parkedHardware } from '@partscope/fit/case-fit'
import { storageHidden } from '@partscope/fit/storage'
import { replacedFans } from '@partscope/fit/liquid'
import { gpuHidden } from '@partscope/fit/cooling'
import { point3, tongueSize } from '@partscope/fit/pcie'
import { readHeader } from '../../engine/glb.ts'
import {
  fixture,
  scanBoxes,
  scanMeshes,
  trayReview,
  nearestSurface,
  contactRegion,
  type FixturePart,
  type Volume,
} from './fixture.ts'
import { installedFrame, installedParts } from './cooler-survey.ts'

function removedParts(r: Evaluation, layout: AssemblyLayout) {
  const h = r.v.chassis
  const c = r.fit.case
  if (!c || !h?.groups) throw Error('Missing case layout')
  const installed = !!c.psu && !r.unplaced.has('psu')
  return new Set([
    ...parkedHardware(h, c.powerMount, !!layout.plan.psu),
    ...(layout.riserParts || []),
    ...(layout.expansionParts || []),
    ...storageHidden(r.fit),
    ...replacedFans(h, r.fit, r.unplaced),
    ...(layout.plan.board && c.posts && 'hidden' in c.posts ? c.posts.hidden : []),
    ...(c.rear || installed ? h.groups.looseCable || [] : []),
    ...(c.removeSideBracket && !r.unplaced.has('cooler') ? h.groups.sideBracket : []),
  ])
}

async function installedHousing(
  bytes: Uint8Array,
  basis: Matrix4,
  removed: Set<string>,
  fit: CaseFit,
  unplaced: Set<string>,
) {
  // The fixture puts each original point through R first. caseMatrices
  // contains the conjugated owner adjustment plus any later installation move.
  const parts = await fixture(bytes, basis, [...removed])
  const housing = installedFrame(parts, fit.rear, caseMatrices(fit, unplaced))
  if (fit.posts && 'copies' in fit.posts && fit.posts.copies?.length && !unplaced.has('board')) {
    // A spare is cut from the post in its profile home, even if the original
    // post is reassigned to another hole during this same build.
    const home = caseMatrices({ ...fit, posts: undefined }, unplaced)
    for (const { id, translation, to } of fit.posts.copies) {
      const source = parts.find((p) => p.id === id)
      if (!source) continue
      const move = new Matrix4().makeTranslation(...xyz(translation))
      const initial = home.get(id)
      if (initial) move.multiply(initial)
      const copy = at(installedFrame([source], null, new Map([[id, move]])), 0)
      housing.push({ ...copy, id: id + '@' + to })
    }
  }
  return housing
}

// Only the selected side gauge is active. Its check must see the same
// transformed, stripped frame as the other collision queries.
type SideStack = NonNullable<CaseFit['stack']>
function sideContacts(stack: SideStack, housing: FixturePart[], components: InspectionPart[]) {
  const hits = new Map<string, SideStack['hits'][number]>()
  const owners = new Map(components.map((p) => [p.id, p]))
  for (const [name, bounds] of [
    ['radiator', stack.box],
    ['fan', stack.bank],
  ] as const) {
    const ids = scanBoxes(housing, { [name]: bounds })[0]?.hits || []
    for (const id of ids) {
      if (hits.has(id)) continue
      const p = owners.get(id)
      const clip = contactRegion(
        housing.find((part) => part.id === id),
        bounds,
      )
      hits.set(id, { id, name: p?.label || p?.name || id, clip, flexible: p?.kind === 'cable' })
    }
  }
  return [...hits.values()]
}

function inspectionBoxes(r: Evaluation, layout: AssemblyLayout, removed: Set<string>) {
  const fit = r.fit.case
  if (!fit || !r.v.chassis?.mounts) throw Error('Missing installation datums')
  const boxes: Record<string, Volume | null | undefined> = {
    psu: r.unplaced.has('psu') ? null : fit.psu?.box,
    gpu: r.unplaced.has('gpu') ? null : fit.gpu,
  }
  for (const original of r.v.chassis.mounts.fans) {
    const seat = fit.rear?.fans.find((s) => s.id === original.id) || original
    if (!removed.has(seat.owner)) boxes[seat.id] = fanSeat(seat, { diameter: seat.size, thickness: 25 }).box
  }
  for (const seat of fit.fans) boxes['chosen-' + seat.id] = seat.box
  if (fit.stack) {
    boxes.sideRadiator = fit.stack.box
    boxes.sideBank = fit.stack.bank
  }
  for (const part of (layout.dims || []).filter((q) => ['cpu', 'cooler'].includes(q.id))) {
    const { center, size } = part
    if (!center || !size) throw Error('Missing envelope for ' + part.id)
    const a = center.toArray()
    boxes[part.id] = {
      min: a.map((x, k) => x - at(size, k) / 2),
      max: a.map((x, k) => x + at(size, k) / 2),
    }
  }
  if (fit.coolerZones?.length && !r.unplaced.has('cooler'))
    for (const [i, b] of fit.coolerZones.entries()) boxes['cooler-' + b.id + '-' + i] = b
  return boxes
}

function panelGap(housing: FixturePart[], card: FixturePart[], groups: NonNullable<ChassisInfo['groups']>) {
  const panels = new Set([...groups.open, ...(groups.back || [])])
  let closest: ReturnType<typeof nearestSurface>
  for (const panel of housing) {
    if (!panels.has(panel.id)) continue
    const margin = panel.bounds.clone().expandByScalar(closest?.gap ?? 30)
    for (const part of card) {
      if (!margin.intersectsBox(part.bounds)) continue
      const witness = nearestSurface(panel, part, closest?.gap ?? 30)
      if (witness && (!closest || witness.gap < closest.gap)) closest = witness
      if (closest?.gap === 0) return closest
    }
  }
  return closest
}

// Older cards sometimes register only a contact owner. The actual tongue
// can supply a tip, but the centre of the shroud is never a mating datum.
function cardAnchor(parts: FixturePart[], info?: GpuInfo) {
  const names = [info?.edge?.id, 'x16', 'pcie-adapter-edge'].filter((id): id is string => !!id)
  const edge = names.map((id) => parts.find((p) => p.id.toLowerCase() === id.toLowerCase())).find(Boolean)
  if (!edge || !tongueSize(edge.bounds.getSize(new Vector3()).toArray())) return
  const tip = edge.bounds.getCenter(new Vector3()).setY(edge.bounds.min.y)
  if (point3(info?.edge?.tip) && tip.distanceTo(new Vector3(...info.edge.tip)) > 0.025)
    throw Error('显卡金手指末端与登记位置不一致')
  return tip
}

interface FrameReport {
  id: string
  release: string
  bodies: number
  frameContacts: ReturnType<typeof scanMeshes>
}
interface BoardReport extends FrameReport {
  trayClearances: ReturnType<typeof trayReview>
  envelopes: ReturnType<typeof scanBoxes>
}
interface PsuReport extends FrameReport {
  boardContacts?: ReturnType<typeof scanMeshes>
}
interface GpuReport extends PsuReport {
  bracket?: string
  hidden: string[]
  datum: number[]
  at: number[]
  quaternion: number[]
  panelWithin30mm: ReturnType<typeof panelGap>
  envelopes: ReturnType<typeof scanBoxes>
  supply?: Pick<FrameReport, 'id' | 'release' | 'bodies'> & { contacts: ReturnType<typeof scanMeshes> }
}
interface RigInput {
  row: InspectionCandidate & { rig?: unknown; chassis: object; url?: string }
  products: readonly unknown[]
  source?: BuildInput
  bytes: Uint8Array
  components: InspectionPart[]
  read: (url: string) => Uint8Array
}
export async function inspectRig({ row, products, source, bytes, components, read }: RigInput) {
  const candidate = inspectionProduct(row)
  const index = inventory([
    ...products.map(inspectionProduct).filter((q) => q.id !== candidate.id),
    candidate,
  ])
  const input = source?.configuration || source || exampleFor(index, candidate.id)
  const config = sanitize({ ...input, chassis: candidate.id })
  let r = evaluate(index, config)
  if (!r.fit.case || !r.v.chassis?.groups) throw Error('当前机箱缺少有效的装机基准')
  const h = r.v.chassis
  const placed = (role: HardwareRole) => (r.unplaced.has(role) ? undefined : r.rows[role]?.product)
  const bp = placed('board'),
    gp = placed('gpu'),
    supply = placed('psu')
  const details = (p: HardwareProduct): AssemblyAsset =>
    p.viewerUrl ? { p, ...inspectionViewer(read(p.viewerUrl)) } : { p, data: p.data, profile: p.profile }
  const assets: AssemblyAssets = {}
  if (bp?.viewerUrl || bp?.data) assets.board = details(bp)
  if (supply?.modelUrl) assets.psu = details(supply)
  for (const card of r.fit.expansion.cards)
    if (card.place && card.row?.product) assets['aic@' + card.key] = { p: card.row.product }
  let graphics: FixturePart[] | undefined
  if (gp?.modelUrl && assets.board) {
    const loop = r.fit.case.gpuLoop ? r.v.gpu?.radiator : undefined
    const omit = [...(loop?.parts || []), ...(loop?.hoses?.map((h) => h.mesh || h.id) || [])]
    graphics = await fixture(read(gp.modelUrl), [0, 0, 0], omit)
    assets.gpu = { p: gp, anchors: { pegTip: cardAnchor(graphics, r.v.gpu) } }
  }
  const layout = plan(r, assets, config)
  const removed = removedParts(r, layout)
  const basis = profileBasis(h)
  const housing = await installedHousing(bytes, basis, removed, r.fit.case, r.unplaced)
  if (r.fit.case.stack) {
    const stack = r.fit.case.stack
    candidate.sideChecks = { [profileCheckKey(h, stack.key)]: sideContacts(stack, housing, components) }
    r = evaluate(index, config)
  }
  const fit = r.fit.case
  if (!fit) throw Error('Missing case layout after contact inspection')
  const boxes = inspectionBoxes(r, layout, removed)
  const result = {
    id: candidate.id,
    config,
    caseProfile: h.activeProfile?.id,
    layoutType: h.layout,
    physicalToFit: basis.toArray(),
    turnDegrees: 90 * (r.fit.coolerTurn || 0),
    extension: r.fit.extension,
    missing: r.missing,
    unplaced: [...r.unplaced],
    layout: fit,
    parts: housing.length,
    cases: Object.keys(boxes).filter((k) => boxes[k]),
    outside: scanBoxes(housing, boxes),
    warnings: r.issues.filter((i) => ['bad', 'check', 'warn'].includes(i.level)).map((i) => i.label),
    hidden: [...removed, ...layout.hidden],
  }
  let board: FixturePart[] | undefined, psu: FixturePart[] | undefined
  const mount = layout.plan.board?.[0]
  let boardReport: BoardReport | undefined, psuReport: PsuReport | undefined, gpuReport: GpuReport | undefined
  if (bp?.modelUrl && mount?.center && mount.rot && mount.scale) {
    if (mount.scale.toArray().some((v) => v !== 1)) throw Error('此版检查器需要原生比例的主板。')
    const pose = new Matrix4().compose(mount.center, mount.rot, mount.scale)
    board = await fixture(read(bp.modelUrl), pose, [...layout.hidden])
    boardReport = {
      id: bp.id,
      release: bp.modelUrl,
      bodies: board.length,
      frameContacts: scanMeshes(housing, board),
      trayClearances: trayReview(h, housing, board),
      envelopes: scanBoxes(board, boxes),
    }
  } else result.warnings.push('没有可落位的同版主板 GLB，尚未做板体相交检查')
  const loc = layout.plan.psu?.[0]
  if (loc && supply?.modelUrl) {
    const model = read(supply.modelUrl)
    const center = powerDatum(r.v.psu, assets.psu?.data, readHeader(Buffer.from(model)).desc)
    if (center) {
      psu = installedParts(await fixture(model), loc, center)
      psuReport = {
        id: supply.id,
        release: supply.modelUrl,
        bodies: psu.length,
        frameContacts: scanMeshes(housing, psu),
        boardContacts: board && scanMeshes(board, psu),
      }
    } else result.warnings.push('电源缺少本体定位基准，尚未做电源实体相交检查')
  }
  const card = layout.plan.gpu?.[0]
  if (
    graphics &&
    gp?.modelUrl &&
    r.v.gpu &&
    card?.datum &&
    card.center &&
    card.rot &&
    h.groups &&
    card.face === 'pegTip'
  ) {
    const datum = card.datum.toArray()
    const omitted = new Set(gpuHidden(r.v.gpu, fit, layout.swaps))
    const bodies = installedParts(graphics, card, datum, omitted)
    const other = { ...boxes }
    delete other.gpu
    gpuReport = {
      id: gp.id,
      release: gp.modelUrl,
      bracket: fit.gpuBracket,
      hidden: [...omitted],
      bodies: bodies.length,
      datum,
      at: card.center.toArray(),
      quaternion: card.rot.toArray(),
      panelWithin30mm: panelGap(housing, bodies, h.groups),
      frameContacts: scanMeshes(housing, bodies),
      boardContacts: board && scanMeshes(board, bodies),
      envelopes: scanBoxes(bodies, other),
      supply:
        psu && supply?.modelUrl
          ? {
              id: supply.id,
              release: supply.modelUrl,
              bodies: psu.length,
              contacts: scanMeshes(psu, bodies),
            }
          : undefined,
    }
  } else if (config.gpu) result.warnings.push('没有可落位的同版显卡 GLB，尚未做显卡实体相交检查')
  const tested = ['机箱', board && '主板', gpuReport && '显卡', psu && '电源'].filter(Boolean)
  const scope =
    tested.join('、') +
    '使用原始三角面，坐标为当前布局的装机基准（毫米）。' +
    (gpuReport ? '侧板按 30 mm 内的最近表面检查。' : '') +
    '其余为外廓测试。风扇位逐个测试，未选位不同时安装。接触及包络结果需区分装配接触、空腔和实际穿插。'
  return {
    ...result,
    ...(boardReport ? { board: boardReport } : {}),
    ...(psuReport ? { psu: psuReport } : {}),
    ...(gpuReport ? { gpu: gpuReport } : {}),
    scope,
  }
}
