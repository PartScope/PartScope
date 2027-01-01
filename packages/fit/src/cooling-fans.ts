import type {
  BuildConfig,
  Inventory,
  FitState,
  ReportIssue,
  Evaluation,
  RotorChoice,
  HardwareProduct,
  Parts,
  SelectedRows,
  FanSite,
  Radiator,
  CoolerInfo,
  GpuInfo,
  FittedRotor,
  RigFields,
  InventoryRow,
  Triple,
  FanAttachment,
} from './types.ts'
import { matchesFanPitch, screwProjection } from './cooling.ts'
import { fanContact, removedFanKeys } from './fan-pose.ts'
import { fanVariant } from './fan-bank.ts'
import { finishDescription, finishId } from './finishes.ts'

import { isPoint as axes, map3, dot3 as dot, cross3 as cross } from './axes.ts'
const axis = (v: unknown): v is Triple => axes(v) && Math.abs(Math.hypot(...v) - 1) < 1e-4
const shift = (v: Triple, u: Triple, d: number) => map3(v, (x, i) => x + d * u[i])
const neg = (v: Triple) => map3(v, (n) => -n)
const key = (k: string) => typeof k === 'string' && /^[A-Za-z0-9_.-]{1,60}$/.test(k)
const model = (k: string) => typeof k === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(k)
const positive = (n?: number): n is number => n !== undefined && Number.isFinite(n) && n > 0 && n < 500
const layers = ['cooler', 'gpu'] as const
function error(passed: unknown, why: string): asserts passed {
  if (!passed) throw Error('换扇基准无效 · ' + why)
}

// Alternate wire kits use the same cold-plate frame as the original fan.
// Keep the fit volumes and the renderer within the same polyline limits.
function wireKit(m: FanAttachment, allowMissingPath = false) {
  return (
    positive(m?.size) &&
    positive(m.pitch) &&
    m.pitch < m.size &&
    positive(m.stockThickness) &&
    (m.maxThickness == null || (positive(m.maxThickness) && m.maxThickness >= m.stockThickness)) &&
    typeof m.clip === 'string' &&
    m.clip.trim().length > 0 &&
    (m.at == null || axes(m.at)) &&
    (m.wireDiameter == null ||
      (Number.isFinite(m.wireDiameter) && m.wireDiameter >= 0.3 && m.wireDiameter <= 2)) &&
    ((allowMissingPath && m.wires == null) ||
      (Array.isArray(m.wires) &&
        m.wires.length > 0 &&
        m.wires.length <= 8 &&
        m.wires.every(
          (wire) => Array.isArray(wire) && wire.length >= 2 && wire.length <= 128 && wire.every(axes),
        )))
  )
}

// Mechanical frames are local to the cooler contact point. The original
// motors, leads and fasteners travel with their own seat only.
export function validateFanSites(
  spec: { version: number; unit: string; contact?: Triple; sites: FanSite[] },
  parts: Set<string>,
  info: Pick<CoolerInfo, 'contact' | 'zones'>,
) {
  error(
    spec?.version === 1 &&
      spec.unit === 'mm' &&
      Array.isArray(spec.sites) &&
      spec.sites.length > 0 &&
      spec.sites.length <= 16,
    '单位、数量或版本',
  )
  error(
    !spec.contact ||
      (axes(spec.contact) &&
        axes(info?.contact) &&
        spec.contact.every((n, i) => Math.abs(info.contact![i]! - n) < 0.002)),
    '安装零点与冷板不同',
  )
  const handled = new Set<string>(),
    names = new Set<string>()
  return spec.sites.map((s) => {
    error(
      key(s?.id) && !names.has(s.id) && typeof s.label === 'string' && s.label.trim().length,
      '缺少名称或重复的风扇位',
    )
    names.add(s.id)
    error(
      axes(s.at) &&
        axis(s.into) &&
        axis(s.up) &&
        axis(s.flow) &&
        Math.abs(dot(s.into, s.up)) < 0.0001 &&
        Math.abs(dot(s.into, s.flow)) > 0.9999,
      s.id + ' 轴线',
    )
    error(
      [s.size, s.pitch, s.stockThickness].every(positive) &&
        s.pitch < s.size &&
        (s.maxThickness == null || positive(s.maxThickness)),
      s.id + ' 尺寸',
    )
    error(Array.isArray(s.holes) && s.holes.length === 4 && s.holes.every(axes), s.id + ' 缺少四角孔位')
    const side = cross(s.up, s.into),
      corners = new Set<string>()
    for (const hole of s.holes) {
      const d = shift(hole, s.at, -1),
        a = dot(d, side),
        b = dot(d, s.up)
      error(
        Math.abs(dot(d, s.into)) < 0.05 && [a, b].every((v) => Math.abs(Math.abs(v) - s.pitch / 2) < 0.05),
        s.id + ' 孔距或贴面错误',
      )
      corners.add(Math.sign(a) + ',' + Math.sign(b))
    }
    error(corners.size === 4, s.id + ' 孔位重复')
    if (s.rollTurns != null)
      error(
        s.mount === 'screw' &&
          Array.isArray(s.rollTurns) &&
          s.rollTurns.includes(0) &&
          s.rollTurns.length <= 4 &&
          new Set(s.rollTurns).size === s.rollTurns.length &&
          s.rollTurns.every((turn) => Number.isInteger(turn) && turn >= 0 && turn < 4),
        s.id + ' 原装螺钉扇可转角度',
      )
    if (s.mounts != null)
      error(
        s.mount === 'wire' &&
          Array.isArray(s.mounts) &&
          s.mounts.length <= 8 &&
          s.mounts.every((m) => wireKit(m)),
        s.id + ' 备用钢丝夹',
      )
    const group = s.fanParts
    error(
      Array.isArray(group) &&
        group.length &&
        s.frame &&
        group.includes(s.frame) &&
        s.rotor &&
        group.includes(s.rotor) &&
        s.owner &&
        parts.has(s.owner),
      s.id + ' 框、轮或托架',
    )
    for (const k of [...group, ...(s.clipParts || [])]) {
      error(parts.has(k) && !handled.has(k), s.id + ' 分件遗漏或多处占用 ' + k)
      handled.add(k)
    }
    for (const k of [...(s.cover || []), ...(s.screws || []), ...(s.carrier || [])])
      error(s.clipParts?.includes(k), s.id + ' 非本位扣具 ' + k)
    for (const k of s.fixedRails || [])
      error(parts.has(k) && !group.includes(k) && !s.clipParts?.includes(k), s.id + ' 固定轨道 ' + k)
    if (s.center)
      error(
        axes(s.center) &&
          shift(s.at, s.into, s.stockThickness / 2).every((n, i) => Math.abs(n - s.center![i]!) < 0.05),
        s.id + ' 扇体中心',
      )
    const zones = info.zones || []
    const find = (list: string[] | undefined, suffix: string) =>
      list ?? zones.filter((z) => z.id === s.id + suffix).map((z) => z.id)
    const fanZones = find(s.fanZones, '-fan')
    const clipZones =
      s.clipZones ?? zones.filter((z) => z.id.startsWith(s.id + '-') && z.role === 'clip').map((z) => z.id)
    if (s.heightAdjust) {
      const { min, max, step, ramBase, source } = s.heightAdjust
      error(
        s.mount === 'wire' &&
          Number.isFinite(min) &&
          min >= 0 &&
          positive(max) &&
          max >= min &&
          positive(step) &&
          positive(ramBase) &&
          typeof source === 'string' &&
          source.startsWith('https://'),
        s.id + ' 扣夹调节行程或依据不完整',
      )
    }
    error(
      fanZones.length && [...fanZones, ...clipZones].every((k) => zones.some((z) => z.id === k)),
      s.id + ' 缺少活动体积',
    )
    return {
      id: s.id,
      label: s.label,
      at: s.at,
      into: s.into,
      flow: s.flow,
      up: s.up,
      size: s.size,
      pitch: s.pitch,
      stockThickness: s.stockThickness,
      maxThickness: s.maxThickness ?? undefined,
      mount: s.mount,
      ...(s.rollTurns ? { rollTurns: s.rollTurns } : {}),
      ...(s.heightAdjust ? { heightAdjust: s.heightAdjust } : {}),
      ...(s.center ? { center: s.center } : {}),
      ...(s.mounts ? { mounts: s.mounts } : {}),
      fanParts: group,
      clipParts: s.clipParts,
      screws: s.screws,
      cover: s.cover,
      holes: s.holes,
      fanZones,
      clipZones,
      note: s.note,
      source: s.source,
      replaceable: s.replaceable,
    }
  })
}

function radiatorSites(r: Radiator): FanSite[] {
  if (!r?.fans?.length || !axes(r.at) || !axis(r.into) || !axis(r.along) || !r.size || !positive(r.size[2]))
    return []
  const taken = new Set<string>()
  const { at: origin, into, along, size, fans } = r
  const sites = fans.map((f, i): FanSite | undefined => {
    if (!axes(f?.center) || !f.frame || !f.rotor) return
    const parts = [f.frame, f.rotor, f.guard, f.screws, ...(f.extra || [])]
      .flat()
      .filter((k): k is string => !!k)
    if (parts.some((k) => typeof k !== 'string' || taken.has(k))) return
    parts.forEach((k) => taken.add(k))
    const at = shift(f.center, into, size[2] - dot(shift(f.center, origin, -1), into))
    const up = cross(into, along)
    const p = f.holes
    // Only use the drawing's 4-hole pattern. The span cannot identify a pitch.
    let pitch = f.pitch
    if (p?.length === 4 && p.every(axes)) {
      const gaps = p
        .slice(1)
        .map((a) => Math.hypot(...shift(a, p[0]!, -1)))
        .sort((a, b) => a - b)
      if (Math.abs(gaps[0]! - gaps[1]!) < 0.05 && Math.abs(Math.SQRT2 * gaps[0]! - gaps[2]!) < 0.05)
        pitch = gaps[0]!
    }
    if (!positive(pitch)) return
    return {
      id: f.id ?? 'rad-' + (i + 1),
      label: f.label || '冷排 ' + (i + 1),
      radiator: true,
      index: i,
      at,
      into: into,
      up,
      flow: f.flow || neg(into),
      size: f.size || (r.span ?? NaN) / fans.length,
      pitch,
      stockThickness: f.thickness || (r.stackDepth ?? NaN) - size[2] - screwProjection(f),
      maxThickness: f.maxThickness,
      mount: 'radiator',
      fanParts: parts,
      clipParts: [],
    }
  })
  return sites.every((s) => s != null) ? sites : []
}

export function fanSites(t?: CoolerInfo | GpuInfo): FanSite[] {
  if (t?.radiator) return radiatorSites(t.radiator)
  if (!t || !('fanSites' in t || 'swapMount' in t)) return []
  if (t?.fanSites?.length) return t.fanSites
  // Older down-draft package. Derive the stock clamp plane from the
  // measured fan zone and offer its distinct small-fan wire fixture.
  const s = t?.swapMount
  const zone = t?.zones?.find((z) => z.role === 'fan')
  if (
    !s ||
    !zone ||
    !positive(t.stockFan?.size) ||
    !axes(t.fanCenter) ||
    !axis(s.into) ||
    !axes(s.at) ||
    !t.fanParts?.length
  )
    return []
  const d = map3(zone.min, (x, i) => zone.max[i] - x)
  const thickness = Math.abs(dot(d, s.into))
  const at = shift(t.fanCenter, s.into, -thickness / 2)
  const small = {
    size: s.diameter,
    pitch: s.pitch,
    at: s.at,
    into: s.into,
    stockThickness: s.thickness,
    clip: s.clip,
    wires: s.wires,
    wireDiameter: s.wireDiameter,
    source: s.source || s.url,
    note: s.note,
  }
  return [
    {
      id: 'lower',
      label: '下置扇',
      size: t.stockFan?.size,
      pitch: t.stockFan?.pitch,
      stockThickness: thickness,
      at,
      into: s.into,
      up: [0, 1, 0],
      flow: s.into,
      fanParts: t.fanParts,
      fanZones: [zone.id],
      clipParts: t.clipParts || [],
      clipZones: (t.zones || []).filter((z) => z.role === 'clip').map((z) => z.id),
      mounts: [small],
      mount: 'wire',
    },
  ]
}

type PackedRotor = [RotorChoice['owner'], string, string, string, number, string?]
export function rotorList(value: (RotorChoice | PackedRotor)[] | undefined, hosts: BuildConfig) {
  if (!Array.isArray(value)) return []
  const items = new Map<string, RotorChoice>()
  for (const raw of value.slice(0, 32)) {
    const p = Array.isArray(raw)
      ? {
          owner: raw[0],
          slot: raw[1],
          host: raw[2],
          id: raw[3],
          bare: !!(raw[4] & 1),
          reverse: !!(raw[4] & 2),
          quarter: (raw[4] >> 2) & 3,
          detachKeys: !!(raw[4] & 16),
          finish: raw[5],
        }
      : raw
    if (
      !layers.includes(p?.owner) ||
      !key(p.slot) ||
      !model(p.host) ||
      hosts[p.owner] !== p.host ||
      !model(p.id)
    )
      continue
    const { owner, host, slot, id } = p
    items.set(owner + '/' + slot, {
      owner,
      host,
      slot,
      id,
      ...(id === 'off'
        ? {}
        : {
            ...(p.bare === true ? { bare: true } : {}),
            ...(p.detachKeys === true ? { detachKeys: true } : {}),
            ...(p.reverse === true ? { reverse: true } : {}),
            ...(p.quarter && [1, 2, 3].includes(p.quarter) ? { quarter: p.quarter } : {}),
            ...(finishId(p.finish) ? { finish: p.finish } : {}),
          }),
    })
  }
  return [...items.values()]
}
export function packRotors<T extends Pick<BuildConfig, 'rotors'>>(config: T) {
  if (!config.rotors) return config
  return {
    ...config,
    rotors: config.rotors.map((o) => [
      o.owner,
      o.slot,
      o.host,
      o.id,
      (o.bare ? 1 : 0) + (o.reverse ? 2 : 0) + (o.quarter || 0) * 4 + (o.detachKeys ? 16 : 0),
      ...(o.finish ? [o.finish] : []),
    ]),
  }
}
export function changeRotor(
  config: BuildConfig,
  owner: RotorChoice['owner'],
  slots: string | string[],
  update: Partial<RotorChoice> | null,
) {
  const ids = Array.isArray(slots) ? slots : [slots]
  const list = rotorList(config.rotors, config).filter((i) => i.owner !== owner || !ids.includes(i.slot))
  const host = config[owner]
  if (update?.id && host) for (const slot of ids) list.push({ ...update, id: update.id, owner, host, slot })
  const out: BuildConfig = { ...config, rotors: rotorList(list, config) }
  if (!out.rotors?.length) delete out.rotors
  return out
}

// The position-specific trial belongs to two full GLBs and the mounting
// datums used with them. A new cable drawing, label, finish or RPM has no
// bearing on the rigid test. Fixed tuples avoid a hash dependency in the UI
// and keep the persisted poses reviewable in the package.
const list = <T>(value?: T[]): T[] => (Array.isArray(value) ? value : [])
const members = (value?: string[]) => list(value).slice().sort()
const digest = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
export function rotorTrialPose(v: RigFields) {
  const modules = v.modules && 'options' in v.modules ? v.modules : undefined
  return JSON.stringify([
    v.diameter,
    v.thickness,
    v.nominal,
    v.pitch,
    v.pattern,
    v.center,
    v.inlet,
    v.reverse,
    v.holes,
    ...(v.mountPatterns ? [v.mountPatterns] : []),
    v.guard?.depth,
    members(v.guard?.ids),
    members(v.padIds),
    members(v.fitHidden),
    modules?.default,
    list(modules?.options).map((o) => [o?.id, members(o?.ids)]),
    list(v.rotors).map((r) => [members(r?.ids), r?.center, r?.axis]),
    v.contact,
    v.size,
    v.offset,
    members(v.fixedParts),
    list(v.mountKits).map((k) => [members(k?.sockets), members(k?.ids), members(k?.zones)]),
    list(v.zones).map((z) => [z?.id, z?.role, z?.min, z?.max]),
  ])
}
export function rotorTrialSeat(s: FanSite) {
  return JSON.stringify([
    s.id,
    s.at,
    s.into,
    s.up,
    s.flow,
    s.size,
    s.pitch,
    s.pattern,
    s.holes,
    s.stockThickness,
    s.maxThickness,
    s.mount,
    s.mounts,
    members(s.fanParts),
    members(s.clipParts),
    members(s.screws),
    members(s.cover),
    members(s.fanZones),
    members(s.clipZones),
    list(s.samples).map((t) => [t?.id, t?.version, t?.depth, t?.turns]),
  ])
}

// Attach only to the inventory's copy. Invalid upgraded evidence must never
// fall through to the legacy version check, even for a matching version.
export function bindRotorTrials(product: HardwareProduct, info: RigFields) {
  const proof = product.coolerSurvey?.rotorTrials
  if (proof === undefined) return
  const host = proof?.host
  const valid =
    proof?.version === 1 &&
    host?.id === product.id &&
    digest(host.geometrySha256) &&
    host.geometrySha256 === product._bundle?.geometrySha256 &&
    host.pose === rotorTrialPose(info)
  for (const site of list(info.fanSites)) {
    const expected = valid && list(proof.sites).find((s) => s?.id === site.id)
    site.trialProof = expected ? { pose: expected.pose, fans: list(proof.fans) } : false
  }
}

export function verifiedRotorTrial(
  site: FanSite,
  row: InventoryRow<'fan'>,
  choice: Partial<RotorChoice> = {},
) {
  if (choice.reverse || !row?.info || !row.product || !Array.isArray(site?.samples)) return
  const version = row.product._bundle?.version
  // Trial keys describe the exact mesh tested, including uncompressed pads.
  const depth = choice.bare ? (row.info.nominal ?? row.info.thickness) : row.info.thickness
  const proof = site.trialProof
  if (proof !== undefined && (!proof || proof.pose !== rotorTrialSeat(site))) return
  return site.samples.find((t) => {
    if (
      t?.id !== row.id ||
      t.depth !== depth ||
      !t.version ||
      !Array.isArray(t.turns) ||
      !t.turns.every((q) => Number.isInteger(q) && q >= 0 && q <= 3)
    )
      return false
    if (proof === undefined) return !!version && version === t.version
    const fan = list(proof.fans).find((f) => f?.id === row.id && f.version === t.version)
    if (!fan || !digest(fan.geometrySha256) || fan.pose !== rotorTrialPose(row.info)) return false
    const sha = row.product?._bundle?.geometrySha256
    return sha === undefined ? version === t.version : sha === fan.geometrySha256
  })
}

// A candidate remains visible in the menu even when it cannot physically
// seat. Reject missing bores, a guard between bolted faces or a blocked
// stand-off. Never discard an accessory silently to achieve a fit.
export function replacement(site: FanSite, row: InventoryRow | undefined, choice: Partial<RotorChoice> = {}) {
  if (choice.id === 'off') return { off: true, hide: [...site.fanParts, ...(site.clipParts || [])] }
  if (!row?.product || row.role !== 'fan') return { reason: '没有可安装的风扇模型' }
  const info = fanVariant(row.info, choice.bare)
  const depth = info.thickness
  // Older underside kits registered a smaller bore group and a named clip
  // without a wire path. Retain their measured seat and clamp tolerance.
  const alternatives =
    site.mount === 'wire'
      ? list(site.mounts)
          .slice(0, 8)
          .filter((m) => wireKit(m, m?.size !== site.size))
      : []
  const mounts = [site, ...alternatives]
  const sized = mounts.filter((m) => m.size === info.diameter)
  if (!sized.length)
    return {
      reason: '尺寸不符，支持 ' + [...new Set(mounts.map((m) => m.size))].join(' / ') + ' mm',
    }
  if (!sized.some((m) => positive(m.pitch)) || !positive(info.pitch))
    return { reason: '缺少孔距数据，暂不能定位' }
  const bores = sized.filter(
    (m) =>
      positive(m.pitch) &&
      matchesFanPitch(info, m.pitch, choice.quarter) &&
      info.pattern === (m.pattern ?? site.pattern),
  )
  if (!bores.length) return { reason: '孔距或孔型不符' }
  // Two kits can share a bore pattern. Select by installed depth after
  // accessory removal, preferring the original clip for an equal match.
  const base = bores
    .filter(
      (m) => depth <= (m.maxThickness ?? (m === site || m.size !== site.size ? Infinity : m.stockThickness)),
    )
    .sort((a, b) => Math.abs(depth - a.stockThickness) - Math.abs(depth - b.stockThickness))[0]
  if (!positive(depth) || !base) return { reason: '超出安装厚度' }
  // A different clip can move a smaller fan, but cannot change the host's
  // axes, stock owners, or shaft direction.
  const target =
    base === site
      ? site
      : {
          ...site,
          size: base.size,
          pitch: base.pitch,
          stockThickness: base.stockThickness,
          maxThickness:
            base.maxThickness ?? (base.size === site.size ? base.stockThickness : site.maxThickness),
          at: base.at ?? site.at,
          clip: base.clip,
          wireDiameter: base.wireDiameter,
          wires: base.wires,
          source: base.source || site.source,
          note: base.note,
        }
  const flow = choice.reverse ? neg(target.flow) : target.flow
  // A positive Z shaft points towards the air intake unless overridden.
  const inlet = neg(flow)
  const outward = dot(inlet, target.into) > 0.99
  const guard = info.guard?.depth || 0
  if (guard && !outward) return { reason: '护网位于夹持面，四角无法贴合' }
  if (guard && target.cover?.length) return { reason: '护网与原装上罩重叠' }
  if (target.mount === 'wire' && Math.abs(depth - target.stockThickness) > 2.05)
    return { reason: '现有钢丝夹跨度不足以确认固定' }
  const mount = target.mount === 'wire' && base !== site
  const evidence = verifiedRotorTrial(site, row, choice)
  if (evidence && !evidence.turns.includes(choice.quarter || 0))
    return { reason: '出线或风框与托架相交，请转动风扇' }
  const hub = shift(target.at, target.into, (depth - guard) / 2)
  const center = shift(target.at, target.into, depth / 2)
  const half = map3(
    target.into,
    (d, i) =>
      (Math.abs(d) * depth +
        (Math.abs(target.up[i]) + Math.abs(cross(target.into, target.up)[i])) * target.size) /
      2,
  )
  const zone = {
    id: site.id + '-custom',
    label: site.label + ' · ' + row.name,
    role: 'fan',
    min: shift(center, half, -1),
    max: shift(center, half, 1),
  }
  return {
    info,
    depth,
    guard,
    removedKeys: removedFanKeys(choice, info),
    mount: mount ? target : undefined,
    hub,
    center,
    inlet,
    up: target.up,
    outward,
    zone,
    verified: !!evidence,
    hide: [...site.fanParts, ...((mount ? site.clipParts : site.screws) || [])],
    note:
      (mount
        ? target.size === site.size && target.note
          ? target.note
          : '需要 ' + target.clip + ' 固定夹。'
        : target.mount === 'wire'
          ? '需核对扣夹张力和边框形状。'
          : '更换后需核对固定螺钉、有效旋入深度与出线。') +
      (evidence ? '该模型与转角已完成滑架、护罩几何试装。' : '仅校验孔距、方向和安装空间。'),
  }
}

export function arrangeRotors(
  index: Inventory,
  config: BuildConfig,
  v: Partial<Parts>,
  rows: SelectedRows,
  fit: FitState,
  add: ReportIssue,
) {
  const list = rotorList(config.rotors, config)
  if (!list.length) return
  fit.rotors = []
  for (const owner of layers) {
    const original = v[owner]
    if (!original) continue
    const sites = fanSites(original),
      units = fit.rotors
    const selected = list.filter((q) => q.owner === owner)
    const role = owner === 'gpu' ? '显卡冷排' : original.radiator ? 'CPU 冷排' : '散热器'
    for (const choice of selected) {
      const site = sites.find((s) => s.id === choice.slot)
      const row = index.lookup.get(choice.id)
      const loaded = !!row?.product
      const r = !site
        ? { reason: '当前版本没有此换扇位' }
        : owner === 'cooler' && config.fanSlot === 'cooler'
          ? { reason: '请先移除旧方案的下置风扇' }
          : replacement(site, row, choice)
      const unit: FittedRotor = {
        ...r,
        owner,
        site,
        choice,
        row: loaded && row.role === 'fan' ? row : undefined,
        assetKey: 'rotor@' + owner + '/' + choice.slot,
      }
      units.push(unit)
    }
    const swaps = units.filter((u) => u.owner === owner)
    if (original.radiator) {
      const custom = swaps.filter(
        (u): u is FittedRotor & Required<Pick<FittedRotor, 'site' | 'info'>> =>
          !u.reason && !u.off && !!u.site && !!u.info,
      )
      for (const [i, a] of custom.entries())
        for (const b of custom.slice(i + 1)) {
          const hit = fanContact(a, b)
          if (!hit) continue
          for (const u of [a, b]) {
            const note = hit.title + '。' + hit.detail
            if (hit.level === 'bad') u.reason ??= note
            else u.note += ' ' + note
          }
        }
      // A factory rotor has no replacement geometry proof unless its
      // package explicitly supplies one. Never report that pair as tested.
      const changed = new Set(swaps.filter((u) => !u.reason).map((u) => u.site?.id))
      for (const u of custom)
        if (
          !u.reason &&
          sites.some(
            (s) =>
              !changed.has(s.id) &&
              Math.abs(Math.hypot(...map3(s.at, (v, i) => v - u.site!.at[i])) - u.info.diameter) < 0.005,
          )
        )
          u.note += ' 与相邻原装扇之间的边缘净空待核对。'
    }
    for (const r of swaps) {
      const { site, choice } = r
      const label = role + ' · ' + (site?.label || choice.slot)
      if (r.reason)
        add('bad', [owner], label + ' 无法换装', r.reason + '。此处保留原装扇。', rows[owner]?.url)
      else if (!r.off)
        add(
          'check',
          [owner],
          label + ' · ' + r.depth + ' mm',
          r.note ?? '',
          r.mount?.source || site?.source || rows[owner]?.url,
        )
    }
    const active = swaps.filter((u): u is FittedRotor & { site: FanSite } => !u.reason && !!u.site)
    if (!active.length) continue
    const removed = active.filter((u) => u.off)
    if (removed.length)
      add(
        removed.length === sites.length ? 'bad' : 'check',
        [owner],
        role + ' 已拆 ' + removed.length + ' 枚风扇',
        removed.length === sites.length
          ? '已拆空，仅供结构检查。请恢复风扇并确认散热后使用。'
          : '核对风量和控制接口。',
        rows[owner]?.url,
      )
    if (
      active.some((u) => !u.off && u.choice.reverse) &&
      active.filter((u) => u.off || u.choice.reverse).length < sites.length
    )
      add('warn', [owner], role + ' 风向不一致', '请检查相邻扇的进排风方向。', rows[owner]?.url)
    const swap = {
      changedFans: true,
      removedForSwap: [...(original.removedForSwap || []), ...active.flatMap((u) => u.hide || [])],
    }
    const copy =
      owner === 'gpu'
        ? v.gpu && (v.gpu = { ...v.gpu, ...swap })
        : v.cooler && (v.cooler = { ...v.cooler, ...swap })
    if (!copy) continue
    if (original.radiator) {
      const r = original.radiator
      if (!r.fans || !r.size || r.stackDepth == null) continue
      const { size, stackDepth } = r
      const fans = r.fans.map((f, i) => {
        const change = active.find((u) => u.site.index === i)
        // A spring pad may compress. A replacement screw head still
        // protrudes, even when the replacement frame is 10 mm thinner.
        const head = change?.off ? 0 : screwProjection(f)
        const stock = f.thickness ?? stackDepth - size[2] - head
        const depth = change ? change.depth || 0 : stock
        const free = change ? (change.info?.envelopeDepth ?? depth) : (f.envelopeDepth ?? stock)
        return {
          ...f,
          ...(change ? { changed: true, frameDepth: change.off ? 0 : depth - (change.guard || 0) } : {}),
          mountDepth: depth + head,
          freeDepth: free + head,
        }
      })
      copy.radiator = {
        ...r,
        changedFans: true,
        fans,
        envelopeDepth: r.size[2] + Math.max(...fans.map((f) => f.freeDepth)),
        stackDepth: r.size[2] + Math.max(...fans.map((f) => f.mountDepth)),
      }
    } else if (owner === 'cooler' && v.cooler) {
      const copy = v.cooler
      const removed = new Set(
        active.flatMap((u) => [
          ...(u.site.fanZones || []),
          ...(u.mount || u.off ? u.site.clipZones || [] : []),
        ]),
      )
      copy.zones = [
        ...(copy.zones || []).filter((z) => !removed.has(z.id)),
        ...active.flatMap((u) => (u.zone ? [u.zone] : [])),
      ]
      for (const u of active)
        for (const [n, wire] of (u.mount?.wires || []).entries()) {
          const radius = (u.mount?.wireDiameter || 1) / 2
          for (let i = 1; i < wire.length; i++)
            copy.zones.push({
              id: 'spring-' + u.site.id + '-' + n + '-' + i,
              label: '换装扣具',
              role: 'clip',
              min: map3(wire[i]!, (x, j) => Math.min(x, wire[i - 1]![j]) - radius),
              max: map3(wire[i]!, (x, j) => Math.max(x, wire[i - 1]![j]) + radius),
            })
        }
      if (copy.zones.length) {
        const lo = map3([0, 0, 0], (_, i) => Math.min(...copy.zones!.map((z) => z.min[i])))
        const hi = map3([0, 0, 0], (_, i) => Math.max(...copy.zones!.map((z) => z.max[i])))
        // The catalog height is above the IHS, excluding the studs.
        copy.size = [hi[0] - lo[0], hi[1] - lo[1], hi[2]]
        copy.offset = [(hi[0] + lo[0]) / 2, (hi[1] + lo[1]) / 2, hi[2] / 2]
      }
    }
  }
}

export function exportRotors(result: Evaluation) {
  return (result.fit.rotors || []).map((u) => ({
    owner: u.owner,
    slot: u.choice.slot,
    location: u.site?.label,
    model: u.off ? '拆下' : u.row?.name || u.choice.id,
    id: u.choice.id,
    host: u.choice.host,
    ...(u.row ? finishDescription(u.row.product, u.choice.finish) : {}),
    ...(u.info
      ? {
          depth: u.depth,
          reverse: !!u.choice.reverse,
          bare: !!u.choice.bare,
          quarter: u.choice.quarter || 0,
          ...(u.removedKeys?.length ? { removedKeys: u.removedKeys } : {}),
        }
      : {}),
    note: u.reason || u.note,
  }))
}
