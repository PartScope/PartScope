import {
  caseProfile,
  caseProfiles,
  profileHidden,
  selectCaseProfile,
  validProfileId,
} from '@partscope/fit/case-profiles'
import { moduleOptions } from '@partscope/fit/cooling'

// A cosmetic insert must occupy the same seat in every mechanical layout.
// Only a complete, disjoint set of real owners may override profile hiding.
function sharedInserts(modules, profiles, areas) {
  const choices = moduleOptions(modules)
  if (choices.length < 2 || new Set(choices.map((o) => o.id)).size !== choices.length) return
  const available = new Set(areas.map((a) => a.part ?? a.id))
  for (const choice of choices) {
    const alternate = choice.id !== modules.default
    for (const owner of choice.ids) {
      if (!available.delete(owner) || profiles.some((o) => !!o.hide?.includes(owner) !== alternate)) return
    }
  }
  return modules
}

// Keep the package's stable part numbers. Reindexing the filtered list would
// change deep links, mesh hits and the targets of the per-part camera shots.
export function atlasProfile(p, id) {
  const h = p?.chassis
  const options = caseProfiles(h)
  if (!options.length) return null
  const active = caseProfile(h, id)
  const hidden = profileHidden(h, active.id)
  const areas = p.detail || p.assembly?.areas || []
  const inserts = sharedInserts(p.data?.inserts ?? p.assembly?.inserts, options, areas)
  for (const option of inserts?.options || []) for (const owner of option.ids) hidden.delete(owner)
  const blocked = (i) => hidden.has(areas[i]?.part ?? areas[i]?.id)
  const count = p.parts.reduce((total, _, i) => total + Number(!blocked(i)), 0)
  return {
    active,
    options,
    hidden,
    inserts,
    spec: selectCaseProfile(h, active.id),
    suffix: active.id === h.profiles.default ? '' : '/profile/' + active.id,
    blocked,
    count,
    step(index, delta) {
      const n = p.parts.length
      for (let d = 1; d <= n; d++) {
        const next = (index + n + d * delta) % n
        if (!blocked(next)) return next
      }
      return -1
    },
  }
}

export function catalogProfileId(hash) {
  const id = hash.match(/\/profile\/([^/]+)(?:\/finish\/[a-z][a-z0-9_-]*)?$/)?.[1]
  return validProfileId(id) ? id : undefined
}

export function catalogShellOff(hash) {
  return /\/shell\/off(?:\/finish\/[a-z][a-z0-9_-]*)?$/.test(hash)
}

// Keep the finish field in its original position on shared build links.
export function buildPath(action, id, finish, profile, bare = false) {
  const base = '#build/' + action + '/' + id
  if (bare && action === 'add') return base + '/' + (finish || '') + '/shell/off'
  if (profile) return base + '/' + (finish || '') + '/' + profile.active.id
  return base + (finish ? '/' + finish : '')
}

export function buildRoute(id, tab, finish, caseProfile, modifier) {
  const route = { area: 'build', id, tab }
  if (id === 'case' || id === 'add') {
    if (finish) route.finish = finish
    if (id === 'add' && caseProfile === 'shell' && modifier === 'off') route.bare = true
    else if (validProfileId(caseProfile)) route.caseProfile = caseProfile
  }
  return route
}
