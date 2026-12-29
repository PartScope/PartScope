import { FanHeaderUse, SignalPlug } from './specs-signal.js'
import { factorySeats, leadRoot } from './case-equipment.js'
import { replacedFans } from './liquid.js'
import { parkedHardware } from './case-fit.js'
import { Vector3 as V, Matrix4, Box3 } from 'three'
import { radiatorFrame, removedLoopFans } from './loop-leads.js'
import { fanSeat } from './cooling.js'
import { verifiedRotorTrial } from '@partscope/fit/cooling-fans'

// Coordinates stay in installed world millimetres. Do not recover the pose
// from config: it may describe a rejected swap, or a pending asset load.
const xyz = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const positive = (n) => Number.isFinite(n) && n > 0
const vec = (a) => new V(...a)
const world = (p, frame) => vec(p).applyQuaternion(frame.rot).add(frame.center)
const direction = (d, frame) => vec(d).applyQuaternion(frame.rot).normalize()
const mounted = (s) => s?.center?.isVector3 && s?.rot?.isQuaternion
const round = (x) => +x.toFixed(5)

// Only the measured revisions may fill gaps in older assembly packages.
// The A120 stock drawing (26/mount.mjs) locates the -Y aperture, A140
// (34/housing.mjs) the +X aperture. Neither displayed coil gives a length.
// A package can be reissued with new installation witnesses but the
// same mesh. Verified product.glb digests start with 6e9553133fb4 for
// G360 1.0.0–1.0.2 and 77fd88a0ac13 for V8 1.0.1–1.0.2.
const atmosDrawings = new Set(['v-0538104e2e7246', 'v-5a810bd0b36e4d', 'v-774150bc89c14d'])
const saddleDrawings = new Set(['v-7cfe9f4bbaeb46', 'v-88cc0b7de42141'])
const archivedFans = new Map([
  ['v-a93d3793c4c14b', { exitAxis: [0, -1, 0], radius: 1.56, ratedAmps: 0.17 }],
  ['v-11a88b1bcc184e', { exitAxis: [0, -1, 0], radius: 1.56, ratedAmps: 0.17 }],
  ['v-5e581ea81f6c4e', { exitAxis: [1, 0, 0], radius: 1.56, ratedAmps: 0.15 }],
  ['v-79a17613b6194f', { amps: 0.15, ampBasis: 'maximum' }],
  ['v-d8caee405f8449', { amps: 0.5, ampBasis: 'maximum' }],
  ['v-9d4d6e3d271b4d', { amps: 0.3, ampBasis: 'maximum' }],
])

function portsFor(result, layout, assets, headers) {
  const { b, hidden, center } = layout
  const board = result.v.board
  if (!b?.valid || result.unplaced?.has('board')) return []
  const ports = []
  // Z890I 1.0.1/1.0.2, 11/headers.mjs + storage.mjs. Each ps.fan-4 uses
  // the same 2.4 mm support. The last header sits on the removable bridge.
  const data = assets.board?.data
  if (!headers.length && !board?.headers?.length && result.rows.board?.id === 'mpg-z890i-edge-ti-wifi') {
    const mask = board?.rules?.frame?.coolerHoles?.maskOffset
    for (const [id, x, y, z, amps, usage] of [
      ['CPU_FAN1', 57.89, 4.18, 0, 2, 'cpu'],
      ['PUMP_SYS1', 45.37, 4.18, 0, 3, 'pump'],
      ['SYS_FAN1', 54.51, 151.36, 15.62, 1, 'chassis'],
    ]) {
      const part = data?.components?.find((c) => c.id === id)
      if (hidden.has(id) || !xyz(part?.center) || !xyz(part.size) || !Number.isFinite(mask)) continue
      const axis = new V(0, 0, 1).applyQuaternion(b.q)
      const seat = b.fixtureAt([x, y, z + 2.4 + mask]).add(center)
      const measured = b
        .point(part.center)
        .add(center)
        .addScaledVector(axis, part.size[2] / 2 - 7.44264)
      // Publishing finer routing contours may change the hash. Accept
      // only the measured pin rows and housing, regardless of version.
      if (
        measured.distanceTo(seat) > 0.01 ||
        Math.abs(part.size[0] - 10.69) > 0.01 ||
        Math.abs(part.size[1] - 5.79) > 0.01
      )
        continue
      ports.push({
        id,
        pins: 4,
        amps,
        usage,
        source: board.manual,
        seat,
        axis,
        up: new V(0, -1, 0).applyQuaternion(b.q),
        defaultSpeed: FanHeaderUse.is(usage, FanHeaderUse.PUMP) ? 'PWM' : '自动识别',
      })
    }
  }
  // Older server boards have no rig headers. Their vertical ps.fan-4
  // pin rows were measured on the archived GLBs: the guide is 1.76 mm
  // along the listed direction. Never infer a PWM input from a 4-pin
  // supply-only pump socket or from an unregistered right-angle socket.
  const rom = data?.hash === 'v-cae3243b3ecd4b'
  const x14 = data?.hash === 'v-40fb58e48fc84c'
  if (!headers.length && !board?.headers?.length && (rom || x14)) {
    for (const part of data.components) {
      const { id } = part
      if (hidden.has(id)) continue
      const up =
        rom && /^fan[123]$/.test(id)
          ? new V(0, 1, 0)
          : x14 && /^fan[234]$/.test(id)
            ? new V(1, 0, 0)
            : x14 && ['fan2b', 'bottom-4p'].includes(id)
              ? new V(0, -1, 0)
              : null
      if (!up) continue
      const axis = new V(0, 0, 1).applyQuaternion(b.q)
      const seat = b
        .point(part.center)
        .add(center)
        .addScaledVector(axis, part.size[2] / 2 - 7.44264)
      ports.push({
        id,
        seat,
        axis,
        up: up.applyQuaternion(b.q),
        usage: 'chassis',
        pins: 4,
        source: board?.manual,
      })
    }
  }
  // Legacy ps.fan-4 upright guides on editable boards. Reject look-alike
  // power sockets, side-facing parts and assemblies without the measured pin row.
  if (
    !headers.length &&
    !board?.headers?.length &&
    !ports.length &&
    !data?.hash?.startsWith('v-') &&
    b.point &&
    b.q
  ) {
    for (const part of data?.components || []) {
      if (
        !/^(CPU_FAN|SYS_FAN|PUMP_SYS)\d*$/.test(part.id) ||
        hidden.has(part.id) ||
        !xyz(part.center) ||
        !xyz(part.size)
      )
        continue
      const [x, y, z] = part.size
      if (
        Math.abs(Math.max(x, y) - 10.69) > 0.01 ||
        Math.abs(Math.min(x, y) - 5.79) > 0.01 ||
        Math.abs(z - 12.8426) > 0.01
      )
        continue
      const axis = new V(0, 0, part.side === 'back' ? -1 : 1).applyQuaternion(b.q)
      ports.push({
        id: part.id,
        seat: b
          .point(part.center)
          .add(center)
          .addScaledVector(axis, z / 2 - 7.44264),
        axis,
        up: (x > y ? new V(0, -1, 0) : new V(1, 0, 0)).applyQuaternion(b.q),
        usage: part.id.startsWith('CPU') ? 'cpu' : part.id.startsWith('PUMP') ? 'pump' : 'chassis',
        pins: 4,
        source: board?.manual,
      })
    }
  }
  for (const h of headers) {
    if (!h?.id || hidden.has(h.id) || h.pins !== 4 || ports.some((p) => p.id === h.id)) continue
    const spec = board?.headers?.find((s) => s.id === h.id)
    if ([h.type, spec?.type].some((t) => t != null && !SignalPlug.is(t, SignalPlug.PWM))) continue
    const declared = h.usage ?? spec?.usage
    if (declared != null && !FanHeaderUse.of(declared)) continue
    const usage =
      FanHeaderUse.of(declared) ||
      (/pump/i.test(h.id)
        ? 'pump'
        : /^cpu_?opt/i.test(h.id)
          ? 'cpu-opt'
          : /^cpu_?fan/i.test(h.id)
            ? 'cpu'
            : /^fs_?fan/i.test(h.id)
              ? 'full-speed'
              : 'chassis')
    // The 4-pin stock header's male tips are 9.84264 above the mask.
    // Convert in the header frame. Back connectors point towards -Z.
    const seat = h.seat || h.at.clone().addScaledVector(h.axis, -7.44264)
    ports.push({ ...spec, ...h, seat, usage })
  }
  return ports
}

function fanInput(result, layout, s) {
  const swap = layout.swaps?.find((u) => u.assetKey === s.assetKey && s.host === u.owner)
  const item = result.fit.fanSet?.find((x) => x.choice.slot === s.slot)
  const row = s.host ? swap?.row : item?.row || result.rows.fan
  const meta = archivedFans.get(row?.product?.assembly?.hash)
  const fan = s.info || result.v.fan
  // fan.pitch is the corner mounting pattern, never the connector pitch.
  const lead = {
    ...meta,
    ...fan,
    pitch: fan?.plug?.pitch,
    note: fan?.wireLengthNote,
    ...(typeof fan?.lead === 'object' ? fan.lead : {}),
  }
  // A dual pack can have two different nameplate currents. s.variant
  // has already been matched to a real kit by pairedSpeed().
  const paired =
    s.variant && Object.hasOwn(fan?.pairedAmps || {}, s.variant) ? fan.pairedAmps[s.variant] : null
  if (positive(paired) && paired <= 10) {
    lead.amps = paired
    lead.labelAmps = paired
    lead.ampBasis = 'label'
    lead.note = [lead.note, s.variant + ' 铭牌 ' + paired + ' A。'].filter(Boolean).join(' ')
    if (typeof fan.pairedAmpsSource === 'string' && /^https?:\/\//.test(fan.pairedAmpsSource))
      lead.ratingSource = fan.pairedAmpsSource
  }
  const owner = s.host || s.owner
  const entry = {
    owner,
    slot: s.slot,
    usage: owner === 'cooler' ? 'cpu' : 'chassis',
    lead,
    source: lead.source || lead.spec || row?.url,
    frame: s,
    device: row?.name,
    location:
      { 'cooler/front': '前置风扇', 'cooler/rear': '后置风扇' }[s.slot] ||
      swap?.site?.label ||
      result.fit.case?.fans?.find((f) => f.id === s.slot)?.label,
  }
  if (swap?.verified && !swap.choice.reverse) {
    const trial = verifiedRotorTrial(swap.site, row, swap.choice)
    const next = ((swap.choice.quarter || 0) + 1) % 4
    if (trial?.turns.includes(next)) entry.trialTurn = next * 90
  }
  // Read legacy drawings only when the reviewed package supplied no outlet.
  if (
    !lead.exit &&
    row?.id === 'sl-inf' &&
    row.product?.specId === 'UF-RSLIN120-1B' &&
    row.product?._bundle?.version === '1.0.0'
  ) {
    Object.assign(lead, {
      exit: [-60, 0, 0],
      center: [0, 0, 0],
      exitAxis: [-1, 0, 0],
      exitGrade: 'inferred',
      ratedAmps: 0.18,
      rail: { family: 'UF-RSLIN120-1B', pitch: 120, limit: 4, ledAmps: 0.6 },
      note: '从滑轨接触面估算路径，转接块出口和测速回路待核。5 V 灯效需另接。',
    })
  }
  if ([lead.center, lead.exit, lead.exitAxis].every(xyz)) {
    entry.at = world(vec(lead.exit).sub(vec(lead.center)).toArray(), s)
    entry.axis = direction(lead.exitAxis, s)
    // A captive lead can leave the rim along either edge of the fan.
    if (!lead.rail && !lead.boot && !lead.fromStraight)
      entry.rim = direction([0, 0, 1], s).cross(entry.axis).normalize().toArray()
    const rail = lead.rail
    if (
      typeof rail?.family === 'string' &&
      rail.family &&
      positive(rail.pitch) &&
      rail.pitch >= 1 &&
      Number.isSafeInteger(rail.limit) &&
      rail.limit > 0 &&
      entry.axis.lengthSq() > 0
    )
      entry.rail = rail
  }
  if (s.host === 'gpu') entry.problem = '显卡冷排换扇需先核对显卡控制器、转接头和供电方式'
  return entry
}

// Join only touching, similarly oriented rails, in physical order. A spare
// seat, a reversed module or a different rail breaks the electrical chain.
function groupSlides(inputs) {
  const slides = inputs.filter((s) => s.rail)
  if (!slides.length) return inputs
  const other = inputs.filter((s) => !s.rail)
  const neighbor = (s, sign) => {
    // Origins are the two mount centres. Adapter outlets on two revisions
    // can be on the same rail without having the same transverse offset.
    const target = s.frame.center.clone().addScaledVector(s.axis, sign * s.rail.pitch)
    return slides.find(
      (t) =>
        s !== t &&
        s.owner === t.owner &&
        s.rail.family === t.rail.family &&
        s.rail.pitch === t.rail.pitch &&
        s.frame.rot.angleTo(t.frame.rot) < 1e-4 &&
        s.axis.dot(t.axis) > 0.99999 &&
        target.distanceTo(t.frame.center) < 0.05,
    )
  }
  const assigned = new Set()
  const roots = slides.filter((s) => !neighbor(s, 1))
  // Do not drop an instance even if a malformed project duplicated a seat.
  for (const root of [...roots, ...slides]) {
    if (assigned.has(root)) continue
    const group = []
    for (let s = root; s && !assigned.has(s); s = neighbor(s, -1)) {
      group.push(s)
      assigned.add(s)
    }
    root.slots = group.map((s) => s.slot)
    if (group.length > 1) root.location = '滑轨风扇组'
    const total = (fn) =>
      group.every((s) => positive(fn(s))) ? round(group.reduce((a, s) => a + fn(s), 0)) : undefined
    const max = Math.min(...group.map((s) => s.rail.limit))
    const led = total((s) => s.rail.ledAmps)
    const rated = total((s) => s.lead.ratedAmps)
    const amps = total((s) =>
      Math.max(
        ...[s.lead.amps, s.lead.ratedAmps, s.lead.labelAmps, s.lead.startingCurrent].filter(positive),
        0,
      ),
    )
    root.ledAmps = led
    if (group.length > 1) {
      root.lead.ratedAmps = rated
      root.lead.amps = amps
      if (!amps) root.problem = '部分滑轨风扇缺少电流资料，请核对整组负载'
    }
    if (group.length > max) root.problem = '此滑轨每组最多 ' + max + ' 扇，请分组并核对两侧接线空间'
    const adapter = root.rail.adapter
    if (adapter) fitRailModule(root, adapter)
    other.push(root)
  }
  return other
}

// A powered end cap stays on the open rail of the first fan. Use the
// package's installed origin, never the centre of an asymmetric mesh.
function hasValidKeys({ latches, contacts, size: [, w, h] }) {
  if (latches == null && contacts == null) return true
  return (
    Array.isArray(latches) &&
    latches.length > 0 &&
    latches.length <= 4 &&
    latches.every(
      (k) =>
        Number.isFinite(k?.y) &&
        Math.abs(k.y) <= w / 2 &&
        positive(k.neck) &&
        positive(k.head) &&
        k.neck <= k.head &&
        k.head <= h,
    ) &&
    Number.isInteger(contacts?.count) &&
    contacts.count >= 1 &&
    contacts.count <= 16 &&
    positive(contacts.pitch) &&
    contacts.pitch * contacts.count <= h &&
    positive(contacts.width) &&
    Number.isFinite(contacts.y) &&
    Math.abs(contacts.y) + contacts.width / 2 <= w / 2
  )
}

function fitRailModule(root, adapter) {
  const { frame } = root
  const { center, size, outlets } = adapter
  if (
    !xyz(center) ||
    !xyz(size) ||
    !size.every(positive) ||
    !hasValidKeys(adapter) ||
    !Array.isArray(outlets) ||
    !outlets.length ||
    outlets.length > 4 ||
    !outlets.every((p) => xyz(p?.at) && xyz(p?.axis) && vec(p.axis).lengthSq() > 0)
  ) {
    root.problem = '请核对滑轨供电模块的安装尺寸和出线方向'
    return
  }
  // The removable kit is specified relative to the four mounting holes.
  // Only the drawing-specific wire exit above carries the model offset.
  const at = (p) => world(p, frame)
  const half = vec(size).multiplyScalar(0.5)
  const origin = at(center)
  const matrix = new Matrix4().makeRotationFromQuaternion(frame.rot).setPosition(origin)
  const box = new Box3(half.clone().negate(), half).applyMatrix4(matrix)
  root.module = {
    center: origin.toArray(),
    size,
    rotation: frame.rot.toArray(),
    min: box.min.toArray(),
    max: box.max.toArray(),
    latches: adapter.latches,
    contacts: adapter.contacts,
    source: adapter.source,
  }
  root.outlets = outlets.map((p) => ({
    from: at(p.at).toArray(),
    fromAxis: direction(p.axis, frame).toArray(),
  }))
  root.at = vec(root.outlets[0].from)
  root.axis = vec(root.outlets[0].fromAxis)
}

// Stock air-cooler leads are registered relative to the cold plate. A
// strain sleeve can overlap the four fixed conductors at the notch. Route
// from the end of those conductors, conserving the measured inner datum.
function stockInput(fan, site, cooler, frame) {
  const slot = site?.id || fan.id
  const input = {
    owner: 'cooler',
    slot: 'cooler/' + slot,
    usage: 'cpu',
    lead: fan,
    source: fan.source,
    device: fan.label,
    location: site?.label,
  }
  const at = fan.origin || fan.exit,
    axis = fan.axis || fan.exitAxis
  if (!xyz(at) || !xyz(axis)) return input
  input.at = world(at, frame)
  input.axis = direction(axis, frame)
  if (fan.fixed && positive(fan.strainRadius)) {
    const i = axis.findIndex((n) => Math.abs(n) === 1)
    const zone = cooler.zones?.find(
      (z) => site?.fanZones?.includes(z.id) && at.every((x, k) => x >= z.min[k] && x <= z.max[k]),
    )
    if (zone && i >= 0) {
      const dist = axis[i] > 0 ? zone.max[i] - at[i] : at[i] - zone.min[i]
      if (dist > 0 && dist <= fan.strainRadius) input.fixedOverlap = dist
    }
  }
  return input
}

// Earlier bundles predate the lead frames. Never infer an exit from a model name.
const archivedLoop = {
  version: 1,
  fixed: [
    {
      id: 'pump',
      at: [-47.03, -5, 25.83],
      axis: [-1, 0, 0],
      radius: 2.29,
      exitGrade: 'inferred',
      part: 'pump-shell',
      usage: 'pump',
      fromStraight: 4,
      location: '冷头水泵',
      ratedAmps: 0.32,
      note: '按 12 V、3.84 W 换算。冷头压套、出线和分支位置为模型推定。',
    },
    {
      id: 'vrm',
      at: [-39.23, 8, 42],
      axis: [-1, 0, 0],
      radius: 1.38,
      exitGrade: 'inferred',
      part: 'vrm-duct',
      only: 'vrm',
      location: 'VRM 风扇盖',
      usage: 'chassis',
      length: 1000,
      note: 'VRM 风盖独立 PWM 线，额定电流待核。',
    },
  ],
  fanChain: {
    usage: 'cpu',
    location: '冷排风扇',
    device: 'MasterFan A120 GOLD',
    offset: [-24.8, 60, -11.9],
    axis: [0, 1, 0],
    limit: 3,
    ratedAmps: 0.17,
    note: '冷排原扇按相邻串接合计负载，串接线跨度、端子与测速支路待核。',
  },
}

// Pump, optional lid and radiator fan chains are registered on distinct frames.
function loopInputs(result, config, frame, removed, data) {
  const cooler = result.v.cooler,
    r = cooler.radiator,
    loop = result.fit.case?.loop
  const list = []
  const add = (slot, lead, at, pose, slots) => {
    if (!xyz(at) || !xyz(lead.axis) || !vec(lead.axis).lengthSq()) return
    const entry = {
      slot: 'cooler/' + slot,
      owner: 'cooler',
      usage: FanHeaderUse.of(lead.usage) ?? lead.usage,
      at: world(at, pose),
      axis: direction(lead.axis, pose),
      source: lead.source || cooler.spec,
      device: lead.device || result.rows.cooler.name,
      location: lead.location,
      lead: { exitGrade: 'inferred', ...lead },
      slots,
      fromOwner: lead.id ? 'cooler-lead/' + lead.id : undefined,
    }
    if (
      xyz(lead.bootEnd) &&
      xyz(lead.bootSize) &&
      lead.bootSize.every(positive) &&
      positive(lead.fromStraight)
    ) {
      const end = world(lead.bootEnd, pose)
      if (end.distanceTo(entry.at.clone().addScaledVector(entry.axis, lead.fromStraight)) < 0.01) {
        entry.boot = {
          at: entry.at.toArray(),
          axis: entry.axis.toArray(),
          up: direction(lead.bootUp || [0, 0, 1], pose).toArray(),
          depth: lead.fromStraight,
          size: [lead.bootSize[1], lead.bootSize[2]],
        }
      }
    }
    list.push(entry)
  }
  const selected =
    result.fit.insert?.id || result.fit.case?.coolerInsert || config.insert || cooler.modules?.default
  for (const lead of data.fixed || []) {
    if (!lead?.id || (lead.only && lead.only !== selected) || removed.has(lead.id)) continue
    add(lead.id, lead, lead.at, frame)
  }
  const plate = radiatorFrame(loop, true)
  if (!plate) return list
  const core = radiatorFrame(loop)
  for (const lead of data.radiator || []) {
    if (lead?.id) add(lead.id, lead, lead.at, core)
  }
  const chain = data.fanChain
  if (!r?.fans?.length || !chain) return list
  for (let i = 0; i < r.fans.length;) {
    const index = i++
    if (removed.has('rad-' + i)) continue
    const slots = ['cooler/rad-' + i]
    while (i < r.fans.length && !removed.has('rad-' + (i + 1)) && slots.length < (chain.limit || 1))
      slots.push('cooler/rad-' + ++i)
    const exit = chain.exits?.[index] ?? chain
    if (!xyz(exit.offset)) continue
    const p = vec(fanSeat(r, r.fans[index]).center).sub(vec(r.at)).add(vec(exit.offset))
    add(
      'rad-' + (index + 1),
      {
        ...chain,
        axis: exit.axis ?? chain.axis,
        ratedAmps: positive(chain.ratedAmps) ? round(chain.ratedAmps * slots.length) : undefined,
      },
      p.toArray(),
      plate,
      slots,
    )
  }
  return list
}

// A factory PWM harness may join consecutive motors. Replacing a fan
// breaks that segment. Do not bridge empty sockets or sum unknown currents.
export function groupFactory(inputs) {
  const out = [],
    groups = new Map()
  for (const input of inputs) {
    const chain = input.lead?.chain
    if (
      input.owner !== 'chassis' ||
      input.problem ||
      !chain?.family ||
      !Number.isSafeInteger(chain.order) ||
      !Number.isSafeInteger(chain.limit) ||
      chain.limit < 2
    ) {
      out.push(input)
      continue
    }
    if (!groups.has(chain.family)) groups.set(chain.family, [])
    groups.get(chain.family).push(input)
  }
  for (const group of groups.values()) {
    const order = (s) => s.lead.chain.order
    group.sort((a, b) => order(a) - order(b))
    if (new Set(group.map(order)).size !== group.length) {
      out.push(...group)
      continue
    }
    for (let i = 0; i < group.length;) {
      const first = group[i++],
        run = [first]
      while (
        i < group.length &&
        order(group[i]) === order(first) + run.length &&
        run.every((r) => r.lead.chain.limit > run.length) &&
        group[i].lead.chain.limit > run.length
      )
        run.push(group[i++])
      if (run.length === 1) {
        out.push(first)
        continue
      }
      const lead = { ...first.lead }
      const sum = (fn) =>
        run.every((s) => positive(fn(s.lead))) ? round(run.reduce((n, s) => n + fn(s.lead), 0)) : undefined
      for (const k of ['ratedAmps', 'labelAmps', 'startingCurrent']) lead[k] = sum((l) => l[k])
      lead.amps = sum((l) =>
        Math.max(0, ...[l.amps, l.ratedAmps, l.labelAmps, l.startingCurrent].filter(positive)),
      )
      out.push({
        ...first,
        lead,
        slots: run.map((s) => s.slot),
        location: run.map((s) => s.location).join(' + '),
      })
    }
  }
  return out
}

function installed(result, layout, config) {
  const frame = layout.plan.cooler?.[0]
  const cooler = result.v.cooler
  const inputs = []
  const removed = removedLoopFans(layout)
  for (const seat of layout.plan.fan || []) {
    if (!mounted(seat)) continue
    inputs.push(fanInput(result, layout, seat))
  }
  if (mounted(frame) && cooler && !result.unplaced?.has('cooler')) {
    for (const lead of cooler.fanLeads || []) {
      const id = lead.registeredFanSite || lead.id
      if (!removed.has(id))
        inputs.push(
          stockInput(
            lead,
            cooler.fanSites?.find((s) => s.id === id),
            cooler,
            frame,
          ),
        )
    }
    const leads =
      cooler.loopLeads ||
      (atmosDrawings.has(result.rows.cooler?.product?.assembly?.hash) ? archivedLoop : null)
    if (!cooler.fanLeads && leads?.version === 1)
      inputs.push(...loopInputs(result, config, frame, removed, leads))
  }
  // A preinstalled motor is part of the enclosure mesh, not plan.fan.
  // Use the same occupancy result as rendering, including rejected swaps.
  const h = result.v.chassis
  if (h?.mounts?.fans?.length && result.fit.case && !result.unplaced?.has('chassis')) {
    const unplaced = result.unplaced || new Set()
    const hidden = parkedHardware(h, result.fit.case.powerMount, !!layout.plan.psu)
    for (const id of replacedFans(h, result.fit, unplaced)) hidden.add(id)
    for (const { seat, lead } of factorySeats(result, hidden)) {
      const live = xyz(lead?.at) && xyz(lead?.axis)
      inputs.push({
        owner: 'chassis',
        slot: seat.id,
        factory: true,
        usage: 'chassis',
        lead: lead || {},
        device: lead?.device,
        location: seat.label,
        source: lead?.source || h.manual,
        ...(live
          ? { at: vec(lead.at), axis: vec(lead.axis).normalize() }
          : { problem: '原装风扇接口或出线位置待核，未占用主板插座' }),
      })
    }
  }
  const priority = { cpu: 0, pump: 1, chassis: 2 }
  return groupSlides(groupFactory(inputs)).sort(
    (a, b) => priority[a.usage] - priority[b.usage] || String(a.slot).localeCompare(String(b.slot)),
  )
}

// The measured four-position female has its row of contacts 0.36 mm
// towards the guide from the centre of the housing. Axes point OUT of
// both endpoints, including rear motherboard connectors.
function mating(port, lead) {
  const { seat, axis, up } = port
  const dimensions = lead.plug?.size
  const [w, h, depth] =
    xyz(dimensions) && dimensions.every(positive) ? dimensions : [lead.pins === 3 ? 8.26 : 10.8, 5.822, 12.7]
  const offset = lead.plug?.opening?.[1]
  const at = seat.clone().addScaledVector(up, -(Number.isFinite(offset) ? offset : 0.36))
  // A keyed DC plug uses the first three pins of a four-way header.
  if (lead.pins === 3 && port.pins !== 3) at.addScaledVector(up.clone().cross(axis), -1.27)
  return {
    tip: at.clone().addScaledVector(axis, depth),
    plug: { at: at.toArray(), axis: axis.toArray(), up: up.toArray(), depth, size: [w, h] },
  }
}

function request(input, ports, number) {
  const { lead, owner, slot, usage, slots, source, ledAmps, location, device } = input
  const dc = lead.pins === 3
  const amps =
    Math.max(...[lead.amps, lead.ratedAmps, lead.labelAmps, lead.startingCurrent].filter(positive), 0) || null
  const native = positive(lead.wireLength) ? lead.wireLength : null
  const tolerance = lead.extensionJoint?.tolerance ?? 0
  const extension =
    native && positive(lead.extensionLength)
      ? lead.extensionLength - (positive(tolerance) ? tolerance : 0)
      : 0
  const budget = native ? native + extension : ([lead.length, lead.lead].find(positive) ?? null)
  const base = {
    kind: 'wire',
    family: SignalPlug.PWM,
    cores: input.control && [2, 3].includes(lead.cores) ? lead.cores : dc ? 3 : 4,
    fixed: leadRoot(lead),
    owner,
    slot,
    slots,
    usage,
    amps,
    location,
    device,
    ratingSource: lead.ratingSource || source,
    labelSource: lead.labelSource,
    ratedAmps: lead.ratedAmps ?? null,
    startingCurrent: lead.startingCurrent ?? null,
    ledAmps,
    ampBasis:
      positive(lead.startingCurrent) && lead.startingCurrent === amps
        ? 'start'
        : lead.ampBasis || (lead.ratedAmps ? 'rated' : undefined),
    source,
    datumGrade: lead.exitGrade || 'inferred',
    budget,
    nativeLength: extension ? native : null,
    referenceEndpoints: lead.referenceEndpoints ?? null,
    hideWhenRouted: lead.hideWhenRouted,
  }
  const title = input.control
    ? input.location
    : input.problem && owner === 'chassis'
      ? '原装风扇'
      : (dc ? 'DC ' : 'PWM ') + number + (slots?.length > 1 ? ' × ' + slots.length : '')
  const fail = (unavailable, unassessed = true) => ({
    options: [],
    failure: {
      ...base,
      id: title + ' · ' + (location || '风扇'),
      unavailable,
      unassessed,
      note: lead.note,
    },
  })
  if (input.problem) return fail(input.problem)
  if (lead.extensionJoint != null) {
    const size = lead.extensionJoint.size
    if (
      (tolerance !== 0 && !positive(tolerance)) ||
      !Array.isArray(size) ||
      size.length !== 3 ||
      !size.every(positive) ||
      size[2] >= extension
    )
      return fail('延长线接头尺寸或线长无效，请核对插合尺寸和延长线长度')
  }
  if (!input.at || !input.axis?.lengthSq()) return fail('缺少风扇出线口坐标或方向，需核对线束')
  if (
    (lead.plug?.type != null && !SignalPlug.is(lead.plug.type, dc ? SignalPlug.DC_FAN : SignalPlug.PWM)) ||
    (lead.pins != null && !dc && lead.pins !== 4) ||
    (lead.pitch != null && lead.pitch !== 2.54) ||
    (lead.volts != null && lead.volts !== 12)
  )
    return fail('接口规格与 12 V 风扇排针不符，请核对转接方式')
  const order = FanHeaderUse.is(usage, FanHeaderUse.CPU)
    ? [FanHeaderUse.CPU, FanHeaderUse.CPU_OPT, FanHeaderUse.CHASSIS]
    : FanHeaderUse.is(usage, FanHeaderUse.PUMP)
      ? [FanHeaderUse.PUMP]
      : FanHeaderUse.has([FanHeaderUse.CHASSIS, FanHeaderUse.RADIATOR], usage)
        ? [FanHeaderUse.CHASSIS, FanHeaderUse.FULL_SPEED]
        : []
  // A pump-only header stays reserved. A confirmed dual-use header may
  // accept a chassis fan after pumps have had first pick of their ports.
  const hybrid = (p) =>
    FanHeaderUse.is(usage, FanHeaderUse.CHASSIS) &&
    FanHeaderUse.is(p.usage, FanHeaderUse.PUMP) &&
    p.acceptsFan === true
  const candidates = ports.filter(
    (p) => (FanHeaderUse.has(order, p.usage) || hybrid(p)) && (p.pins !== 3 || dc) && (!p.pwmTach || !dc),
  )
  const allowed = candidates.filter(
    (p) => (p.volts == null || p.volts === 12) && (p.pitch == null || p.pitch === 2.54),
  )
  const options = allowed
    .filter((p) => amps == null || p.amps == null || amps <= p.amps)
    .map((p) => {
      const fit = mating(p, lead)
      const span = input.outlets
        ? Math.min(...input.outlets.map((o) => vec(o.from).distanceTo(fit.tip)))
        : input.control
          ? input.at
              .clone()
              .addScaledVector(input.axis, lead.fromStraight ?? 4)
              .distanceTo(fit.tip.clone().addScaledVector(p.axis, lead.toStraight ?? 5)) +
            (lead.fromStraight ?? 4) +
            (lead.toStraight ?? 5)
          : input.at.distanceTo(fit.tip)
      // A case-supplied extension replaces the accessory lead. It is never
      // added a second time or borrowed from another occupied output.
      const available = native && p.hub && p.extensionLength != null ? native + p.extensionLength : budget
      // Reserve the captive arm and housing before solving the free span.
      const fixed = base.fixed?.reduce(
        (sum, pt, i, list) => (i ? sum + vec(pt).distanceTo(vec(list[i - 1])) : 0),
        0,
      )
      const local = available && fixed ? Math.max(0.001, available - fixed - fit.plug.depth) : available
      const preferred = p.hub && p.slots.some((k) => (slots || [slot]).includes(k))
      return {
        p,
        fit,
        span,
        budget: local,
        priority: p.pwmTach
          ? -1
          : p.hub
            ? preferred && (!dc || p.pins === 3)
              ? 0
              : dc && p.pins !== 3
                ? 2.5
                : p.slots.length
                  ? 2
                  : 1
            : hybrid(p)
              ? 4
              : 3,
        short: local != null && span > local,
      }
    })
    .sort(
      (a, b) =>
        a.short - b.short ||
        a.priority - b.priority ||
        order.indexOf(a.p.usage) - order.indexOf(b.p.usage) ||
        a.span - b.span,
    )
  if (!options.length) {
    if (allowed.length) return fail('风扇负载 ' + amps + ' A 超出可用插座额定电流，请核对独立供电', false)
    if (candidates.length) return fail('可用插座电压或针距不符，请核对接口')
    return fail(
      FanHeaderUse.is(usage, FanHeaderUse.PUMP)
        ? '没有可用的水泵接口，请核对水泵供电'
        : '没有空闲的对应风扇插座，请核对分线器、测速支路与总电流',
    )
  }
  return { input, title, base, options, fail }
}

// Prefer the nearest free compatible header of the correct role. If a
// higher-current fan has only one compatible port, try to move another
// lead before declaring the header bank full. No branches are invented.
function match(requests) {
  const occupied = new Map()
  function connect(row, seen) {
    const possible = row.options.filter((o) => !o.short && !seen.has(o.p.id))
    let option = possible.find((o) => !occupied.has(o.p.id))
    if (!option)
      option = possible.find((o) => {
        const old = occupied.get(o.p.id)
        if (seen.has(o.p.id) || !FanHeaderUse.same(old.input.usage, row.input.usage)) return false
        seen.add(o.p.id)
        return connect(old, seen)
      })
    if (!option) return false
    row.match = option
    occupied.set(option.p.id, row)
    return true
  }
  for (const row of requests) connect(row, new Set())
  // Once both sockets are in use, do not cross the whole board twice
  // simply because the front fan was enumerated before the rear one.
  for (const [i, a] of requests.entries()) {
    if (!a.match || a.match.p.hub) continue
    const hybridPair = a.match.p.acceptsFan && FanHeaderUse.is(a.input.usage, FanHeaderUse.CHASSIS)
    const radiator = a.input.owner === 'cooler' && a.input.slot?.startsWith('cooler/rad-')
    if (!hybridPair && !radiator) continue
    for (const [j, b] of requests.entries()) {
      if (i === j || !b.match || b.match.p.hub || b.input.usage !== a.input.usage) continue
      if (radiator && !b.input.slot?.startsWith('cooler/rad-')) continue
      const x = a.options.find((o) => o.p === b.match.p && !o.short)
      const y = b.options.find((o) => o.p === a.match.p && !o.short)
      if (!x || !y || x.span + y.span >= a.match.span + b.match.span) continue
      a.match = x
      b.match = y
      break
    }
  }
  // Preserve a known-short lead as a length failure, without reserving
  // a socket that a different reachable lead needs.
  for (const row of requests)
    if (!row.match) {
      row.match = row.options.find((o) => !occupied.has(o.p.id))
      if (row.match) occupied.set(row.match.p.id, row)
    }
}

function line(row, config) {
  if (row.failure) return row.failure
  if (!row.match) return row.fail('没有空闲的对应风扇插座，请核对分线器、测速支路与总电流').failure
  const { base, input, title } = row
  const { lead, usage } = input
  const { amps } = base
  const { p, fit, span, budget } = row.match
  const radius = positive(lead.radius) ? lead.radius : 1.9
  const notes = [p.hub && Number.isFinite(p.extensionLength) ? undefined : lead.note]
  if (p.hub)
    notes.push(
      '由 ' +
        p.hub +
        ' 的 SATA 口独立供电。' +
        (p.extensionLength
          ? '该口预接 ' + p.extensionLength + ' mm 延长线。'
          : p.extensionLength === 0
            ? '该口直连。'
            : ''),
    )
  if (row.hubNote) notes.push(row.hubNote)
  if (lead.pins === 3 && !p.hub) notes.push('三针风扇接入主板，请确认支持 DC 电压调速。')
  if (p.sharedControl) notes.push('同组共用调速信号，各插座分别核算负载。')
  if (!budget) notes.push('线长待核，路径仅供量取所需长度。')
  if (!input.control && (amps == null || p.amps == null)) notes.push('风扇或插座的额定电流待核。')
  if (FanHeaderUse.is(p.usage, FanHeaderUse.FULL_SPEED)) notes.push('此接口默认全速，需核对调速设置。')
  if (
    p.acceptsFan &&
    FanHeaderUse.is(usage, FanHeaderUse.CHASSIS) &&
    FanHeaderUse.is(p.usage, FanHeaderUse.PUMP)
  )
    notes.push('使用支持风扇的空闲水泵插座，请核对风扇调速模式。')
  if (FanHeaderUse.is(usage, FanHeaderUse.CPU) && FanHeaderUse.is(p.usage, FanHeaderUse.CHASSIS))
    notes.push('借用机箱风扇口，须核对温控来源及 CPU 风扇监测。')
  const from = input.at.clone().addScaledVector(input.axis, input.fixedOverlap || 0)
  const accessory = lead.extensionJoint && !(p.hub && p.extensionLength != null)
  // A short captive tail determines the plug location. The joined shell
  // consumes the beginning of the reach budget, never extra free length.
  const fixedJoint = accessory
    ? {
        label: 'PWM 延长线接头',
        atRoot: true,
        size: lead.extensionJoint.size,
        before: lead.wireLength,
        after: lead.extensionLength - (lead.extensionJoint.tolerance ?? 0),
      }
    : null
  return {
    ...base,
    id: title + ' · ' + p.id,
    hub: p.hub || input.control,
    ...(p.hub ? { hubTach: !!p.tach, hubPins: p.pins ?? 4 } : {}),
    ...(input.factory && p.factory?.slot === input.slot ? { factoryHarness: p.factory } : {}),
    control: !!input.control,
    header: p.id,
    budget,
    nativeLength: p.hub ? (budget > lead.wireLength ? lead.wireLength : null) : base.nativeLength,
    ...(fixedJoint ? { joint: fixedJoint } : {}),
    ...(p.hub && p.extensionLength > 0 && positive(lead.wireLength)
      ? {
          joint: {
            label: 'PWM 延长线接头',
            size: [11.6, 7.2, 24],
            before: lead.wireLength,
            after: p.extensionLength,
          },
        }
      : {}),
    headerAmps: p.amps ?? null,
    trialTurn: input.trialTurn,
    headerSource: p.source,
    sharedControl: p.sharedControl,
    defaultSpeed: p.defaultSpeed,
    note: notes.filter(Boolean).join(''),
    radius,
    length: budget ?? span * 2.1 + Math.max(140, radius * 24),
    lengthMode: 'maximum',
    overall: null,
    minBendRadius: lead.minBendRadius,
    maxBendDegPer10: config.wireBend ?? lead.maxBendDegPer10,
    bendGrade: config.wireBend ? 'manual' : lead.bendGrade,
    exit: input.at.toArray(),
    ...(input.module ? { module: input.module, outlets: input.outlets } : {}),
    from: from.toArray(),
    fromAxis: input.axis.toArray(),
    ...(input.boot ? { boot: input.boot } : {}),
    ...(input.fromOwner ? { fromOwner: input.fromOwner } : {}),
    fromStraight: (lead.fromStraight ?? 4) + (fixedJoint ? fixedJoint.before + fixedJoint.size[2] : 0),
    to: fit.tip.toArray(),
    toAxis: p.axis.toArray(),
    toStraight: lead.toStraight ?? 5,
    looseTail: lead.toStraight == null && !input.boot,
    ...(input.rim && !input.module && !input.boot ? { rim: input.rim } : {}),
    termination: lead.pins === 3 ? SignalPlug.DC_FAN : SignalPlug.PWM,
    plugs: [fit.plug],
  }
}

// Pass boardHeaders(layout, result.v.board, 'pwm') after placement. No
// collision volumes are discarded and unknown lengths have a null budget.
export function fanLeadLines(result, layout, assets = {}, config = {}, headers = []) {
  const ports = portsFor(result, layout, assets, headers)
  const inputs = installed(result, layout, config)
  for (const p of layout.plan?.aic ?? []) {
    const lead = p.info?.fanLead
    if (!lead || !p.rot || !p.datum || !p.center || result.unplaced?.has('aic')) continue
    const at = xyz(lead.at) ? vec(lead.at).sub(p.datum).applyQuaternion(p.rot).add(p.center) : undefined
    const axis = xyz(lead.exitAxis) ? vec(lead.exitAxis).applyQuaternion(p.rot).normalize() : undefined
    inputs.push({
      owner: 'aic',
      slot: p.slot,
      usage: 'chassis',
      location: '扩展卡 · ' + p.location,
      device: p.assetKey,
      lead,
      source: lead.source,
      at,
      axis,
    })
  }
  const hub = !result.unplaced?.has('chassis') && result.v.chassis?.fanHub
  const bank = []
  if (hub)
    for (const port of hub.ports || []) {
      if (![port.at, port.axis, port.up].every(xyz)) continue
      const axis = vec(port.axis).normalize(),
        up = vec(port.up).normalize()
      if (!axis.lengthSq() || !up.lengthSq() || Math.abs(up.dot(axis)) > 0.001) continue
      bank.push({
        ...port,
        slots: port.slots || [],
        axis,
        up,
        seat: vec(port.at),
        id: hub.label + ' ' + port.label,
        source: hub.source,
        usage: 'chassis',
        sharedControl: hub.label,
        hub: hub.label,
        pwmTach: !!(port.tach && hub.requiresPwmTach),
      })
    }
  if (!bank.length) {
    const requests = inputs.map((input, i) => request(input, ports, i + 1))
    match(requests)
    return requests.map((row) => line(row, config))
  }

  // Give each recommended socket one first refusal. Accessories on different
  // fan rails must not steal a factory cable merely because they sort earlier.
  const prewired = (input) => input.factory && bank.find((p) => p.factory?.slot === input.slot)
  const priority = (input) =>
    prewired(input)
      ? 0.5
      : !FanHeaderUse.is(input.usage, FanHeaderUse.CHASSIS)
        ? 0
        : bank.some((p) => p.slots.some((id) => (input.slots || [input.slot]).includes(id)))
          ? 1
          : 2
  const ordered = inputs
    .map((input, i) => ({ input, n: i + 1 }))
    .sort((a, b) => priority(a.input) - priority(b.input))
  const skipHub = new Set()
  const choose = (control) => {
    const requests = ordered.map(({ input, n }) => {
      const assigned = !skipHub.has(input) && prewired(input)
      const targets = assigned
        ? [assigned]
        : FanHeaderUse.is(input.usage, FanHeaderUse.CHASSIS) && !skipHub.has(input)
          ? [...bank, ...ports]
          : ports
      const row = request(input, targets, n)
      if (skipHub.has(input) && !row.options.length)
        return {
          options: [],
          failure: {
            ...row.failure,
            unavailable: hub.label + ' 合计负载超限，且无可用主板插座',
            unassessed: false,
          },
        }
      return row
    })
    if (control && xyz(hub.control?.at) && xyz(hub.control?.axis)) {
      const lead = {
        wireLength: hub.control.length,
        cores: hub.control.cores,
        at: hub.control.at,
        fixed: hub.control.fixed,
        exitGrade: 'inferred',
        note: '该线传递 PWM 调速和转速反馈。风扇电流由集线器的 SATA 供电口承担。',
      }
      const signal = request(
        {
          lead,
          control: hub.label,
          usage: 'chassis',
          slot: 'hub/' + hub.id,
          owner: 'chassis',
          location: hub.label + ' 调速回线',
          device: hub.label,
          at: vec(hub.control.at),
          axis: vec(hub.control.axis).normalize(),
          source: hub.source,
        },
        ports,
        0,
      )
      const i = requests.findIndex((r) => FanHeaderUse.is(r.input?.usage, FanHeaderUse.CHASSIS))
      requests.splice(i === -1 ? requests.length : i, 0, signal)
    }
    match(requests)
    return requests
  }
  const attached = (rows) => rows.filter((r) => r.match?.p.hub)
  let rows = choose(false)
  if (attached(rows).length) rows = choose(true)
  for (let attempt = 0; attempt <= ordered.length; attempt++) {
    const fans = attached(rows)
    if (!fans.length) break
    if (bank.some((p) => p.tach) && !fans.some((row) => row.match.p.tach)) {
      const alternate = fans
        .filter((row) => !prewired(row.input))
        .flatMap((row) => row.options.filter((o) => o.p.tach && !o.short).map((option) => ({ row, option })))
        .sort((a, b) => a.option.span - b.option.span)[0]
      if (alternate) alternate.row.match = alternate.option
    }
    const sum = round(fans.reduce((n, r) => n + (r.base.amps || 0), 0))
    const loadWatts = round(sum * 12)
    const watts = positive(hub.maxOutputWatts)
    if ((!positive(hub.ratedAmps) || sum <= hub.ratedAmps) && (!watts || loadWatts <= hub.maxOutputWatts)) {
      const note =
        (bank.some((p) => p.tach) && !fans.some((row) => row.match.p.tach)
          ? hub.requiresPwmTach
            ? '四针测速口需接 PWM 风扇，当前无法回传转速，联动调速待核。'
            : '测速口空置，无法回传转速。'
          : '') +
        '集线器合计' +
        (fans.some((r) => r.base.amps == null)
          ? '已知负载 ' + sum + ' A，部分风扇电流待核'
          : ' ' + sum + ' A') +
        (watts
          ? '，按 12 V 计算输出 ' + loadWatts + ' / ' + hub.maxOutputWatts + ' W。'
          : positive(hub.ratedAmps)
            ? '，SATA 供电总上限 ' + hub.ratedAmps + ' A。'
            : '，总上限待核。')
      for (const row of rows) if (row.match?.p.hub || row.input?.control) row.hubNote = note
      break
    }
    // Reassign an unmatched accessory to a real motherboard header first.
    // If none can carry it, a separate failure remains in the route ledger.
    const cannotFit = (r) =>
      Number(
        (positive(hub.ratedAmps) && r.base.amps > hub.ratedAmps) ||
          (watts && round(r.base.amps * 12) > hub.maxOutputWatts),
      )
    const remove = fans
      .filter((r) => r.base.amps > 0)
      .sort(
        (a, b) =>
          cannotFit(b) - cannotFit(a) ||
          Number(!!prewired(a.input)) - Number(!!prewired(b.input)) ||
          Number(b.options.some((o) => !o.p.hub && !o.short)) -
            Number(a.options.some((o) => !o.p.hub && !o.short)) ||
          b.match.priority - a.match.priority ||
          b.base.amps - a.base.amps,
      )[0]
    skipHub.add(remove.input)
    rows = choose(true)
  }
  if (!attached(rows).length) rows = choose(false)
  return rows.map((row) => line(row, config))
}

// Installation and routing share the installed cooler solids. In V8
// 1.0.1 and 1.0.2 the four long screws and the saddle share one envelope. After
// removing the screws only the 3.262-mm saddle remains (front-saddle /
// rear-saddle in viewer.json). Restore the complete box for a rejected swap.
// Replace only the named broad-phase envelope. Every plate, arm and
// fitting keeps its own volume and its own endpoint permissions.
function installedVolumes(result, frame, zones) {
  const model = result.v?.cooler,
    data = model?.cableVolumes
  if (!mounted(frame) || data?.version !== 1 || !data.zone || !Array.isArray(data.fixed)) return zones
  const module = result.fit.insert?.id || result.fit.case?.coolerInsert || model.modules?.default
  const lid = module ? data.modules?.[module] : []
  if (!Array.isArray(lid) || !data.fixed.length || data.fixed.length + lid.length > 256) return zones
  const matrix = new Matrix4().makeRotationFromQuaternion(frame.rot).setPosition(frame.center)
  const solids = []
  for (const zone of [...data.fixed, ...lid]) {
    if (!xyz(zone?.min) || !xyz(zone.max) || zone.min.some((x, i) => x >= zone.max[i])) return zones
    const box = new Box3(vec(zone.min), vec(zone.max)).applyMatrix4(matrix)
    const lead = model.loopLeads?.fixed?.find((p) => {
      if (!xyz(p?.at) || !xyz(p.axis) || (p.only && p.only !== module)) return false
      return (
        p.at.every((x, i) => x >= zone.min[i] - 0.002 && x <= zone.max[i] + 0.002) &&
        p.axis.some(
          (a, i) => Math.abs(a) > 0.99999 && Math.abs(p.at[i] - (a > 0 ? zone.max[i] : zone.min[i])) < 0.002,
        )
      )
    })
    solids.push({
      id: zone.id,
      label: zone.label || '散热器',
      min: box.min.toArray(),
      max: box.max.toArray(),
      ...(lead ? { port: 'cooler-lead/' + lead.id } : {}),
    })
  }
  // Replace the same accessory's coarse collision box together with the
  // pump. Leaving it behind would block its own registered cable exit.
  if (!zones.some((z) => z.id === data.zone)) return zones
  const covers = result.fit.insert?.zones
  const replaced = new Set(lid.length && Array.isArray(covers) ? covers.map((z) => z?.id) : [])
  return zones.flatMap((z) => (z.id === data.zone ? solids : replaced.has(z.id) ? [] : [z]))
}

// At a molded outlet the last short pieces of captive conductor end
// inside the round lead. Mark only measured, fan-owned seam volumes.
// The surrounding frame, clip and rotor keep their full collision boxes.
function fanSeams(model, layout) {
  const exits = new Map()
  for (const lead of model?.fanLeads || []) {
    const id = lead.registeredFanSite || lead.id
    if (
      !Array.isArray(lead.outletZones) ||
      !lead.outletZones.length ||
      !Array.isArray(lead.fixed) ||
      !xyz(lead.fixed.at(-1)) ||
      !xyz(lead.origin) ||
      !positive(lead.strainRadius) ||
      vec(lead.fixed.at(-1)).distanceTo(vec(lead.origin)) > 0.01 ||
      layout.swaps?.some((u) => u.owner === 'cooler' && !u.reason && u.site.id === id)
    )
      continue
    const site = model.fanSites?.find((s) => s.id === id)
    if (!Array.isArray(site?.fanZones)) continue
    for (const zone of lead.outletZones)
      if (typeof zone === 'string' && site.fanZones.includes(zone)) exits.set(zone, 'cooler/' + id)
  }
  return exits
}
export function coolerCableZones(result, layout) {
  const frame = layout.plan.cooler?.[0]
  const volumes = installedVolumes(result, frame, result.fit.case?.coolerZones || [])
  const exits = fanSeams(result.v?.cooler, layout)
  const zones = exits.size
    ? volumes.map((v) => (exits.has(v.id) ? { ...v, fanSeam: exits.get(v.id) } : v))
    : volumes
  if (
    !mounted(frame) ||
    !layout.swaps?.length ||
    !saddleDrawings.has(result.rows.cooler?.product?.assembly?.hash)
  )
    return zones
  return zones.map((zone) => {
    const change = layout.swaps.find(
      (u) =>
        u.owner === 'cooler' &&
        !u.reason &&
        !u.off &&
        zone.id === u.site.id + '-carrier' &&
        u.site.screws?.length &&
        u.site.screws.every((id) => u.hide.includes(id)),
    )
    if (!change) return zone
    const at = world(
      change.site.into.map((n, i) => change.site.at[i] - n * 1.629),
      frame,
    )
    const normal = direction(change.site.into, frame)
    const i = normal.toArray().findIndex((d) => Math.abs(d) > 0.999999)
    if (i < 0 || Math.abs(zone.max[i] - zone.min[i] - 29.25) > 0.005) return zone
    const min = [...zone.min],
      max = [...zone.max]
    min[i] = at.getComponent(i) - 1.631
    max[i] = at.getComponent(i) + 1.631
    if (min[i] < zone.min[i] - 0.001 || max[i] > zone.max[i] + 0.001) return zone
    return { ...zone, min, max }
  })
}

// Two close, opposed fittings often face a plate or bridge. Run under
// the fan toward its free edge, then rise sideways above the bridge.
// These are candidates only. The caller fillets, collision-checks and
// packs them exactly like every other line; no solid is exempted.
export function fanApproaches(spec, collect, deep) {
  const { av, bv, ta, tb, minR: r } = spec
  if (ta.dot(tb) > -0.9999) return
  const span = bv.clone().sub(av)
  for (const axis of [new V(1, 0, 0), new V(0, 1, 0), new V(0, 0, 1)]) {
    if (Math.abs(axis.dot(ta)) > 0.0001) continue
    const advance = span.dot(axis)
    if (Math.abs(advance) < 3 * r) continue
    axis.multiplyScalar(advance)
    for (const fraction of deep ? [0.93, 0.8, 1.09, 0.66] : [0.93, 0.8]) {
      for (const lift of deep ? [0.75, 1.15, 0, 1.7] : [0.75, 1.15]) {
        const left = av.clone().addScaledVector(ta, r * 1.01)
        const flat = left.clone().addScaledVector(axis, fraction * 0.58)
        const rise = left
          .clone()
          .addScaledVector(axis, fraction)
          .addScaledVector(tb, r * lift)
        for (const end of deep ? [2, 3, 1.4, 4] : [2, 3]) {
          const right = bv.clone().addScaledVector(tb, r * end)
          collect([av, left, flat, rise, right, bv])
        }
      }
    }
  }
}
