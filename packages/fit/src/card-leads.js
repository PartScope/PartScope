import { Box3, Ray, Vector3 } from 'three'
import { bendLimits } from './flex.js'

// Evidence is tied to a specific PSU package. The PCIe 6+2 device end is
// standardised mechanically. Neither colours nor connector keying establish
// the PSU-side electrical map. Never borrow modular cables across packages.
const leads = {
  'fsp-hydro-ti-pro-1000w': {
    hash: 'v-95255591457c4f',
    ports: /^pcie-[1-4]$/,
    pitch: 4.2,
    // Five device heads in FSP's table, four receptacles on the unit.
    // Count only the three documented independent, single-ended runs.
    dedicated: true,
    singles: 3,
    overallLength: 650,
    source: 'https://hwbusters.com/psus/fsp-hydro-ti-pro-1000w-psu-review/2/',
    note: '按实测的三条单头 PCIe 线分配。串接的第二个插头不另计线束。',
  },
  'prime-tx-1600-noctua-edition': {
    hash: 'v-3e1b062e22b94b',
    ports: /^cpu-pcie-[1-9]$/,
    pitch: 4.2,
    singles: 6,
    overallLength: 750,
    source: 'https://www.gdm.or.jp/review/2024/1221/568408/3',
    note: '同版拆箱有六条单头 PCIe 线，每条约 750 mm。模组口与 CPU 供电共用。',
  },
  'corsair-sf1000': {
    hash: 'v-3a90238a668346',
    ports: /^cpu-pcie-[1-6]$/,
    pitch: 3,
    singles: 3,
    overallLength: 400,
    source:
      'https://www.corsair.com/ww/tw/explorer/diy-builder/power-supply-units/sf750sf850sf1000-platinum-atx-31-everything-you-need-to-know/',
    sample: 'https://hwbusters.com/psus/corsair-sf1000-atx-v3-1-psu-review/2/',
    note: '此款使用 Type 5 模组口。官网列四条 400 ± 10 mm 线，实测样品列三条。按三条分配，请核对随箱数量。',
  },
}

const point = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)

// The published seat is expressed in the card's own GLB, not in motherboard
// coordinates. The selected socket may use a different x4/x8/x16 edge datum.
function receptacle(p, lead) {
  if (
    !point(lead.at) ||
    !point(lead.out) ||
    !point(lead.up) ||
    !p.center?.isVector3 ||
    !p.datum?.isVector3 ||
    !p.rot?.isQuaternion
  )
    return
  const at = new Vector3(...lead.at).sub(p.datum).applyQuaternion(p.rot).add(p.center)
  const axis = new Vector3(...lead.out).applyQuaternion(p.rot).normalize()
  const up = new Vector3(...lead.up).applyQuaternion(p.rot).normalize()
  if (
    !point(at.toArray()) ||
    !(axis.lengthSq() > 0.99 && up.lengthSq() > 0.99) ||
    Math.abs(axis.dot(up)) > 0.0005
  )
    return
  // Approximate the exposed boot like the builder's EPS inlet. The card
  // housing is 13.81 mm wide, with a three-by-two grid at 4.2 mm pitch.
  return { at, axis, up, depth: 16, plug: [13.2, 9.6] }
}

function outlets(spec, dc, outlet, used) {
  const choices = []
  const small = spec.pitch === 3
  const body = small ? [13.09, 15.65, 8.797] : [16.33, 18, 11.185]
  for (const part of dc) {
    if (
      !spec.ports.test(part.id) ||
      used.has(part.id) ||
      part.kind !== 'connector' ||
      !/PCIe/i.test(part.label || part.name) ||
      !point(part.center) ||
      !point(part.size) ||
      body.some((d, i) => Math.abs(part.size[i] - d) > 0.05)
    )
      continue
    const port = outlet(part)
    if (!port?.at?.isVector3 || !port.axis?.isVector3 || !port.up?.isVector3) continue
    // outlet() returns the AABB face centre and PSU +Z. Pin row midpoints
    // from the released GLBs differ from the latch-inclusive body centres.
    const at = port.at.clone().addScaledVector(port.up, small ? -0.7135 : 0.7925)
    const up = port.up.clone().multiplyScalar(small ? 1 : -1)
    const tail = at.clone().addScaledVector(port.axis, port.depth)
    if (point(tail.toArray())) choices.push({ id: part.id, source: { ...port, at, up }, tail })
  }
  return choices
}

// Prefer a port with room to turn after the straight exit. The closest
// Type 5 outlet can otherwise point directly into the card's blower. This
// is an ordering heuristic only. The full solver still checks every bend.
function firstTurnBlocked(cards, choice, rule, turn) {
  const hit = new Vector3()
  for (const p of cards) {
    if (!p.info?.keepouts || !p.rot?.isQuaternion || !p.center?.isVector3 || !p.datum?.isVector3) continue
    const inv = p.rot.clone().invert()
    const origin = choice.tail.clone().sub(p.center).applyQuaternion(inv).add(p.datum)
    const ray = new Ray(origin, choice.source.axis.clone().applyQuaternion(inv))
    for (const solid of p.info.keepouts) {
      if (solid.kind === 'intake' || p.hide?.includes(solid.id) || !point(solid.min) || !point(solid.max))
        continue
      const box = new Box3(new Vector3(...solid.min), new Vector3(...solid.max)).expandByScalar(rule.radius)
      if (
        box.containsPoint(origin) ||
        (ray.intersectBox(box, hit) && hit.distanceTo(origin) <= rule.fromStraight + turn)
      )
        return true
    }
  }
  return false
}

// Only mounted instances participate. An empty connector on a PSU is not
// evidence for a lead, and reserved GPU / EPS ports stay reserved even if
// their own route could not be solved.
export function expansionLeads(result, layout, assets, config, utils = {}) {
  const plan = layout.plan
  const blocked = result.unplaced
  if (
    !plan?.aic?.length ||
    !plan.board?.length ||
    ['board', 'chassis', 'aic'].some((key) => blocked?.has(key))
  )
    return []
  const { dc, outlet, wire, occupied } = utils
  const used = new Set(occupied)
  const psu = result.rows.psu
  const spec = leads[psu?.id]
  const hash = psu?.product?.assembly?.hash
  const ready =
    !blocked?.has('psu') &&
    plan.psu?.length &&
    assets.psu?.data &&
    Array.isArray(dc) &&
    outlet &&
    wire &&
    occupied instanceof Set
  const known =
    ready && spec && hash === spec.hash && assets.psu.data.id === psu.id && assets.psu.data.hash === hash
  let remaining = known ? spec.singles : 0
  if (known && spec.dedicated) for (const id of used) if (spec.ports.test(id)) remaining--
  const output = []
  for (const p of plan.aic) {
    const card = result.fit.expansion?.cards?.find((c) => c.key === p.slot)
    const data = assets[p.assetKey]?.data
    if (
      !card?.place ||
      card.reason ||
      card.socket?.id !== p.location ||
      !data ||
      data.id !== card.id ||
      data.hash !== card.row?.product?.assembly?.hash ||
      p.hide?.includes('ext-pwr')
    )
      continue
    const ports = card.row?.info?.power
    const lead = Array.isArray(ports) ? ports.find((h) => h?.id === 'ext-pwr') : undefined
    if (!lead && card.id !== 'b650-prom21-aib') continue
    const row = {
      id: '扩展卡 · ' + p.location + ' · USB 6 针',
      kind: 'wire',
      family: 'pcie',
      owner: 'aic',
      slot: p.slot,
      location: p.location,
      port: 'ext-pwr',
      device: card.row.name,
      cardSource: lead?.source,
      note: lead?.note,
    }
    const pending = (unavailable) => output.push({ ...row, unavailable, unassessed: true })
    const dest =
      lead?.type === 'pcie6' &&
      lead.pins === 6 &&
      lead.requiredFor?.includes('usb') &&
      lead.source &&
      data.components?.some((c) => c.id === lead.id) &&
      receptacle(p, lead)
    if (!dest) {
      pending('卡端 USB 辅助供电座的类型、位置或方向待核实')
      continue
    }
    if (!ready || !known) {
      pending(!ready ? '电源尚未装入或模组端定位缺失' : '当前电源的随附 PCIe 6+2 线材或适用模组口待核实')
      continue
    }
    const end = dest.at.clone().addScaledVector(dest.axis, dest.depth)
    const rule = {
      radius: 3.1,
      fromStraight: 12,
      toStraight: 10,
      overallLength: spec.overallLength,
      source: spec.source,
    }
    const turn = bendLimits({ ...rule, maxBendDegPer10: config?.wireBend }).radius
    const choices = outlets(spec, dc, outlet, used).sort(
      (a, b) => a.tail.distanceToSquared(end) - b.tail.distanceToSquared(end),
    )
    const choice = choices.find((c) => !firstTurnBlocked(plan.aic, c, rule, turn)) || choices[0]
    if (!choice || remaining <= 0) {
      pending(
        !choice
          ? '未找到空闲且已核实的 PCIe 模组口，请核对 CPU 和显卡占用'
          : '已分配全部可核实的独立 PCIe 线束，请核对随箱线材',
      )
      continue
    }
    used.add(choice.id)
    remaining--
    const line = wire('pcie', row.id, choice.source, dest, rule, config?.wireBend)
    Object.assign(line.plugs[0], { pins: 8, pitch: spec.pitch })
    Object.assign(line.plugs[1], { pins: 6, pitch: 4.2 })
    output.push({ ...row, ...line, psuPort: choice.id, leadNote: spec.note, sampleSource: spec.sample })
  }
  return output
}
