import type { Matrix4 } from 'three'
import type { BuildConfig, ChassisInfo, CaseProfile, Triple, CaseEdition } from './types.ts'
import { hardwareTransform } from './mount-moves.ts'
import { Vector3 } from 'three'

// The catalogue stores a complete, ordinary chassis at the root. Alternate
// layouts are independent specifications, never patches over the previous
// selection. Keep a reference to the original when switching a fitted copy.
// A symbol survives object spread, but cannot come from (or leak to) JSON.
const baseSpec = Symbol('chassis')
export const validProfileId = (id?: string) =>
  typeof id === 'string' &&
  /^[a-zA-Z0-9_-]{1,36}$/.test(id) &&
  !['constructor', 'prototype', '__proto__'].includes(id)

// The profile version is checked before accepting any catalogue options.
type ProfileSource = Pick<ChassisInfo, 'activeProfile' | 'revision' | 'rotation' | 'editions'> & {
  profiles?: Omit<NonNullable<ChassisInfo['profiles']>, 'version'> & { version: number }
}

export function caseProfiles(h: ProfileSource): CaseProfile[] {
  const p = h?.profiles
  // Single inverted shells need the same fit-to-world transform as a
  // multi-position design, even if there is no layout switch.
  if (!p && (h?.rotation || h?.editions))
    return [{ id: 'standard', label: h.revision ?? 'Standard', rotation: h.rotation ?? [0, 0, 0], hide: [] }]
  if (p?.version !== 1 || !Array.isArray(p.options) || !p.options.length || p.options.length > 24) return []
  const seen = new Set<string>()
  for (const opt of p.options) {
    if (!validProfileId(opt?.id) || seen.has(opt.id)) return []
    if (opt.id !== p.default && (!opt.spec?.mounts || ('profiles' in opt.spec && opt.spec.profiles)))
      return []
    seen.add(opt.id)
  }
  return seen.has(p.default) ? p.options : []
}

export function caseProfile(h: ProfileSource, id?: string): CaseProfile | undefined {
  const options = caseProfiles(h)
  if (!options.length) return h?.activeProfile
  return (
    options.find((p) => p.id === (id ?? h.activeProfile?.id)) ||
    options.find((p) => p.id === (h.profiles?.default ?? 'standard'))
  )
}

// A finish, its matching panels and the foot/handle hardware form one SKU.
// Never combine independent hide lists from two successive selections.
export function caseEditions(h: ChassisInfo) {
  const e = h?.editions
  if (e?.version !== 1 || !Array.isArray(e.options) || e.options.length < 2 || e.options.length > 48)
    return []
  const seen = new Set<string>()
  for (const o of e.options) {
    if (
      !validProfileId(o?.id) ||
      seen.has(o.id) ||
      !Array.isArray(o.hide) ||
      typeof o.label !== 'string' ||
      !validProfileId(o.finish) ||
      !Array.isArray(o.dimensions) ||
      o.dimensions.length !== 3 ||
      !o.dimensions.every((n) => Number.isFinite(n) && n > 0) ||
      (o.maxGpu != null && (!Number.isFinite(o.maxGpu) || o.maxGpu <= 0)) ||
      (o.disabledFans != null && !Array.isArray(o.disabledFans))
    )
      return []
    seen.add(o.id)
  }
  return seen.has(e.default) ? e.options : []
}

export function caseEdition(h: ChassisInfo, id?: string, finish?: string) {
  const options = caseEditions(h)
  return (
    options.find((o) => o.id === (id ?? h?.activeEdition?.id)) ||
    options.find((o) => o.finish === finish) ||
    options.find((o) => o.id === h?.editions?.default)
  )
}

export function changeCaseEdition(config: BuildConfig, h: ChassisInfo, id: string) {
  const option = caseEdition(h, id)
  if (!option || option.id !== id) return config
  if (config.caseEdition === id && config.finishes?.chassis === option.finish) return config
  return { ...config, caseEdition: id, finishes: { ...config.finishes, chassis: option.finish } }
}

// Edition-level leads can be anchored to physical front panels or to an
// independently moving rear switch. Apply the same owner pose as the mesh,
// then the profile basis. Legacy leads already use board-up fit coordinates.
function panelLeads(leads: NonNullable<CaseEdition['frontIO']>, h: ChassisInfo, id: string) {
  if (!leads.some((lead) => lead.owner)) return leads
  const basis = profileBasis(h, id)
  const poses = profileMatrices(h, id)
  return leads.map((lead) => {
    if (!lead.owner) return lead
    const pose = poses.get(lead.owner)
    const matrix = pose ? basis.clone().multiply(pose) : basis
    const position = (p: Triple) => new Vector3(...p).applyMatrix4(matrix).toArray()
    return {
      ...lead,
      at: position(lead.at),
      axis: new Vector3(...lead.axis).transformDirection(matrix).toArray(),
      ...(lead.fixed ? { fixed: lead.fixed.map(position) } : {}),
    }
  })
}

export function selectCaseProfile(h: ChassisInfo, id?: string, editionId?: string, finish?: string) {
  const base = (h as ChassisInfo & { [baseSpec]?: ChassisInfo })?.[baseSpec] || h
  const option = caseProfile(base, id ?? h?.activeProfile?.id)
  if (!option || (!base?.profiles && !base?.rotation && !base?.editions)) return h
  const { spec, ...activeProfile }: CaseProfile = option
  const source = !base.profiles || option.id === base.profiles.default ? base : (spec ?? base)
  // A layout can depend on one fascia (e.g. a perforated front fan mount).
  // Use its example when opening directly, preserving explicit panel choices.
  const preferred =
    editionId ??
    h?.activeEdition?.id ??
    (finish ? undefined : (option.example as BuildConfig | undefined)?.caseEdition)
  const edition = caseEdition(base, preferred, finish)
  const result: ChassisInfo & { [baseSpec]: ChassisInfo } = {
    ...source,
    profiles: base.profiles,
    activeProfile,
    [baseSpec]: base,
  }
  if (edition) {
    result.editions = base.editions
    result.activeEdition = edition
    if (edition.frontIO) result.frontIO = panelLeads(edition.frontIO, base, option.id)
    // A thicker fascia may shorten the bay but cannot extend this layout's rails.
    if (edition.maxGpu && Number.isFinite(source.maxGpu))
      result.maxGpu = Math.min(source.maxGpu, edition.maxGpu)
    activeProfile.hide = [...new Set([...(option.hide || []), ...edition.hide])]
    if (edition.disabledFans?.length && source.mounts?.fans)
      result.mounts = {
        ...source.mounts,
        fans: source.mounts.fans.filter((f) => !edition.disabledFans?.includes(f.id)),
      }
  }
  return result
}

export function profileHidden(h: ChassisInfo, id?: string) {
  return new Set([...(caseProfile(h, id)?.hide || []), ...(caseEdition(h)?.hide || [])])
}

// Models are authored in the physical shell's frame. An alternate owner pose
// is always relative to that original mesh, in millimetres (not scene units).
export function profileMatrices(h: ProfileSource, id?: string) {
  const matrices = new Map<string, Matrix4>()
  for (const move of caseProfile(h, id)?.moves || []) {
    const matrix = hardwareTransform(move)
    for (const owner of move.ids) matrices.set(owner, matrix.clone())
  }
  return matrices
}

// Physical shell -> board-up fit coordinates, including for a cached fit.case
// which carries only activeProfile. The inverse is applied once for display.
export function profileBasis(h: ProfileSource, id?: string) {
  return hardwareTransform({ rotation: caseProfile(h, id)?.rotation, translation: [0, 0, 0] })
}

// Keep the internal fit in board coordinates. A case standing on another
// face changes both the physical view and the local direction of gravity.
export function fitToWorld(h: Parameters<typeof profileBasis>[0], id?: string) {
  const upright = hardwareTransform({ rotation: caseProfile(h, id)?.worldRotation, translation: [0, 0, 0] })
  return upright.multiply(profileBasis(h, id).invert())
}

// Only fittings tied to the old frame are reset. Preserve chosen components,
// fan assignments and drive locations so an unresolved seat is visible.
export function changeCaseProfile(config: BuildConfig, h: ChassisInfo, id: string) {
  const option = caseProfile(h, id)
  if (!option || option.id !== id || config.caseProfile === id) return config
  const next = { ...config, caseProfile: id }
  for (const field of [
    'psuMount',
    'rearMount',
    'riserMount',
    'removedTrays',
    'removedFans',
    'routing',
    'sideTest',
    'hubOffset',
    'slideOffsets',
    'rail',
    'railOffset',
    'flipRail',
    'gpuRail',
    'gpuRailOffset',
    'flipGpuRail',
  ] as const)
    delete next[field]
  return next
}

// A measured point belongs to a particular pose of the tray, even when
// two options share a physical owner and the same pair of package versions.
export function profileCheckKey(h: ChassisInfo, key: string) {
  return h?.activeProfile ? h.activeProfile.id + '/' + key : key
}
