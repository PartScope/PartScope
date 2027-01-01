import type { FanWiring, FanLines, FanGroup, FanHub, FanSocket, WiredFan, RoutingSettings } from './types.ts'
// Plain, socket-level inventory shared by the solver and the builder preview.
// Geometry and private model metadata stay in the routing worker. A daisy
// chain or a fan rail has one actual lead regardless of its motor count.
const splitters = ['A', 'B', 'C']
const positive = (n?: number | null): n is number => n != null && Number.isFinite(n) && n > 0
const round = (n: number) => +n.toFixed(5)
const sum = (fans: WiredFan[]) => round(fans.reduce((n, fan) => n + (fan.amps || 0), 0))
const read = (obj: Record<string, string> | undefined, key: string) =>
  obj && Object.hasOwn(obj, key) && obj[key] !== 'auto' ? obj[key] : undefined
const currentOK = (amps: number | null | undefined, limit?: number | null) =>
  !positive(limit) || amps == null || amps <= limit + 1e-8

export function serializeFanLines(lines: FanLines): FanWiring {
  if (Array.isArray(lines)) {
    for (const row of lines) {
      const data = (row.line || row).fanWiring
      if (data) return data
    }
  } else if (Array.isArray(lines?.fans)) return lines
  return { fans: [], ports: [], occupied: [], hub: null }
}

// Augmenting paths only move automatic choices. A user's locked endpoint
// never moves to make a second, incompatible or duplicate choice appear valid.
type PortChoices = { choices: string[]; locked?: boolean }
function reserve<T extends PortChoices>(
  item: T,
  occupied: Map<string, T>,
  seen = new Set<string>(),
): boolean {
  const free = item.choices.find((id) => !occupied.has(id))
  if (free) {
    occupied.set(free, item)
    return true
  }
  for (const id of item.choices) {
    const other = occupied.get(id)
    if (!other || seen.has(id) || other.locked) continue
    seen.add(id)
    if (!reserve(other, occupied, seen)) continue
    occupied.set(id, item)
    return true
  }
  return false
}

function hubCapacity(hub?: FanHub | null) {
  const limits = [hub?.ratedAmps, (hub?.maxOutputWatts ?? 0) / 12].filter(positive)
  return limits.length ? Math.min(...limits) : null
}

// The feedback channel belongs to an actual keyed output. In particular a
// 3-pin DC fan cannot occupy a controller's PWM-only feedback port.
function bankAssignments(
  hub: FanHub | null,
  fans: WiredFan[],
  rpm: string | undefined,
  error: (item: WiredFan, msg: string) => void,
) {
  const sockets = hub?.ports || []
  const occupied = new Map<string, PortChoices & { fan: WiredFan }>()
  const sensing = sockets.filter((p) => p.tach)
  const priority = (f: WiredFan) =>
    f.slot === rpm ? 0 : f.explicit === 'hub' ? 1 : f.factoryPort ? 2 : f.factory ? 3 : 4
  const sorted = [...fans].sort((a, b) => priority(a) - priority(b))
  const capacity = hubCapacity(hub)
  let load = 0
  for (const f of sorted) {
    const feedback = f.slot === rpm
    const pin = feedback ? sensing.find((p) => f.bank.includes(p.id))?.id : f.factoryPort
    // A selected primary may take a documented output. The displaced lead
    // must then find a real spare socket instead of reusing its old route.
    const factory = pin && !occupied.has(pin) && f.bank.includes(pin)
    const choices = factory ? [pin] : feedback ? [] : f.bank
    const item = { fan: f, choices, locked: !!factory }
    const over = !currentOK(round(load + (f.amps || 0)), capacity)
    if (!over && reserve(item, occupied)) {
      load = round(load + (f.amps || 0))
      continue
    }
    if (f.explicit !== 'hub' && !feedback) continue
    error(
      f,
      !sockets.length
        ? '当前机箱没有可用的风扇 Hub'
        : over
          ? hub?.label + ' 合计负载超过 ' + round(capacity!) + ' A'
          : feedback
            ? f.label + ' 无法接入 Hub 的测速端'
            : f.label + ' 没有符合针脚和电流要求的空闲 Hub 接口',
    )
  }
  if (!rpm && sensing.length && !sensing.some((p) => occupied.has(p.id))) {
    for (const p of sensing) {
      const alternate = [...occupied]
        .filter(([, x]) => !x.locked && x.choices.includes(p.id))
        .sort(([, a], [, b]) => a.fan.bank.indexOf(p.id) - b.fan.bank.indexOf(p.id))[0]
      if (!alternate) continue
      occupied.delete(alternate[0])
      occupied.set(p.id, alternate[1])
      break
    }
  }
  for (const [id, item] of occupied) item.fan.hubPort = id
}

export function fanWiringState(lines: FanLines, routing: RoutingSettings = {}) {
  const data = serializeFanLines(lines)
  const { ports = [], occupied = [], hub = null } = data
  const available = ports.filter((p) => !occupied.some((o) => o.id === p.id))
  const fans: WiredFan[] = data.fans.map((f) => ({ ...f, explicit: read(routing?.targets, f.slot) }))
  const groups: FanGroup[] = [],
    alerts: string[] = [],
    errors: string[] = []
  const error = (item: { error?: string; label: string }, msg: string) => {
    if (!item.error) item.error = msg
    if (!errors.includes(msg)) errors.push(msg)
  }
  const candidates: WiredFan[] = []
  for (const f of fans) {
    if (f.problem) error(f, f.problem)
    else if (f.explicit === 'hub' || (!f.explicit && hub)) candidates.push(f)
    else if (f.explicit && f.explicit !== 'direct' && !splitters.includes(f.explicit))
      error(f, f.label + ' 未识别的接线目标')
  }
  const primary = read(routing?.rpm, 'hub')
  bankAssignments(hub, candidates, primary, error)
  for (const f of fans) f.target = f.explicit || (f.hubPort ? 'hub' : 'direct')
  const hubMembers = fans.filter((f) => f.target === 'hub' && f.hubPort)
  if (hub && hubMembers.length) {
    const tach = hubMembers.find((f) => hub.ports.some((p) => p.id === f.hubPort && p.tach))?.slot
    const capacity = hubCapacity(hub)
    const amps = sum(hubMembers)
    const note = tach
      ? ''
      : hub.requiresPwmTach
        ? '四针测速口需接 PWM 风扇，当前无法回传转速，联动调速待核。'
        : '测速口空置，无法回传转速。'
    if (note) alerts.push(note)
    const summary =
      note +
      '集线器合计' +
      (hubMembers.some((f) => f.amps == null)
        ? '已知负载 ' + amps + ' A，部分风扇电流待核'
        : ' ' + amps + ' A') +
      (positive(hub.maxOutputWatts)
        ? '，按 12 V 计算输出 ' + round(amps * 12) + ' / ' + hub.maxOutputWatts + ' W。'
        : capacity
          ? '，SATA 供电总上限 ' + round(capacity) + ' A。'
          : '，总上限待核。')
    const g = {
      id: 'hub',
      label: hub.label,
      members: hubMembers,
      amps,
      capacity,
      tach,
      controlOnly: true,
      summary,
      choices: hub.control || [],
    }
    if (primary && !hubMembers.some((f) => f.slot === primary))
      alerts.push('Hub 原测速支路已移除，请重新选择')
    groups.push(g)
  }
  for (const id of splitters) {
    const members = fans.filter((f) => f.target === id)
    if (!members.length) continue
    const label = '分线器 ' + id
    const rpm = read(routing?.rpm, id)
    const tach = members.find((f) => f.slot === rpm)?.slot || members[0]!.slot
    members.sort((a, b) => Number(b.slot === tach) - Number(a.slot === tach))
    const g = {
      id,
      label,
      members,
      tach,
      choices: members[0]!.board.filter((id) => members.every((f) => f.board.includes(id))),
      split: true,
      amps: sum(members),
    }
    if (members.length > 2) error(g, label + ' 只有两个输出端，请更换其中一把风扇的接法')
    if (members.length === 1) alerts.push(label + ' 的另一端留空')
    if (rpm && tach !== rpm) alerts.push(label + ' 原测速支路已移除，请重新选择')
    if (members.some((f) => f.pins === 3) && members.some((f) => f.pins === 4))
      alerts.push(label + ' 混接三针和四针风扇，调速模式需核对')
    groups.push(g)
  }
  for (const f of fans) {
    if (f.target === 'direct')
      groups.push({
        id: f.slot,
        label: f.label,
        members: [f],
        amps: f.amps ?? null,
        direct: true,
        choices: f.board,
        tach: f.slot,
      })
  }

  const assigned = new Map<string, FanGroup>()
  for (const g of groups) {
    const lock = read(routing?.headers, g.id)
    const trouble = g.members.find((f) => f.error)?.error
    if (trouble) error(g, trouble)
    const options = g.choices
    const hasCapacity = (p: FanSocket) => g.controlOnly || currentOK(g.amps, p.amps)
    const choices = options.filter((id) => available.some((p) => p.id === id && hasCapacity(p)))
    g.choices = lock ? [lock] : choices
    g.locked = !!lock
    if (g.error) continue
    if (lock) {
      const p = available.find((port) => port.id === lock)
      if (!p) error(g, lock + ' 已占用或不支持机箱风扇')
      else if (assigned.has(lock))
        error(g, lock + ' 已分给' + assigned.get(lock)!.label + '，无法重复接入' + g.label)
      else if (!hasCapacity(p))
        error(g, g.label + ' 合计 ' + g.amps + ' A 超过 ' + p.id + ' 的 ' + p.amps + ' A')
      else if (!choices.includes(lock)) error(g, g.label + ' 无法接入 ' + lock)
      else assigned.set(lock, g)
    }
  }
  for (const g of groups) {
    if (g.locked || g.error || reserve(g, assigned)) continue
    error(
      g,
      !g.controlOnly && g.amps && available.length && available.every((p) => !currentOK(g.amps, p.amps))
        ? g.label + ' 合计 ' + g.amps + ' A 超出可用插座额定电流，请核对独立供电'
        : g.label + ' 没有空闲的对应风扇插座，请核对分线器、测速支路与总电流',
    )
  }
  for (const [id, group] of assigned) {
    const p = available.find((port) => port.id === id)
    if (!p) continue
    group.header = id
    if (!group.controlOnly) group.capacity = p.amps ?? null
    if (group.members.some((f) => f.amps == null) || !positive(group.capacity))
      alerts.push(group.label + ' 的电流信息不全，请核对实物与手册')
    if (p.usage === 'full-speed') alerts.push(id + ' 默认全速，调速请优先选择可控风扇口')
    if (p.usage === 'pump') alerts.push(id + ' 为兼用水泵插座，请核对调速模式')
    for (const f of group.members) f.header = id
  }
  return {
    fans,
    groups,
    errors,
    alerts,
    available,
    ports,
    occupied,
    hub,
    hubFans: hubMembers.length,
    needsPower: hubMembers.length > 0,
    used: [...assigned.keys()],
  }
}
