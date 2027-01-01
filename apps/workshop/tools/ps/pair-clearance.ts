import type { ChassisInfo, HardwareProduct, CaseFit } from '@partscope/fit/types'
// Optional release enrichment. Compare a fresh housing with the actual
// current native-size boards. Results expire with either model revision.
import { ModelStore, readInstalled } from '@partscope/store'
import { indexable } from '../../../web/src/platform/products.ts'
import { boardInfo, inspectionViewer, type InspectionPart } from './inspection-input.ts'
import { boardFit } from '../../engine/stock/board-fit.ts'
import { boardOrigin } from '@partscope/fit/case-fit'
import { boardFrame } from '@partscope/fit/placement'
import { Quaternion, Vector3 } from 'three'
import {
  caseProfiles,
  selectCaseProfile,
  profileMatrices,
  profileBasis,
  profileHidden,
  profileCheckKey,
} from '@partscope/fit/case-profiles'
import { installedFrame, installedParts } from './cooler-survey.ts'
import { registeredCase } from '@partscope/fit/riser'
import { fixture, trayReview, scanBoxes, contactRegion, type FixturePart } from './fixture.ts'
import { sideStack, sideSamples } from '@partscope/fit/side-stack'

// The mesh is checked against the fin pack AND the end tanks at each
// supported frame depth. A witness region is the overlapping part bounds,
// not a claim that the whole marked region is solid.
function layouts(base: ChassisInfo) {
  const modes = caseProfiles(base)
  return modes.length ? modes.map((m) => selectCaseProfile(base, m.id)) : [base]
}

// Cache the original fixture (and its BVHs), never the transformed results.
// Mount declarations are already in the solver frame; the raw shell is not.
function pose(h: ChassisInfo, raw: FixturePart[]) {
  if (!h.activeProfile) return raw
  return installedParts(
    installedFrame(raw, null, profileMatrices(h)),
    { center: new Vector3(), rot: new Quaternion().setFromRotationMatrix(profileBasis(h)) },
    null,
    profileHidden(h),
  )
}

export async function surveySide(base: ChassisInfo, bytes: Uint8Array, components: InspectionPart[]) {
  const out: NonNullable<HardwareProduct['sideChecks']> = {},
    labels = new Map(components.map((c) => [c.id, c.label || c.name || c.id]))
  let original: FixturePart[] | undefined
  for (const h of layouts(base)) {
    const samples = sideSamples.flatMap((item) =>
      [25, 27, 30].map((t) => sideStack(h, item, t)).filter((sample) => sample !== undefined),
    )
    if (!samples.length) continue
    original ??= await fixture(bytes)
    const parts = pose(h, original)
    for (const { key, box, bank } of samples) {
      const hits: NonNullable<CaseFit['stack']>['hits'] = []
      out[profileCheckKey(h, key)] = hits
      for (const { name, hits: ids } of scanBoxes(parts, { radiator: box, fan: bank })) {
        for (const id of ids) {
          if (hits.some((x) => x.id === id)) continue
          const part = parts.find((p) => p.id === id)
          const clip = contactRegion(part, name === 'radiator' ? box : bank)
          const flexible = components.find((q) => q.id === id)?.kind === 'cable'
          hits.push({ id, name: labels.get(id) || id, clip, flexible })
        }
      }
    }
  }
  return out
}
export async function pairClearance(
  h: ChassisInfo,
  bytes: Uint8Array,
  { store }: { store?: ModelStore } = {},
  warnings: string[] = [],
) {
  const own = !store
  store ??= new ModelStore()
  try {
    return await assess(h, bytes, store, warnings)
  } finally {
    if (own) store.close()
  }
}
async function assess(base: ChassisInfo, bytes: Uint8Array, store: ModelStore, warnings: string[]) {
  const results: NonNullable<HardwareProduct['trayChecks']> = {}
  const options = layouts(base).filter((h) => registeredCase(h) && h.mounts?.board.owner)
  if (!options.length) return results
  const items = indexable(store.catalog().products)
  let original: FixturePart[] | undefined
  const trays = new Map<ChassisInfo, FixturePart[]>()
  for (const p of items) {
    const info = p.rig?.info
    if (p.type !== 0 || !boardInfo(info) || !info.shape || (!p.viewerUrl && !p.data) || !p.modelUrl) continue
    const matches = options.filter(
      (h) =>
        h.formats.includes(info.shape ?? '') &&
        (h.layout === 'bkb') === (info.pegMount?.kind === 'rear-direct'),
    )
    if (!matches.length) continue
    try {
      const view = p.viewerUrl ? inspectionViewer(readInstalled(p.viewerUrl, store.root)) : p
      if (!view.data) continue
      const board = info.mount || boardFit(view.data, view.profile, info)
      if (!board) continue
      const frame = boardFrame(view, info)
      if (!frame.valid) continue
      const parts = await fixture(readInstalled(p.modelUrl, store.root))
      for (const h of matches) {
        const center = new Vector3(...boardOrigin(h, { ...info, mount: board }))
          .add(new Vector3(frame.w / 2, -frame.h / 2, 0))
          .add(frame.origin)
        if (![...center, ...frame.q, ...frame.s].every(Number.isFinite)) continue
        let tray = trays.get(h)
        if (!tray) {
          original ??= await fixture(bytes)
          const owner = original.filter((o) => o.id === h.mounts?.board.owner)
          tray = pose(h, owner)
          trays.set(h, tray)
        }
        const bodies = installedParts(parts, { center, rot: frame.q, scale: frame.s })
        const near = trayReview(h, tray, bodies)
        if (near.length)
          results[profileCheckKey(h, p.id)] = { source: 'partscope:' + p.id + '@' + p._bundle.version, near }
      }
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      warnings.push('未能检查托盘与 ' + p.name + ' 的局部间隙。' + e.message)
    }
  }
  return results
}
