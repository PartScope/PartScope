// SPDX-License-Identifier: AGPL-3.0-only
import { formatMessage, msgText } from '@partscope/i18n'
import { modelText } from './translation.ts'
import type { Plug } from '@partscope/fit/types'
import type {
  LabWire,
  FanWire,
  LabScene,
  Bank,
  Preferences,
  Socket,
  Connection,
  Header,
  HubPort,
  Seated,
} from './types.ts'
// Logical fan graph is independent of wire routing. Occupied outputs are exclusive,
// including a powered hub's signal cable. A Y returns only its primary fan's RPM.
import { add } from './types.ts'
const sum = (q: LabWire[]) => q.reduce((v, s) => v + (s.line.amps || 0), 0)
export const inputName = (s: LabWire) => s.line.slot
export const onHub = (s: LabWire): s is FanWire =>
  s.line.family === 'pwm' && s.line.usage === 'chassis' && !!s.line.slot && !s.line.control && !s.line.adapter
export const cpuFan = (s: LabWire) => s.line.family === 'pwm' && s.line.usage === 'cpu' && !s.line.adapter
export const keyOf = (s: LabWire) => s.line.adapter || (s.line.control && 'hub') || s.line.slot || s.line.id
export const config = (): Preferences => ({ targets: {}, headers: {}, windows: {}, rpm: {} })
export const connection = (p: Preferences, k: string) => p.targets?.[k] || 'hub'
// These labels are embedded in saved wire and socket IDs. Keep their original spelling in both locales.
export const groupName = (id: string) =>
  id === 'hub'
    ? formatMessage('zh-CN', 'cable.caseHub')
    : id === 'A' || id === 'B' || id === 'C'
      ? formatMessage('zh-CN', 'cable.splitter', id)
      : id
export const shortSlot = (k: string) => {
  const m = /^([a-z]+)-(\d+)-(\d+)/.exec(k)
  const regions: Record<string, string> = {
    front: msgText('cable.frontPosition'),
    shroud: msgText('cable.psuShroud'),
    rear: msgText('cable.rear'),
    top: msgText('cable.top'),
    bottom: msgText('cable.bottom'),
  }
  return m?.[1] ? (regions[m[1]] || m[1]) + ' ' + m[2] + ' · ' + m[3] : k
}
export function tap(p: Socket) {
  const plug: Plug = {
    at: add(p.at, p.up, -0.36),
    axis: p.axis,
    up: p.up,
    depth: 12.7,
    size: [10.8, 5.822],
  }
  return { to: add(plug.at, plug.axis, plug.depth), toAxis: plug.axis, plugs: [plug] }
}
export function topology(d: LabScene, bank: Bank, preferences: Preferences = config()) {
  const { ports, hub } = bank
  const errors: string[] = [],
    alerts: string[] = [],
    list = d.sol.filter(onHub)
  const available = ports.filter((p) => p.pins === 4 && (p.usage === 'chassis' || p.usage === 'full-speed'))
  const assigned = new Map<string, Connection>()
  const groups: Connection[] = []
  const defaults = d.sol.find((s) => s.line.control)?.line.header
  const sys = available.filter((p) => p.usage === 'chassis')
  const autoHub = sys.find((s) => s.id === defaults) || sys[0] || available[0]
  const keyset = new Set(list.map((s) => s.line.slot))
  for (const k of Object.keys(preferences.targets || {}))
    if (!keyset.has(k)) errors.push(msgText('cable.missingFan', k))
  const hubFans = list.filter((s) => connection(preferences, s.line.slot) === 'hub')
  if (hubFans[0]) {
    const h: Connection & { ports: Record<string, HubPort> } = {
      id: 'hub',
      label: groupName('hub'),
      members: hubFans,
      tach: hubFans[0].line.slot,
      amps: sum(hubFans),
      controlOnly: true,
      capacity: hub.ratedAmps,
      preferred: autoHub?.id,
      ports: {},
    }
    if (hubFans.length > hub.ports.length) errors.push(msgText('cable.hubFull'))
    if (h.capacity && h.amps > h.capacity + 1e-8) errors.push(msgText('cable.hubLimit', h.capacity))
    const native = (s: FanWire) => hub.ports.find((p) => p.slots.includes(s.line.slot))
    const primary =
      hubFans.find((s) => s.line.slot === preferences.rpm?.hub) ||
      hubFans.find((s) => native(s) === hub.ports[0]) ||
      hubFans.find((s) => native(s)?.axis[0] === hub.ports[0]?.axis[0]) ||
      hubFans[0]
    h.tach = primary.line.slot
    const reserved = new Set<HubPort>()
    const bind = (s: FanWire, port: HubPort | undefined) => {
      if (!port) return
      h.ports[s.line.slot] = port
      reserved.add(port)
      if (port.amps && (s.line.amps ?? 0) > port.amps)
        errors.push(msgText('cable.portLimit', shortSlot(s.line.slot)))
    }
    bind(primary, hub.ports[0])
    for (const s of hubFans) {
      const port = native(s)
      if (primary !== s && port && !reserved.has(port)) bind(s, port)
    }
    for (const s of hubFans)
      if (!h.ports[s.line.slot])
        bind(
          s,
          hub.ports.find((p) => !reserved.has(p)),
        )
    groups.push(h)
  }
  for (const id of ['A', 'B', 'C']) {
    const members = list.filter((s) => connection(preferences, s.line.slot) === id)
    if (!members[0]) continue
    if (members.length > 2) errors.push(msgText('cable.splitterFull', id))
    if (members.length === 1) alerts.push(msgText('cable.unusedOutput', id))
    const pri = members.find((s) => s.line.slot === preferences.rpm?.[id]) || members[0]
    const sorted = [pri, ...members.filter((s) => s !== pri)]
    groups.push({
      id,
      label: groupName(id),
      tach: pri.line.slot,
      members: sorted,
      amps: sum(sorted),
      split: true,
    })
  }
  for (const s of list) {
    const id = s.line.slot,
      route = connection(preferences, id)
    if (route === 'direct')
      groups.push({ id, label: shortSlot(id), members: [s], tach: id, amps: sum([s]), direct: true })
    else if (!['hub', 'A', 'B', 'C'].includes(route)) errors.push(msgText('cable.unknownTarget', route))
  }
  const occupy = (g: Connection, p: Header | undefined) => {
    if (!p) {
      errors.push(msgText('cable.noHeader', modelText(g.label)))
      return
    }
    const previous = assigned.get(p.id)
    if (previous) {
      errors.push(msgText('cable.occupied', p.id, modelText(previous.label), modelText(g.label)))
      return
    }
    assigned.set(p.id, g)
    g.header = p.id
    g.seat = p
    if (!g.controlOnly) {
      g.capacity = p.amps
      if (g.amps > p.amps + 1e-8)
        errors.push(msgText('cable.overLimit', modelText(g.label), g.amps.toFixed(2), p.id, p.amps))
    }
    if (g.members.some((s) => s.line.amps == null) || !g.capacity)
      alerts.push(msgText('cable.currentData', modelText(g.label)))
    if (p.usage === 'full-speed') alerts.push(msgText('cable.speedWarning', p.id))
  }
  for (const g of groups) {
    const req = preferences.headers?.[g.id]
    if (req && req !== 'auto') {
      const p = available.find((p) => p.id === req)
      if (!p) errors.push(msgText('cable.notFanHeader', req))
      else occupy(g, p)
    }
  }
  for (const g of groups)
    if (!g.seat) {
      const candidates = available.filter((p) => !assigned.has(p.id))
      const score = (p: Header) => {
        const length =
          g.members.reduce((a, v) => a + Math.hypot(...add(p.to, v.line.from, -1)), 0) / g.members.length
        return (
          (g.preferred === p.id ? -2e3 : 0) +
          (p.usage === 'full-speed' ? 1000 : 0) +
          (g.controlOnly || g.amps <= p.amps ? 0 : 4000) +
          length
        )
      }
      occupy(g, candidates.sort((a, b) => score(a) - score(b))[0])
    }
  return {
    groups,
    alerts,
    errors,
    available,
    used: [...assigned.keys()],
    fans: list,
    hubFans: hubFans.length,
    needsPower: hubFans.length > 0,
    occupied: ports.filter((p) => !available.includes(p)),
  }
}
export function assign(s: LabWire, g: Seated, socket?: Socket) {
  const h = s.line
  const id = keyOf(s)
  const target = socket || g.seat
  const text = target.id
  const isHub = !!socket && g.controlOnly
  const update = {
    id: (h.location || h.id.split(' · ')[0]) + ' · ' + text,
    header: text,
    headerAmps: target.amps ?? g.seat.amps,
    headerSource: target.source || g.seat.source,
    sharedControl: g.header,
    feedback: g.tach === id,
    hub: isHub ? h.hub : undefined,
    hubPins: isHub ? 4 : undefined,
  }
  const pose = 'to' in target ? { to: target.to, toAxis: target.toAxis, plugs: target.plugs } : tap(target)
  const moved = ([0, 1, 2] as const).some(
    (k) => Math.abs(pose.to[k] - h.to[k]) > 0.001 || Math.abs(pose.toAxis[k] - h.toAxis[k]) > 0.001,
  )
  if (moved) {
    s.tracks = []
    s.report = { ok: false }
    delete s.seed
    delete h.joint
    delete h.split
  }
  delete h.note
  Object.assign(h, pose, update)
  return moved
}
