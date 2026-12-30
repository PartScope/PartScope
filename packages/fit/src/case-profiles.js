import { hardwareTransform } from './mount-moves.js'

// The catalogue stores a complete, ordinary chassis at the root. Alternate
// layouts are independent specifications, never patches over the previous
// selection. Keep a reference to the original when switching a fitted copy.
// A symbol survives object spread, but cannot come from (or leak to) JSON.
const baseSpec = Symbol('chassis')
export const validProfileId = (id) =>
  typeof id === 'string' &&
  /^[a-zA-Z0-9_-]{1,36}$/.test(id) &&
  !['constructor', 'prototype', '__proto__'].includes(id)

export function caseProfiles(h) {
  const p = h?.profiles
  if (p?.version !== 1 || !Array.isArray(p.options) || !p.options.length || p.options.length > 16) return []
  const seen = new Set()
  for (const opt of p.options) {
    if (!validProfileId(opt?.id) || seen.has(opt.id)) return []
    if (opt.id !== p.default && (!opt.spec?.mounts || opt.spec.profiles)) return []
    seen.add(opt.id)
  }
  return seen.has(p.default) ? p.options : []
}

export function caseProfile(h, id) {
  const options = caseProfiles(h)
  if (!options.length) return h?.activeProfile
  return (
    options.find((p) => p.id === (id ?? h.activeProfile?.id)) ||
    options.find((p) => p.id === h.profiles.default)
  )
}

export function selectCaseProfile(h, id) {
  const base = h?.[baseSpec] || h
  const option = caseProfile(base, id ?? h?.activeProfile?.id)
  if (!option || !base?.profiles) return h
  const { spec, ...activeProfile } = option
  const source = option.id === base.profiles.default ? base : spec
  return { ...source, profiles: base.profiles, activeProfile, [baseSpec]: base }
}

export function profileHidden(h, id) {
  return new Set(caseProfile(h, id)?.hide || [])
}

// Models are authored in the physical shell's frame. An alternate owner pose
// is always relative to that original mesh, in millimetres (not scene units).
export function profileMatrices(h, id) {
  const matrices = new Map()
  for (const move of caseProfile(h, id)?.moves || []) {
    const matrix = hardwareTransform(move)
    for (const owner of move.ids) matrices.set(owner, matrix.clone())
  }
  return matrices
}

// Physical shell -> board-up fit coordinates, including for a cached fit.case
// which carries only activeProfile. The inverse is applied once for display.
export function profileBasis(h, id) {
  return hardwareTransform({ rotation: caseProfile(h, id)?.rotation, translation: [0, 0, 0] })
}

// Keep the internal fit in board coordinates. A case standing on another
// face changes both the physical view and the local direction of gravity.
export function fitToWorld(h, id) {
  const upright = hardwareTransform({ rotation: caseProfile(h, id)?.worldRotation, translation: [0, 0, 0] })
  return upright.multiply(profileBasis(h, id).invert())
}

// Only fittings tied to the old frame are reset. Preserve chosen components,
// fan assignments and drive locations so an unresolved seat is visible.
export function changeCaseProfile(config, h, id) {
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
  ])
    delete next[field]
  return next
}

// A measured point belongs to a particular pose of the tray, even when
// two options share a physical owner and the same pair of package versions.
export function profileCheckKey(h, key) {
  return h?.activeProfile ? h.activeProfile.id + '/' + key : key
}
