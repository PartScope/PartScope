// SPDX-License-Identifier: AGPL-3.0-only
// Logical fan graph is independent of wire routing. Occupied outputs are exclusive,
// including a powered hub's signal cable. A Y returns only its primary fan's RPM.
const sum = (q) => q.reduce((v, s) => v + (s.line.amps || 0), 0)
export const inputName = (s) => s.line.slot
export const onHub = (s) =>
  s.line.family === 'pwm' && s.line.usage === 'chassis' && !!s.line.slot && !s.line.control && !s.line.adapter
export const cpuFan = (s) => s.line.family === 'pwm' && s.line.usage === 'cpu' && !s.line.adapter
export const keyOf = (s) => s.line.adapter || (s.line.control && 'hub') || s.line.slot || s.line.id
export const config = () => ({ targets: {}, headers: {}, windows: {}, rpm: {} })
export const connection = (p, k) => p.targets?.[k] || 'hub'
export const groupName = (id) =>
  id === 'hub' ? '机箱 Hub' : id === 'A' || id === 'B' || id === 'C' ? '分线器 ' + id : id
export const shortSlot = (k) => {
  const m = /^([a-z]+)-(\d+)-(\d+)/.exec(k)
  return m
    ? ({ front: '前置', shroud: '电源仓上方', rear: '后置', top: '顶部', bottom: '底部' }[m[1]] || m[1]) +
        ' ' +
        m[2] +
        ' · ' +
        m[3]
    : k
}
const names = (p) => p.map((s) => shortSlot(keyOf(s))).join('、')
export function tap(p) {
  const plug = {
    at: p.at.map((v, k) => v - 0.36 * p.up[k]),
    axis: p.axis,
    up: p.up,
    depth: 12.7,
    size: [10.8, 5.822],
  }
  return { to: plug.at.map((x, k) => x + plug.axis[k] * plug.depth), toAxis: plug.axis, plugs: [plug] }
}
export function topology(d, bank, preferences = config()) {
  const { ports, hub } = bank
  const errors = [],
    alerts = [],
    list = d.sol.filter(onHub)
  const available = ports.filter((p) => p.pins === 4 && (p.usage === 'chassis' || p.usage === 'full-speed'))
  const assigned = new Map()
  const groups = []
  const defaults = d.sol.find((s) => s.line.control)?.line.header
  const sys = available.filter((p) => p.usage === 'chassis')
  const autoHub = sys.find((s) => s.id === defaults) || sys[0] || available[0]
  const keyset = new Set(list.map((s) => s.line.slot))
  for (const k of Object.keys(preferences.targets || {})) if (!keyset.has(k)) errors.push('此配置无风扇 ' + k)
  const hubFans = list.filter((s) => connection(preferences, s.line.slot) === 'hub')
  if (hubFans.length) {
    const h = {
      id: 'hub',
      label: groupName('hub'),
      members: hubFans,
      amps: sum(hubFans),
      controlOnly: true,
      capacity: hub.ratedAmps,
      preferred: autoHub?.id,
      ports: {},
    }
    if (hubFans.length > hub.ports.length) errors.push('Hub 没有足够的风扇口')
    if (h.capacity && h.amps > h.capacity + 1e-8) errors.push('Hub 合计电流超过 ' + h.capacity + ' A')
    const native = (s) => hub.ports.find((p) => p.slots.includes(s.line.slot))
    const primary =
      hubFans.find((s) => s.line.slot === preferences.rpm?.hub) ||
      hubFans.find((s) => native(s) === hub.ports[0]) ||
      hubFans.find((s) => native(s)?.axis[0] === hub.ports[0]?.axis[0]) ||
      hubFans[0]
    h.tach = primary.line.slot
    const reserved = new Set()
    const bind = (s, port) => {
      if (!port) return
      h.ports[s.line.slot] = port
      reserved.add(port)
      if (port.amps && s.line.amps > port.amps) errors.push(shortSlot(s.line.slot) + ' 超出 Hub 单口电流')
    }
    bind(primary, hub.ports[0])
    for (const s of hubFans) if (primary !== s && native(s) && !reserved.has(native(s))) bind(s, native(s))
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
    if (!members.length) continue
    if (members.length > 2) errors.push('分线器 ' + id + ' 只有两个输出端，请更换其中一把风扇的接法')
    if (members.length === 1) alerts.push('分线器 ' + id + ' 的另一端留空')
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
    else if (!['hub', 'A', 'B', 'C'].includes(route)) errors.push('未识别接线目标 ' + route)
  }
  const occupy = (g, p) => {
    if (!p) {
      errors.push(g.label + ' 没有可用的主板风扇口')
      return
    }
    if (assigned.has(p.id)) {
      errors.push(p.id + ' 已分给' + assigned.get(p.id).label + '，无法重复接入' + g.label)
      return
    }
    assigned.set(p.id, g)
    g.header = p.id
    g.seat = p
    if (!g.controlOnly) {
      g.capacity = p.amps
      if (g.amps > p.amps + 1e-8)
        errors.push(
          g.label + ' 的风扇合计 ' + g.amps.toFixed(2) + ' A，超过 ' + p.id + ' 的 ' + p.amps + ' A',
        )
    }
    if (g.members.some((s) => s.line.amps == null) || !g.capacity)
      alerts.push(g.label + ' 的电流信息不全，需核对实物与手册')
    if (p.usage === 'full-speed') alerts.push(p.id + ' 默认全速，调速请优先选择可控风扇口')
  }
  for (const g of groups) {
    const req = preferences.headers?.[g.id]
    if (req && req !== 'auto') {
      const p = available.find((p) => p.id === req)
      if (!p) errors.push(req + ' 未注册为机箱风扇口')
      else occupy(g, p)
    }
  }
  for (const g of groups)
    if (!g.seat) {
      const candidates = available.filter((p) => !assigned.has(p.id))
      const score = (p) => {
        const length =
          g.members.reduce((a, v) => a + Math.hypot(...p.to.map((x, k) => x - v.line.from[k])), 0) /
          g.members.length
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
export function assign(s, g, socket) {
  const h = s.line
  const id = keyOf(s)
  const target = socket || g.seat
  const text = target.id
  const isHub = !!socket && g.controlOnly
  const update = {
    header: text,
    headerAmps: target.amps ?? g.seat.amps,
    headerSource: target.source || g.seat.source,
    sharedControl: g.header,
    feedback: g.tach === id,
    hub: isHub ? h.hub : undefined,
    hubPins: isHub ? 4 : undefined,
  }
  update.id = (h.location || h.id.split(' · ')[0]) + ' · ' + text
  const pose = target.to ? { to: target.to, toAxis: target.toAxis, plugs: target.plugs } : tap(target)
  const moved =
    pose.to.some((x, k) => Math.abs(x - h.to[k]) > 0.001) ||
    pose.toAxis.some((x, k) => Math.abs(x - h.toAxis[k]) > 0.001)
  if (moved) {
    s.tracks = undefined
    s.report = {}
    delete s.seed
    delete h.joint
    delete h.split
  }
  delete h.note
  Object.assign(h, pose, update)
  return moved
}
