import { lightRig } from '../studio/rgb.js'
import { lightProfile } from '../studio/rgb-atlas.js'
import { changeGroups, effects, level, motion, preset, recall } from '../studio/rgb-preset.js'

// Standalone presets belong to the catalog. The assembly has its own master
// settings and joins devices by product identity, even for shared drivers.
const key = 'partscope.rig.studio.v1'
const color = (s, fallback) =>
  typeof s === 'string' && /^#[a-f0-9]{6}$/i.test(s) ? s.toLowerCase() : fallback
export function studioPreset(s) {
  return {
    quality: s?.quality === 'compact' ? 'compact' : 'studio',
    ev: level(s?.ev, -1.5, 1.5, 0),
    yaw: level(s?.yaw, -180, 180, 0),
    power: s?.power !== false,
    sync: s?.sync !== false,
    mode: Object.hasOwn(effects, s?.mode) ? s.mode : 'gradient',
    from: color(s?.from, '#44ffe2'),
    to: color(s?.to, '#8882ff'),
    brightness: level(s?.brightness, 0, 100, 85),
    bloom: level(s?.bloom, 0, 150, 76),
    speed: level(s?.speed, 10, 200, 72),
    reverse: s?.reverse === true,
    paused: s?.paused === true,
    devices: Object.fromEntries(
      Object.entries(s?.devices || {})
        .filter(
          ([id, value]) => /^[a-z0-9][a-z0-9_.-]{0,119}$/i.test(id) && (value === 'off' || value === 'local'),
        )
        .slice(-128),
    ),
  }
}
export function restoreStudio() {
  try {
    return studioPreset(JSON.parse(localStorage.getItem(key)))
  } catch {
    return studioPreset()
  }
}
export function saveStudio(state) {
  try {
    localStorage.setItem(key, JSON.stringify(studioPreset(state)))
    return true
  } catch {
    return false
  }
}
export function connection(state, id) {
  if (state.devices[id] === 'off') return 'off'
  return state.sync && state.devices[id] !== 'local' ? 'sync' : 'local'
}
export function driverPreset(state, id, profile, individual = recall(profile)) {
  if (!lightProfile(profile)) return
  const route = connection(state, id)
  if (route !== 'sync') {
    return preset(profile, {
      ...individual,
      power: route === 'local' && state.power && individual.power,
      brightness: (individual.brightness * state.brightness) / 100,
      paused: state.paused || individual.paused,
    })
  }
  // Submitting a shared effect never erases any independently painted cells.
  const { mode, from, to } = state
  if (mode === 'native') return preset(profile, state)
  return changeGroups(preset(profile, state), null, { mode, from, to })
}

export function lightDevice(id, profile, write, storage) {
  const spec = lightProfile(profile)
  if (!spec || !write) return
  const rig = lightRig()
  const saved = storage ? preset(profile, storage[profile]) : recall(profile)
  let last,
    palette,
    linked,
    revision = -1
  return {
    id,
    profile,
    summary: spec.summary || spec.groups.map((g) => g.name).join(' · '),
    groups: spec.groups.map((g) => ({ id: g.id, name: g.name, count: g.count })),
    basis: spec.basis,
    notes: spec.notes,
    step(state, time, phase) {
      if (last !== state) {
        linked = connection(state, id) === 'sync'
        palette = driverPreset(state, id, profile, saved)
        last = state
      }
      const play = rig.update(palette, time, null, linked ? phase : undefined)
      if (rig.serial !== revision) {
        write(rig.on, rig)
        revision = rig.serial
      }
      return { play, on: rig.on && Object.values(palette.groups).some((g) => g.on) }
    },
  }
}

export function conductor(initial) {
  let state = initial,
    phase = 0,
    last,
    devices = []
  return {
    install(list) {
      devices = [...new Set(list.filter(Boolean))]
    },
    configure(next) {
      state = next
    },
    suspend() {
      last = undefined
    },
    frame(time) {
      if (
        last != null &&
        state.power &&
        state.sync &&
        (motion(state.mode) || state.mode === 'native') &&
        !state.paused
      ) {
        const dt = Math.max(0, time - last)
        const delta = (state.reverse ? -1 : 1) * state.speed * 0.0000036 * dt
        phase += delta
        phase -= Math.floor(phase)
      }
      last = time
      let play = false,
        on = false
      for (const device of devices) {
        const frame = device.step(state, time, phase)
        play ||= frame.play
        on ||= frame.on
      }
      if (!play) last = undefined
      return { play, on }
    },
  }
}
