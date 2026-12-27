import { compactPlugDepth } from './compact-routes.js'
import { fastenerBounds } from './fasteners.js'
import { chassisCircuits } from './chassis-leads.js'
import { expansionLeads } from './card-leads.js'
import { gpuPlug, gpuPlugSize } from './gpu-plug.js'
import { coolerCableZones, fanLeadLines } from './fan-leads.js'
import { traySpace } from './tray-routes.js'
import { storageHidden } from './storage.js'
import { carrierBox } from './optical.js'
// The assembly solver sees only real mounting frames, end fittings and
// stationary envelopes. All coordinates passed to it are world millimetres.
import { Vector3 as V, Matrix4, Quaternion, Box3 } from 'three'
import { casePatterns } from './route-patterns.js'
import { parkedHardware } from './case-fit.js'
import { caseMatrices } from './placement.js'
import { portBounds, replacedFans } from './liquid.js'

const xyz = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
const v = (p) => new V(...p)
const box = (center, size, label) => ({
  label,
  min: center.map((a, i) => a - size[i] / 2),
  max: center.map((a, i) => a + size[i] / 2),
})
function extent(size, q) {
  const x = new V(size[0], 0, 0).applyQuaternion(q),
    y = new V(0, size[1], 0).applyQuaternion(q),
    z = new V(0, 0, size[2]).applyQuaternion(q)
  return ['x', 'y', 'z'].map((i) => Math.abs(x[i]) + Math.abs(y[i]) + Math.abs(z[i]))
}
function localPorts(data) {
  return data?.components?.filter((c) => xyz(c.center) && xyz(c.size) && c.size.every((q) => q > 0)) || []
}

// Graphics card bounds use the insertion tip. A rotated rear slot,
// riser or shifted lock therefore moves every local section together.
// Remote radiators and their flexible runs have their own transforms.
export function gpuCableBounds(info, pose, hasCollars = false) {
  const data = info?.cableBounds,
    tip = info?.edge?.tip
  if (
    data?.version !== 1 ||
    data.frame?.base !== 'edge.tip' ||
    !xyz(tip) ||
    !xyz(data.frame.tip) ||
    data.frame.tip.some((v, i) => Math.abs(v - tip[i]) > 0.001) ||
    !Array.isArray(data.boxes) ||
    !data.boxes.length ||
    data.boxes.length > 128 ||
    !pose?.center ||
    !pose?.rot
  )
    return
  const ref = xyz(pose.loopDatum) ? pose.loopDatum : pose.datum?.toArray()
  if (!xyz(ref)) return
  const origin = v(tip).sub(v(ref)).applyQuaternion(pose.rot).add(pose.center)
  const out = []
  for (const b of data.boxes) {
    if (!xyz(b?.min) || !xyz(b.max) || b.max.some((q, i) => q <= b.min[i])) return
    if (hasCollars && String(b.owner).startsWith('card-port-')) continue
    const center = v(b.min).lerp(v(b.max), 0.5).applyQuaternion(pose.rot).add(origin)
    const size = extent(
      b.max.map((q, i) => q - b.min[i]),
      pose.rot,
    )
    out.push(box(center.toArray(), size, '显卡'))
  }
  if (out.length) return out
}

export function routingSpace(result, layout, assets = {}, exclude) {
  const { v: info, fit, unplaced } = result,
    c = fit.case,
    h = info.chassis
  const obstacles = []
  const add = (b, label) => {
    if (b && xyz(b.min) && xyz(b.max))
      obstacles.push({
        min: b.min,
        max: b.max,
        label: label || b.label,
        ...(b.owner ? { owner: b.owner } : {}),
        ...(b.port ? { port: b.port } : {}),
      })
  }
  const size = h?.size
  const bounds = xyz(size) ? box(xyz(h?.center) ? h.center : [0, 0, 0], size) : null
  if (bounds && h?.sideInnerZ) {
    if (Number.isFinite(h.sideInnerZ.positive)) bounds.max[2] = h.sideInnerZ.positive
    if (Number.isFinite(h.sideInnerZ.negative)) bounds.min[2] = h.sideInnerZ.negative
  }
  const space = { obstacles, bounds }
  if (!c) return space
  if (exclude !== 'gpu' && !unplaced.has('gpu')) {
    const sections = gpuCableBounds(info.gpu, layout.plan?.gpu?.[0], !!c.gpuLoop?.ports?.length)
    if (sections) obstacles.push(...sections)
    else add(c.gpu, '显卡')
  }
  if (!unplaced.has('gpu') && c.gpuLoop) {
    obstacles.push(...fastenerBounds(c.gpuLoop.fixture))
    for (const s of c.gpuLoop.solids) add(s, '显卡' + s.label)
    for (const p of c.gpuLoop.ports) for (const z of p.collar) obstacles.push(z)
    for (const h of waterLines(result, layout, {}, 'gpu')) {
      obstacles.push(...portBounds(h.from, h.fromAxis, h.inletCollar, h.fromOwner, '显卡水管压环'))
    }
  }
  if (!unplaced.has('psu')) add(c.psu?.box, '电源')
  if (!unplaced.has('fan')) for (const f of c.fans) add(f.box, f.label)
  if (!unplaced.has('cooler')) {
    obstacles.push(...fastenerBounds(c.loop?.fixture))
    for (const s of c.loop?.solids || []) add(s)
    for (const p of c.loop?.ports || []) for (const z of p.collar || []) obstacles.push(z)
    if (c.coolerZones?.length) {
      const collars = c.loop ? waterLines(result, layout, {}) : []
      for (const z of coolerCableZones(result, layout)) {
        if (z.id?.startsWith('port-') && c.loop) {
          // The sleeve starts inside its own ferrule, never another run's.
          const end = collars.find(
            (h) =>
              h.from.every((v, i) => v >= z.min[i] - 0.02 && v <= z.max[i] + 0.02) &&
              h.fromAxis.some(
                (v, i) => Math.abs(v) > 0.999 && Math.abs(h.from[i] - (v > 0 ? z.max[i] : z.min[i])) < 0.02,
              ),
          )
          obstacles.push({ min: z.min, max: z.max, label: z.label, port: end?.fromOwner })
        } else add(z)
      }
    } else add(c.cooler, '散热器')
  }
  for (const disk of fit.storage?.units || []) {
    const seat = disk.place
    if (!seat || !disk.dimensions || unplaced.has('chassis')) continue
    const n = v(seat.normal),
      x = v(seat.along),
      y = n.clone().cross(x)
    const size = seat.at.map((_, i) =>
      [x, y, n].reduce((total, t, j) => total + Math.abs(t.getComponent(i)) * disk.dimensions[j], 0),
    )
    add(
      box(
        v(seat.at)
          .addScaledVector(n, disk.dimensions[2] * 0.5)
          .toArray(),
        size,
        '硬盘 · ' + disk.label,
      ),
    )
  }
  for (const card of layout.plan?.aic || []) {
    const transform = new Matrix4()
      .makeRotationFromQuaternion(card.rot)
      .setPosition(card.center)
      .multiply(new Matrix4().makeTranslation(...card.datum.clone().negate().toArray()))
    for (const p of [...(card.info.keepouts || []), ...(card.bracket ? [card.bracket] : [])]) {
      if (!xyz(p.min) || !xyz(p.max) || card.hide?.includes(p.id) || p.kind === 'intake') continue
      const b = new Box3(v(p.min), v(p.max)).applyMatrix4(transform)
      add(
        { min: b.min.toArray(), max: b.max.toArray(), owner: 'aic/' + card.slot + '/' + p.id },
        '扩展卡 · ' + p.label,
      )
    }
  }
  // An empty backplane still occupies its whole housing. The front datum
  // is not necessarily the GLB centre (e.g. protruding tray latches).
  for (const p of layout?.plan?.bay || []) {
    const rack = fit.storage?.adapters.find((a) => a.key === p.slot)
    if (!rack?.place || rack.reason) continue
    add(carrierBox(rack.spec, rack.place), '光驱扩展 · ' + rack.label)
  }
  const removed = new Set([...replacedFans(h, fit, unplaced), ...storageHidden(fit)])
  for (const seat of h?.mounts?.fans || []) {
    if (!seat.installed?.length || !seat.installedThickness || seat.installed.some((id) => removed.has(id)))
      continue
    const t = seat.installedThickness
    add(
      box(
        seat.at.map((x, i) => x + t * 0.5 * seat.into[i]),
        seat.into.map((x) => (Math.abs(x) > 0.99 ? t : seat.size)),
        seat.label,
      ),
    )
  }
  if (Array.isArray(h?.keepouts) || h?.routing) {
    const moves = caseMatrices(c, unplaced)
    const hidden = parkedHardware(h, c.powerMount, !!layout?.plan.psu)
    for (const id of layout?.riserParts || []) hidden.add(id)
    if (!unplaced.has('board')) for (const id of c.posts?.hidden || []) hidden.add(id)
    if (c.removeSideBracket && !unplaced.has('cooler')) for (const k of h.groups.sideBracket) hidden.add(k)
    if (h.routing && !layout?.freeRoute) {
      for (const id of removed) hidden.add(id)
      space.tray = traySpace(h.routing, moves, hidden, layout.center)
      space.patterns = casePatterns(h.routing, c, moves, hidden)
    }
    for (const base of (Array.isArray(h.keepouts) ? h.keepouts : []).slice(0, 512)) {
      if (!base || !xyz(base.min) || !xyz(base.max) || hidden.has(base.owner) || removed.has(base.owner))
        continue
      const transform = moves.get(base.owner)
      if (!transform) {
        add(base)
        continue
      }
      const b = new Box3(v(base.min), v(base.max)).applyMatrix4(transform)
      add({ min: b.min.toArray(), max: b.max.toArray(), owner: base.owner }, base.label)
    }
  }
  const frame = layout?.b
  if (frame?.valid && !unplaced.has('board')) {
    const point = (coords) => frame.point(coords).add(layout.center).toArray()
    add(box([layout.center.x, layout.center.y, layout.center.z - 1], [frame.w, frame.h, 2], '主板'))
    for (const part of localPorts(assets.board?.data)) {
      if (
        layout.hidden.has(part.id) ||
        part.side === 'back' ||
        part.size[2] < 3 ||
        part.kind === 'cable' ||
        part.kind === 'cover'
      )
        continue
      if (/^(PCB|AM5|LGA\d+|SP\d+)$/i.test(part.id) || part.id === assets.board.profile?.targets?.cpu)
        continue
      if (part.size[0] > frame.w * 0.9 && part.size[1] > frame.h * 0.9) continue
      if (part.kind === 'accessory' || part.kind === 'tool' || part.fitHidden) continue
      const at = point(part.center),
        s = extent(part.size, frame.q)
      if (at[2] + s[2] * 0.5 <= layout.center.z + 1) continue
      const contours = assets.board?.data?.routingContours
      const tiles = contours?.version === 1 && contours.shapes?.[part.id]
      // Baked boxes are relative to the part centre, in right-handed GLB
      // millimetres. Discard the entire subdivision if a tile is malformed.
      if (
        Array.isArray(tiles) &&
        tiles.length > 0 &&
        tiles.length <= 16 &&
        tiles.every(
          (a) =>
            Array.isArray(a) &&
            a.length === 6 &&
            a.every(Number.isFinite) &&
            part.size.every(
              (length, i) =>
                a[i + 3] > a[i] && a[i] >= -length * 0.5 - 0.02 && a[i + 3] <= length * 0.5 + 0.02,
            ),
        )
      ) {
        for (const a of tiles) {
          const delta = a.slice(0, 3).map((x, i) => (x + a[i + 3]) / 2)
          const shape = a.slice(0, 3).map((x, i) => a[i + 3] - x)
          add(
            box(
              v(delta).applyQuaternion(frame.q).add(v(at)).toArray(),
              extent(shape, frame.q),
              part.label || part.id,
            ),
          )
        }
      } else add(box(at, s, part.label || part.id))
    }
    // A raised bridge occupies the space above the modules, including its
    // offset overhang. Leave the actual channel between the sticks open.
    if (!unplaced.has('memory')) for (const m of layout.plan?.memory || []) if (m.memoryBridge) add(m.box)
    for (const id of fit.dimm || []) {
      if (unplaced.has('memory') || !info.memory?.height) break
      const m = frame.memory(id)
      if (!m) continue
      const at = m.center.clone().add(layout.center)
      at.z += info.memory.height * 0.5
      add(
        box(
          at.toArray(),
          extent([info.memory.length || 133.35, info.memory.height, info.memory.thickness || 7], m.rot),
          id,
        ),
      )
    }
  }
  return space
}

export function waterLines(result, layout, config, role = 'cooler') {
  const r = result.v[role]?.radiator,
    p = layout?.plan[role]?.[0],
    gpu = role === 'gpu'
  const pose = gpu ? result.fit.case?.gpuLoop : result.fit.case?.loop
  const datum = gpu ? p?.loopDatum : result.v.cooler?.contact
  if (!p || !r || !pose || !xyz(datum) || result.unplaced?.has(role)) return []
  const at = (a) => v(a).sub(v(datum)).applyQuaternion(p.rot).add(p.center).toArray()
  return r.hoses.map((h, i) => ({
    ...h,
    ...pose.ports[i],
    bundle: r.hoses.length === 2 ? role + '-loop' : undefined,
    kind: gpu ? 'gpu-hose' : 'hose',
    family: gpu ? 'gpu-hose' : 'hose',
    from: at(h.from),
    fromAxis: v(h.fromAxis).applyQuaternion(p.rot).normalize().toArray(),
    maxBendDegPer10: config.hoseBend ?? h.maxBendDegPer10,
    bendGrade: config.hoseBend ? 'manual' : h.bendGrade,
  }))
}

function wire(family, id, source, dest, rule, angle) {
  const a = source.at.clone().addScaledVector(source.axis, source.depth)
  const b = dest.at.clone().addScaledVector(dest.axis, dest.depth)
  const span = a.distanceTo(b)
  // An unmeasured lead is a length enquiry, not a claim that a bundled
  // cable reaches the socket. Show the required run and the plug allowances.
  const overall = Number.isFinite(rule.overallLength) && rule.overallLength > 0 ? rule.overallLength : null
  const budget = overall
    ? Math.max(0, overall - source.depth - dest.depth)
    : Number.isFinite(rule.length) && rule.length > 0
      ? rule.length
      : null
  const length = budget ?? span * 2.1 + Math.max(140, rule.radius * 24)
  return {
    id,
    kind: 'wire',
    family,
    cores: { eps: 8, gpu: 16, pcie: 6 }[family],
    radius: rule.radius,
    length,
    lengthMode: 'maximum',
    budget,
    overall,
    source: rule.source,
    maxBendDegPer10: angle ?? rule.maxBendDegPer10,
    minBendRadius: rule.minBendRadius,
    bendGrade: angle ? 'manual' : rule.bendGrade,
    from: a.toArray(),
    to: b.toArray(),
    fromStraight: rule.fromStraight,
    toStraight: rule.toStraight,
    fromAxis: source.axis.toArray(),
    toAxis: dest.axis.toArray(),
    plugs: [source, dest]
      .filter((t) => t.plug)
      .map((t) => ({
        at: t.at.toArray(),
        axis: t.axis.toArray(),
        depth: t.depth,
        size: t.plug,
        up: t.up?.toArray(),
      })),
  }
}

// The fitted AC plug belongs to the chassis. The mating IEC inlet belongs
// to the PSU. Derive the rigid plug frame at the newly installed inlet;
// only the flexible sleeve is re-routed, never the connector solids.
function acFeed(psu, asset, frame, angle) {
  const ac = frame?.ac
  if (
    !ac ||
    ![ac.at, ac.axis, ac.plugAt, ac.plugAxis, ac.exit, ac.exitAxis, frame.across].every(xyz) ||
    typeof ac.plug !== 'string' ||
    !(ac.radius > 0)
  )
    return
  const data = asset.data
  const iec = localPorts(data).find(
    (p) =>
      p.kind === 'connector' && /\bC14\b/i.test(p.label || '') && p.center[0] > data.dimensions.width * 0.6,
  )
  if (!iec) return
  const [depth, width] = [data.dimensions.width, data.dimensions.height]
  const at = new V(iec.center[0] + (iec.size[0] - depth) * 0.5, width * 0.5 - iec.center[1], iec.center[2])
    .sub(asset.anchors.center)
    .applyQuaternion(psu.rot)
    .add(psu.center)
  const x = v(ac.plugAxis).negate(),
    y = v(frame.across).negate()
  if (Math.abs(x.dot(y)) > 1e-4) return
  const home = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(x, y, new V().crossVectors(x, y)),
  )
  const q = psu.rot.clone().multiply(home.invert())
  const move = new Matrix4()
    .makeRotationFromQuaternion(q)
    .setPosition(at.sub(v(ac.plugAt).applyQuaternion(q)))
  const dest = { at: v(ac.exit).applyMatrix4(move), axis: v(ac.exitAxis).applyQuaternion(q), depth: 0 }
  const source = { at: v(ac.at), axis: v(ac.axis), depth: 0 }
  const line = wire(
    'ac',
    'AC · 机内延长线',
    source,
    dest,
    {
      radius: ac.radius,
      length: ac.length,
      minBendRadius: ac.minBendRadius,
      fromStraight: ac.radius * 1.5,
      toStraight: ac.radius * 1.5,
    },
    angle,
  )
  return { ...line, terminal: { id: ac.plug, matrix: move.toArray() } }
}

function installedFeed(socket, seat, h) {
  if (!seat || !socket || !xyz(socket.out)) return
  let offset
  if (xyz(socket.offset) && socket.datum === seat.face) offset = v(socket.offset)
  else if (xyz(socket.offset) && socket.datum === 'peg' && seat.face === 'pegTip')
    offset = v(socket.offset).add(new V(0, 3.5, 0))
  else if (xyz(socket.at) && xyz(seat.loopDatum)) offset = v(socket.at).sub(v(seat.loopDatum))
  if (!offset) return
  const axis = v(socket.out).applyQuaternion(seat.rot)
  if (Math.abs(axis.length() - 1) > 0.001) return
  const at = offset.applyQuaternion(seat.rot).add(seat.center)
  const up = xyz(socket.up) ? v(socket.up).applyQuaternion(seat.rot) : undefined
  const distance =
    axis.z > 0.01 && Number.isFinite(h?.sideInnerZ?.positive)
      ? (h.sideInnerZ.positive - at.z) / axis.z
      : undefined
  return { at: at.toArray(), up, distance, end: at.clone().add(axis).toArray(), grade: socket.grade }
}

// A header can face the case wall, a board edge or the back of the tray.
// The registration uses PCB upper-left coordinates. Direction vectors must
// receive the same Y reflection as the origin, without any translation.
export function boardHeaders(layout, board, type) {
  const b = layout.b
  if (!b?.valid || !b.fixtureAt || !Array.isArray(board?.headers)) return []
  const direction = ([x, y, z]) => new V(x, -y, z).applyQuaternion(b.q).normalize()
  const headers = []
  for (const h of board.headers) {
    if (h.type !== type || layout.hidden.has(h.id) || ![h.at, h.out, h.up].every(xyz)) continue
    const at = b.fixtureAt(h.at).add(layout.center),
      axis = direction(h.out),
      up = direction(h.up)
    if (!axis.lengthSq() || !up.lengthSq() || Math.abs(axis.dot(up)) > 0.001) continue
    const rows = h.type === 'atx' || h.type === 'eps' ? 2 : 1
    const plug = rows === 2 ? [(4.2 * h.pins) / 2 + 0.6, 10] : [10.5, 5.1]
    headers.push({
      id: h.id,
      registered: true,
      at,
      axis,
      up,
      plug,
      depth: rows === 2 ? 16 : 9,
      pins: h.pins,
      amps: h.amps,
      ...(xyz(h.seat) ? { seat: b.fixtureAt(h.seat).add(layout.center) } : {}),
      usage: h.usage,
      sharedControl: h.sharedControl,
      defaultSpeed: h.defaultSpeed,
    })
  }
  return headers
}

export function powerLines(result, layout, assets, config) {
  const { v: info, fit } = result,
    c = fit.case
  const plan = layout.plan,
    lines = []
  if (!c) return lines
  const psu = plan.psu?.[0],
    g = installedFeed(info.gpu?.powerSocket, plan.gpu?.[0], info.chassis) || c.gpuFeed,
    power = info.psu,
    lead = power?.gpuLead
  // Mechanical port recognition for older packages. An unrecognised pair
  // must stay unattached. DC socket positions come from the assembled model;
  // these shape descriptors do not assert any modular pin compatibility.
  let sockets = { wire }
  const data = assets.psu?.data
  const size = data?.dimensions
  const board = localPorts(assets.board?.data).filter((p) => !layout.hidden.has(p.id) && p.side !== 'back')
  if (
    psu &&
    assets.psu?.anchors?.center &&
    size &&
    Number.isFinite(size.width) &&
    Number.isFinite(size.height)
  ) {
    const base = info.chassis?.mounts?.psu
    const frame =
      base?.ac && (!base.ac.mounts || base.ac.mounts.includes(c.powerMount?.id))
        ? { ...base, across: c.powerMount?.across ?? base.across }
        : undefined
    const ac = acFeed(psu, assets.psu, frame, config.wireBend)
    if (ac) lines.push(ac)
    const dc = localPorts(data).filter((p) => p.kind === 'connector' && p.center[0] < size.width * 0.3)
    const occupied = new Set()
    function outlet(part) {
      const axis = new V(-1, 0, 0).applyQuaternion(psu.rot)
      const p = new V(
        part.center[0] - 0.5 * (part.size[0] + size.width),
        0.5 * size.height - part.center[1],
        part.center[2],
      )
      const at = p.sub(assets.psu.anchors.center).applyQuaternion(psu.rot).add(psu.center)
      return {
        at,
        axis,
        depth: compactPlugDepth(part),
        plug: [part.size[1] * 0.94, part.size[2] * 0.88],
        up: new V(0, 0, 1).applyQuaternion(psu.rot),
      }
    }
    if (g && plan.gpu && fit.gpuCable?.demand === 1 && power?.gpu16Ports === 1) {
      const source = dc.find((t) => t.id === lead?.part || /12v(hpwr|[-_ ]?2x6)/i.test(t.label || t.name))
      if (source) {
        const dir = v(g.end).sub(v(g.at)).normalize()
        const dest = { at: v(g.at), axis: dir, depth: 25, plug: gpuPlugSize, up: g.up || new V(0, 1, 0) }
        occupied.add(source.id)
        const src = outlet(source)
        const mating =
          source.id === 'gpu-hp' && data.hash === 'v-95255591457c4f'
            ? { ...gpuPlug(src, { datum: 'housing', upSide: 'sense' }), plug: gpuPlugSize }
            : src
        lines.push({
          datumGrade: g.grade,
          ...wire(
            'gpu',
            'GPU · 12+4',
            mating,
            dest,
            { radius: 5.4, fromStraight: 21, toStraight: 17, ...lead },
            config.wireBend,
          ),
        })
      }
    }
    if (layout.b?.valid && plan.board) {
      function inlet(p) {
        if (p.registered) return p
        const at = layout.b.point(p.center).add(layout.center)
        at.z += p.size[2] / 2 - 1
        return {
          at,
          axis: new V(0, 0, 1),
          depth: 16,
          plug: [Math.max(p.size[0], p.size[1]) * 0.97, Math.min(p.size[0], p.size[1]) * 0.92],
          up: (p.size[0] >= p.size[1] ? new V(0, 1, 0) : new V(1, 0, 0)).applyQuaternion(layout.b.q),
        }
      }
      // Legacy fallback is limited to upright receptacles with a matching body.
      const upright = board.filter(
        (p) => /立式|直立|垂直|top.?entry/i.test(p.label + ' ' + p.detail) && p.size[2] > 9,
      )
      const epsPorts = boardHeaders(layout, info.board, 'eps')
      const eps = epsPorts.length
        ? epsPorts.filter((p) => p.pins === 8)
        : upright.filter((p) => /^(cpu_?pwr|eps|atx_?12v)\d*$/i.test(p.id) && /8\s*针|8\s*pin/i.test(p.label))
      const available = dc.filter((p) => /^(cpu|cpu-pcie|eps)-?\d+$/i.test(p.id) && /cpu|eps/i.test(p.label))
      const used = fit.gpuCable?.shared ? fit.gpuCable.demand * fit.gpuCable.ports : 0
      if (used) for (const p of available.slice(-used)) occupied.add(p.id)
      // On a floor mount, reach the furthest board socket with the
      // interchangeable CPU lead nearest the back tray. Other socket
      // families, including any GPU reservations, stay untouched.
      if (
        eps.length === 2 &&
        available.length - used >= 2 &&
        power.eps >= 2 &&
        !layout.freeRoute &&
        info.chassis?.routing?.zones?.some((z) => z.role === 'channel' && z.at?.[2] < layout.center.z)
      ) {
        const a = outlet(available[0]),
          b = outlet(available[1])
        if (Math.abs(a.axis.x) > 0.999999 && a.axis.dot(b.axis) > 0.999999) {
          const dx = inlet(eps[0]).at.clone().sub(inlet(eps[1]).at).dot(a.axis)
          if (dx * (a.at.z - b.at.z) < -0.001) [available[0], available[1]] = [available[1], available[0]]
        }
      }
      for (let i = 0; i < Math.min(eps.length, available.length - used, power?.eps || 0); i++) {
        occupied.add(available[i].id)
        lines.push(
          wire(
            'eps',
            'EPS · ' + eps[i].id,
            outlet(available[i]),
            inlet(eps[i]),
            { radius: 3.7, fromStraight: 12, toStraight: 4, ...power.cpuLead },
            config.wireBend,
          ),
        )
      }
      const atx =
        boardHeaders(layout, info.board, 'atx').find((p) => p.pins === 24) ||
        upright.find(
          (p) => /^(atx_?pwr|atx|eatxpwr|atx_?24p)\d*$/i.test(p.id) && /24\s*针|24\s*pin/i.test(p.label),
        )
      const halves = [18, 10].map((n) => dc.find((p) => new RegExp('^(mb|atx)-?' + n + '$', 'i').test(p.id)))
      if (atx && halves.every(Boolean)) {
        for (const port of halves) occupied.add(port.id)
        const plug = inlet(atx)
        const dir = plug.up.clone().cross(plug.axis).normalize()
        const [first, last] = halves.map(outlet)
        const projected = first.at.clone().sub(last.at).dot(dir)
        if (projected < -0.01 || (Math.abs(projected) <= 0.01 && dir.x + dir.y + dir.z < 0)) dir.negate()
        // Two modular tails, one rigid 24-position plug. The sleeves meet
        // separate regions of the strain relief. No duplicate plug volumes.
        for (const [i, port] of [first, last].entries()) {
          const dest = {
            ...plug,
            plug: null,
            at: plug.at.clone().addScaledVector(dir, i ? -14.7 : 10.5),
          }
          const link = wire(
            'atx',
            'ATX · ' + (i ? '10' : '18') + ' 针分支',
            port,
            dest,
            { radius: i ? 4 : 5.2, fromStraight: 14, toStraight: 12, ...power.boardLead },
            config.wireBend,
          )
          link.bundle = 'board-power'
          // Mechanical grouping only. The 18/10 tails share a 12-by-2
          // connector. No logical net or PSU pin assignment is implied.
          link.cores = i ? 10 : 18
          link.commonPlug = {
            id: atx.id,
            at: plug.at.toArray(),
            axis: plug.axis.toArray(),
            depth: plug.depth,
            size: plug.plug,
            up: plug.up.toArray(),
          }
          lines.push(link)
        }
      }
    }
    sockets = { dc, outlet, wire, occupied }
    lines.push(...expansionLeads(result, layout, assets, config, sockets))
  } else lines.push(...expansionLeads(result, layout, assets, config))
  const fans =
    layout.b?.valid || info.chassis?.fanHub
      ? fanLeadLines(result, layout, assets, config, boardHeaders(layout, info.board, 'pwm'))
      : []
  lines.push(
    ...fans,
    ...chassisCircuits(
      result,
      layout,
      assets,
      config,
      fans,
      boardHeaders(layout, info.board, 'usb2'),
      sockets,
    ),
  )
  // Missing connectors and multi-ended leads must remain visible in the
  // ledger. Never draw a single trunk from a guessed modular socket.
  if (plan.gpu?.length && psu && fit.gpuCable?.demand && !lines.some((line) => line.family === 'gpu')) {
    const twin = power?.gpu16Ports === 2
    const reason = twin
      ? '电源侧使用双 8 针，尚缺两处分支和分线点的安装数据'
      : '未配对所有显卡供电线的真实端口'
    const distance = g?.distance
    const detail = Number.isFinite(distance)
      ? '。显卡接口至侧板约 ' + Number(distance.toFixed(1)) + ' mm，需核对插头长度和出线方向'
      : ''
    lines.push({
      kind: 'wire',
      family: 'gpu',
      id: 'GPU · 12+4',
      unassessed: true,
      unavailable: reason + detail,
    })
  }
  if (psu && plan.board?.length && info.board?.eps > 0) {
    const count = lines.filter((line) => line.family === 'eps').length
    if (count < info.board.eps)
      lines.push({
        kind: 'wire',
        family: 'eps',
        id: 'EPS · 待核对',
        unassessed: true,
        unavailable:
          '主板登记 ' +
          info.board.eps +
          ' 个 CPU 供电口，当前可定位 ' +
          count +
          ' 路，请核对接口和模组口余量',
      })
  }
  const drives = fit.storage?.units.filter((u) => u.position && !u.m2) || []
  if (drives.length)
    lines.push({
      kind: 'wire',
      family: 'storage',
      id: '硬盘 · 数据与供电',
      unassessed: true,
      unavailable:
        drives.length +
        ' 块独立硬盘已分配位置，接口需求见盘位清单。缺少完整插头和转接线几何，未计算线长与路径',
    })
  return lines
}
