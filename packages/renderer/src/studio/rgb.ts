import type { LedPreset, LedProfile, LedGroup, LedSettings, LedPick } from './types.ts'
import { Color } from 'three'
import { cycles } from './rgb-preset.ts'
import { lightProfile } from './rgb-atlas.ts'
const palettes = [
  [
    '#ff4260',
    '#ff9018',
    '#ffe137',
    '#60fa52',
    '#14fccb',
    '#38d2ff',
    '#4655ff',
    '#af31ff',
    '#ff3fc8',
    '#ff4068',
  ],
  ['#ff3434', '#ff9511', '#ffdd30'],
  ['#00e8dd', '#207aff', '#a238ff'],
  ['#36ef7b', '#9af93b', '#17c6fd'],
  ['#fa3090', '#b349fc', '#39c6ff'],
]
const tau = Math.PI * 2
const wrap = (t: number) => t - Math.floor(t)
const band = (out: Color, a: Color, b: Color, c: number) => out.copy(a).lerp(b, Math.min(1, Math.max(0, c)))

// Per scene, not a global animation loop. The display clock advances only on
// viewer frames, never during a stationary accumulation or an inactive tab.
export function lightRig() {
  let preset: LedPreset | null | undefined,
    spec: LedProfile | null | undefined,
    main = '',
    phase = 0,
    last: undefined | number,
    serial = 0,
    identify = '',
    spot = -1
  const groups = new Map<
    string,
    LedSettings & {
      info: LedGroup
      a: Color
      b: Color
      paletteInks: Color[] | null
      inks: Color[]
      cells: Color[]
    }
  >()
  function update(s: LedPreset | null | undefined, time: number, pick?: LedPick | null, clock?: number) {
    let dirty = false
    if (preset !== s) {
      dirty = true
      if (s?.id !== preset?.id) {
        last = undefined
        phase = 0
      }
      preset = s
      spec = lightProfile(s?.id)
      main = spec?.groups[0]?.id ?? ''
      groups.clear()
      if (spec && s)
        for (const info of spec.groups) {
          const v = s.groups[info.id]
          if (!v) continue
          const cells: Color[] = []
          for (const [index, ink] of Object.entries(v.paint)) cells[Number(index)] = new Color(ink)
          groups.set(info.id, {
            ...v,
            info,
            a: new Color(v.from),
            b: new Color(v.to),
            paletteInks:
              v.palette != null ? (palettes[v.palette] || palettes[0]!).map((c) => new Color(c)) : null,
            inks: spec.inks.map((c) => new Color(c)),
            cells,
          })
        }
    }
    if (identify !== (pick?.group || '') || spot !== (pick?.index ?? -1)) {
      identify = pick?.group || ''
      spot = pick?.index ?? -1
      dirty = true
    }
    const playing = cycles(preset)
    // A linked assembly uses a single oscillator. Late assets join at the
    // current phase, including when the conductor is paused.
    if (clock != null && Number.isFinite(clock)) {
      dirty ||= phase !== clock
      phase = clock
    } else if (s && playing && last != null) {
      const delta = Math.min(90, Math.max(0, time - last))
      phase = wrap(phase + (s.reverse ? -1 : 1) * s.speed * 0.0000036 * delta)
      dirty = dirty || delta > 0
    }
    if (dirty) serial++
    last = time
    return playing
  }
  function sample(out: Color, key = main, u = 0.5, native?: Color | null, index = -1) {
    const g = groups.get(key) || groups.get(main)
    if (!g || !preset) return out.copy(native || out)
    if (!g.on || !preset.power) return out.setRGB(0, 0, 0)
    const { info, a, b, cells } = g
    const rel = Math.min(1, Math.max(0, u))
    const i = index >= 0 ? index : Math.round(rel * ((info.count || 1) - 1))
    const k = info.layout === 'ring' ? i / (info.count || 1) : rel
    const locked = cells[i]
    let energy = preset.brightness * 0.01
    if (locked) out.copy(locked)
    else
      switch (g.mode) {
        case 'solid':
          out.copy(a)
          break
        case 'gradient':
          band(out, a, b, rel)
          break
        case 'rainbow':
          out.setHSL(wrap(k * 0.96 - phase), 0.97, 0.55, 'srgb')
          break
        case 'comet': {
          const d = wrap(phase - k * 0.89)
          const tail = Math.exp(-8 * d)
          band(out, b, a, tail)
          energy *= 0.025 + tail * (0.83 + 0.17 * Math.cos(tau * phase * 3))
          break
        }
        case 'morph':
        case 'meteor':
        case 'blocks':
        case 'elastic':
        case 'aurora': {
          // Approximate the motion of the named controller effects. Both runs
          // sample the same phase and palette irrespective of their LED count.
          let x = k - phase
          if (g.mode === 'meteor') {
            const tail = wrap(phase * 3 - k * 2.7)
            energy *= 0.045 + 0.955 * Math.exp(-5 * tail)
            x = wrap(k - tail * 0.22 + phase)
          } else if (g.mode === 'blocks') {
            const q = wrap(phase * 6)
            const slot = Math.floor(phase * 6) % 6
            const bin = Math.min(5, Math.floor(k * 6))
            energy *= bin < slot || bin === 5 - Math.floor(q * (6 - slot)) ? 1 : 0.04
            x = bin / 6
          } else if (g.mode === 'elastic') {
            const span = 0.22 + 0.78 * (0.5 - 0.5 * Math.cos(tau * phase))
            x = (k - 0.5) / span + 0.5
            if (x < 0 || x > 1) energy *= 0.035
          } else if (g.mode === 'aurora') {
            x = 0.28 * k + 0.24 * Math.sin(tau * (k * 0.71 + phase)) - phase
            energy *= 0.66 + 0.34 * Math.sin(tau * (phase * 2 - k))
          }
          const colors = g.paletteInks || g.inks
          const pos = wrap(x) * colors.length,
            j = Math.floor(pos)
          band(out, colors[j]!, colors[(j + 1) % colors.length]!, pos - j)
          break
        }
        case 'spectrum':
          out.setHSL(wrap(k * 0.84 - phase), 0.963, 0.59, 'srgb')
          break
        case 'breath':
          out.copy(a)
          energy *= 0.08 + 0.92 * (0.5 - 0.5 * Math.cos(tau * phase)) ** 1.55
          break
        case 'flow':
          band(out, a, b, 0.5 - 0.5 * Math.cos(tau * (k * 0.92 - phase)))
          break
        case 'chase': {
          const d = wrap(k * 0.91 - phase + 0.5) - 0.5
          const v = Math.exp(-38 * d * d)
          band(out, b, a, v)
          energy *= 0.095 + 0.905 * v
          break
        }
        default:
          if (native) out.copy(native)
          else {
            const n = g.inks.length - 1
            const offset = Math.min(rel * n, Math.max(0, n - 0.00001)),
              j = Math.floor(offset)
            band(out, g.inks[j]!, g.inks[Math.min(j + 1, n)]!, offset - j)
          }
      }
    if (identify) energy *= identify === key && (spot < 0 || spot === i) ? 1 : 0.055
    return out.multiplyScalar(energy)
  }
  const active = (key: string) => {
    const g = groups.get(key || main)
    return (
      !!g &&
      !!preset &&
      (g.mode !== 'native' || g.cells.length > 0 || !g.on || preset.brightness !== 100 || !!identify)
    )
  }
  return {
    update,
    sample,
    active,
    get serial() {
      return serial
    },
    get on() {
      return !preset || !!(preset.power && preset.brightness)
    },
    get spec() {
      return spec
    },
  }
}

// Stable first-frame swatches. Mirrored runs start at the same phase; their
// individual overrides still use consecutive device-wide indices.
export function stripPreview(value: LedPreset, lengths?: number[]) {
  if (!lengths) return
  const rig = lightRig(),
    color = new Color(),
    colors: string[] = []
  rig.update({ ...value, brightness: 100, power: true }, 0)
  for (const n of lengths)
    for (let i = 0; i < n; i++) {
      rig.sample(color, 'device', i / (n - 1), undefined, colors.length)
      colors.push('#' + color.getHexString())
    }
  return colors
}
