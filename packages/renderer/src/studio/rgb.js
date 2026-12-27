import { Color } from 'three'
import { cycles } from './rgb-preset.js'
import { lightProfile } from './rgb-atlas.js'
const tau = Math.PI * 2
const wrap = (t) => t - Math.floor(t)
const band = (out, a, b, c) => out.copy(a).lerp(b, Math.min(1, Math.max(0, c)))

// Per scene, not a global animation loop. The display clock advances only on
// viewer frames, never during a stationary accumulation or an inactive tab.
export function lightRig() {
  let preset,
    spec,
    main,
    phase = 0,
    last,
    serial = 0,
    identify = '',
    spot = -1
  const groups = new Map()
  function update(s, time, pick, clock) {
    let dirty = false
    if (preset !== s) {
      dirty = true
      if (s?.id !== preset?.id) {
        last = undefined
        phase = 0
      }
      preset = s
      spec = lightProfile(s?.id)
      main = spec?.groups[0].id
      groups.clear()
      if (spec)
        for (const info of spec.groups) {
          const v = s.groups[info.id]
          const cells = []
          for (const [index, ink] of Object.entries(v.paint)) cells[Number(index)] = new Color(ink)
          groups.set(info.id, {
            ...v,
            info,
            a: new Color(v.from),
            b: new Color(v.to),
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
    if (Number.isFinite(clock)) {
      dirty ||= phase !== clock
      phase = clock
    } else if (playing && last != null) {
      const delta = Math.min(90, Math.max(0, time - last))
      phase = wrap(phase + (s.reverse ? -1 : 1) * s.speed * 0.0000036 * delta)
      dirty = dirty || delta > 0
    }
    if (dirty) serial++
    last = time
    return playing
  }
  function sample(out, key = main, u = 0.5, native, index = -1) {
    const g = groups.get(key) || groups.get(main)
    if (!g) return out.copy(native || out)
    if (!g.on || !preset.power) return out.setRGB(0, 0, 0)
    const { info, a, b, cells } = g
    const rel = Math.min(1, Math.max(0, u))
    const i = index >= 0 ? index : Math.round(rel * ((info.count || 1) - 1))
    const k = info.layout === 'ring' ? i / info.count : rel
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
            band(out, g.inks[j], g.inks[Math.min(j + 1, n)], offset - j)
          }
      }
    if (identify) energy *= identify === key && (spot < 0 || spot === i) ? 1 : 0.055
    return out.multiplyScalar(energy)
  }
  const active = (key) => {
    const g = groups.get(key || main)
    return (
      !!g && (g.mode !== 'native' || g.cells.length > 0 || !g.on || preset.brightness !== 100 || !!identify)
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
