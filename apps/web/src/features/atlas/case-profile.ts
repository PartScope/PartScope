import type { ModelInsert, ProductDetail, IndexedProduct } from '../../platform/products.ts'
import type { ChassisInfo, CaseProfile } from '@partscope/fit/types'
import {
  caseEditions,
  caseProfile,
  caseProfiles,
  selectCaseProfile,
  validProfileId,
} from '@partscope/fit/case-profiles'
import { emptyCaseHidden } from '@partscope/fit/case-fit'
import { moduleOptions } from '@partscope/fit/cooling'

// Loose conversion rails are parked by the fit solver until a mount claims
// them. They cannot be profile-hidden because that also hides a fitted rail.
function replacesSeat(spec: ChassisInfo, stock: string[], ids: string[]) {
  if (!ids.every((key) => spec.groups?.accessories?.includes(key))) return false
  const seats = [...(spec.mounts?.fans || []), ...(spec.mounts?.radiators || [])]
  return seats.some(
    (seat) => ids.every((k) => seat.retain?.includes(k)) && stock.every((k) => seat.hide?.includes(k)),
  )
}

// A module must occupy the same seat in every mechanical layout.
// Only a complete, disjoint set of real owners may override profile hiding.
function sharedInserts(
  modules: ModelInsert | undefined,
  chassis: ChassisInfo,
  profiles: CaseProfile[],
  areas: ProductDetail[],
) {
  if (!modules) return
  const choices = moduleOptions(modules)
  if (choices.length < 2 || new Set(choices.map((o) => o.id)).size !== choices.length) return
  const available = new Set(areas.map((a) => a.part ?? a.id))
  const stock = choices.find((o) => o.id === modules.default)?.ids
  if (!stock) return
  for (const choice of choices) {
    const ids = choice.ids
    if (!ids.every((key) => available.delete(key))) return
    const hidden = (o: CaseProfile) => ids.some((key) => o.hide?.includes(key))
    if (choice.id === modules.default) {
      if (
        profiles.some(
          (o) => hidden(o) || ids.some((k) => (o.spec || chassis).groups?.accessories?.includes(k)),
        )
      )
        return
    } else if (!profiles.every((o) => ids.every((key) => o.hide?.includes(key)))) {
      if (profiles.some((o) => hidden(o) || !replacesSeat(o.spec || chassis, stock, ids))) return
    }
  }
  return modules
}

// Keep the package's stable part numbers. Reindexing the filtered list would
// change deep links, mesh hits and the targets of the per-part camera shots.
export function atlasProfile(
  p: Pick<IndexedProduct, 'chassis' | 'parts' | 'detail' | 'data' | 'assembly'>,
  id?: string,
  editionId?: string,
  finish?: string,
) {
  const h = p?.chassis
  if (!h) return null
  const options = caseProfiles(h)
  if (!options.length) return null
  const active = caseProfile(h, id)
  if (!active) return null
  const spec = selectCaseProfile(h, active.id, editionId, finish)
  const edition = spec.activeEdition
  const hidden = emptyCaseHidden(spec)
  const areas = p.detail || p.assembly?.areas || []
  const inserts = sharedInserts(p.data?.inserts ?? p.assembly?.inserts, h, options, areas)
  // An internal bracket is easiest to inspect with the panel off. Keep the
  // switch available there only if the seat itself remains in the open view.
  const stock = inserts?.options.find((o) => o.id === inserts.default)?.ids
  const openSeat =
    !!stock &&
    !!inserts &&
    stock.every((k) => !spec.groups?.open?.includes(k)) &&
    inserts.options.some((o) => o.id !== inserts.default && replacesSeat(spec, stock, o.ids))
  for (const option of inserts?.options || []) for (const owner of option.ids) hidden.delete(owner)
  const blocked = (i: number) => hidden.has(areas[i]?.part ?? areas[i]?.id ?? '')
  const count = p.parts.reduce((total, _, i) => total + Number(!blocked(i)), 0)
  return {
    active,
    options,
    hidden,
    inserts,
    openSeat,
    spec,
    edition,
    editions: caseEditions(h),
    suffix:
      (active.id === (h.profiles?.default ?? 'standard') ? '' : '/profile/' + active.id) +
      (edition ? '/edition/' + edition.id : ''),
    blocked,
    count,
    step(index: number, delta: number) {
      const n = p.parts.length
      for (let d = 1; d <= n; d++) {
        const next = (index + n + d * delta) % n
        if (!blocked(next)) return next
      }
      return -1
    },
  }
}

export function catalogProfileId(hash: string) {
  const id = hash.match(
    /\/profile\/([^/]+)(?:\/edition\/[a-zA-Z0-9_-]+)?(?:\/finish\/[a-z][a-z0-9_-]*)?$/,
  )?.[1]
  return validProfileId(id) ? id : undefined
}

export function catalogEditionId(hash: string) {
  const id = hash.match(/\/edition\/([^/]+)(?:\/finish\/[a-z][a-z0-9_-]*)?$/)?.[1]
  return validProfileId(id) ? id : undefined
}

export function catalogShellOff(hash: string) {
  return /\/shell\/off(?:\/finish\/[a-z][a-z0-9_-]*)?$/.test(hash)
}

// Keep the finish field in its original position on shared build links.
export function buildPath(
  action: string,
  id: string,
  finish?: string,
  profile?: { active: { id: string }; edition?: { id: string } | null } | null,
  bare = false,
) {
  const base = '#build/' + action + '/' + id
  if (bare && action === 'add') return base + '/' + (finish || '') + '/shell/off'
  if (profile)
    return (
      base +
      '/' +
      (finish || '') +
      '/' +
      profile.active.id +
      (profile.edition ? '/' + profile.edition.id : '')
    )
  return base + (finish ? '/' + finish : '')
}

export type AtlasCase = NonNullable<ReturnType<typeof atlasProfile>>
export interface BuildRoute {
  area: 'build'
  id?: string
  tab?: string
  finish?: string
  bare?: boolean
  caseProfile?: string
  caseEdition?: string
}
export function buildRoute(
  id?: string,
  tab?: string,
  finish?: string,
  caseProfile?: string,
  modifier?: string,
) {
  const route: BuildRoute = { area: 'build', id, tab }
  if (id === 'case' || id === 'add') {
    if (finish) route.finish = finish
    if (id === 'add' && caseProfile === 'shell' && modifier === 'off') route.bare = true
    else if (validProfileId(caseProfile)) {
      route.caseProfile = caseProfile
      if (validProfileId(modifier)) route.caseEdition = modifier
    }
  }
  return route
}
