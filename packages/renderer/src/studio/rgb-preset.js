import { lightProfile } from './rgb-atlas.js'

export const effects = {
  native: '原色',
  solid: '常亮',
  gradient: '渐变',
  breath: '呼吸',
  flow: '流动',
  spectrum: '光谱',
  chase: '追光',
}
const stripEffects = {
  morph: '十色渐变彩虹',
  meteor: '流星雨',
  blocks: '俄罗斯方块',
  elastic: '橡皮筋',
  aurora: '极光',
  rainbow: '彩虹流动',
  comet: '彗星',
}
export function controllerModes(spec) {
  const list = spec?.controller?.modes
  return Array.isArray(list)
    ? Object.fromEntries(
        list
          .filter((m) => typeof m === 'string' && Object.hasOwn(stripEffects, m))
          .map((m) => [m, stripEffects[m]]),
      )
    : {}
}
export const paletteMode = (m) => ['morph', 'meteor', 'blocks', 'elastic', 'aurora'].includes(m)
export const motion = (mode) =>
  Object.hasOwn(stripEffects, mode) || ['breath', 'flow', 'spectrum', 'chase'].includes(mode)

export const level = (v, a = 0, b = 100, f = 100) => (Number.isFinite(v) ? Math.max(a, Math.min(v, b)) : f)
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : d)
export function preset(id, source) {
  const spec = lightProfile(id)
  if (!spec) return null
  const { groups, inks } = spec
  const extra = controllerModes(spec),
    first = Object.keys(extra)[0]
  const out = {
    id,
    power: source?.power !== false,
    brightness: level(source?.brightness),
    bloom: level(source?.bloom, 0, 150),
    speed: level(source?.speed, 10, 200, 75),
    reverse: source?.reverse === true,
    paused: source?.paused === true,
    groups: {},
  }
  for (const g of groups) {
    const r = source?.groups?.[g.id]
    const paint = {}
    for (let i = 0; i < (g.count || 0); i++) {
      const c = hex(r?.paint?.[i], null)
      if (c) paint[i] = c
    }
    out.groups[g.id] = {
      mode:
        Object.hasOwn(extra, r?.mode) || (Object.hasOwn(effects, r?.mode) && r.mode !== 'native')
          ? r.mode
          : first || 'native',
      ...(first ? { palette: Math.trunc(level(r?.palette, 0, 4, 0)) } : {}),
      from: hex(r?.from, inks[0]),
      to: hex(r?.to, inks.at(-1)),
      paint,
      on: r?.on !== false,
    }
  }
  return out
}
export const cycles = (s) =>
  !!(s?.power && s.brightness && !s.paused && Object.values(s.groups).some((g) => g.on && motion(g.mode)))
const slot = (id) => 'partscope.light.v2.' + id
export function readPreference(id) {
  try {
    return JSON.parse(localStorage.getItem(slot(id)))
  } catch {
    return null
  }
}
export function recall(id) {
  return preset(id, readPreference(id))
}
export function remember(value) {
  try {
    localStorage.setItem(slot(value.id), JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
// Edits only affect the selected group. Painting one cell pins it during
// playback. A new effect explicitly resets these pins for that group.
export function changeGroups(source, selected, patch) {
  const next = { ...source, groups: { ...source.groups } }
  for (const [key, sourceGroup] of Object.entries(source.groups)) {
    if (selected && selected !== key) continue
    next.groups[key] = { ...sourceGroup, ...(typeof patch === 'function' ? patch(sourceGroup) : patch) }
  }
  return next
}
