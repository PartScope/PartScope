import type { MountedGpu } from './fit-state.ts'
import type {
  FitContext,
  BoardInfo,
  BuildConfig,
  FitState,
  IssueLevel,
  InstallIssue,
  SelectedRows,
  Selection,
  ReportIssue,
  Evaluation,
  Inventory,
  MemorySeats,
  RejectedSteps,
  PrimaryRole,
  DriveInfo,
  DiskSlot,
  ChassisInfo,
  SelectedDrive,
  FittedDisk,
  NewMount,
  InventoryRow,
} from './types.ts'
import { towerLayout } from './air-layout.ts'
import { boardFit } from './specs-board.ts'
import { CpuSocket, MemoryForm, MemoryType, acceptsMemory } from './specs-platform.ts'
import { PowerPlug, PsuForm } from './specs-power.ts'
import { DriveForm, DriveSize, isM2Size, driveUsesSata } from './specs-storage.ts'
import { fitSupport } from './gpu-support.ts'
import { caseEquipment } from './case-equipment.ts'
import { matchesPowerPosition, powerPositions, powerPosition } from './case-fit.ts'
import { arrangeRotors, packRotors, rotorList } from './cooling-fans.ts'
import { caseProfiles, changeCaseProfile, selectCaseProfile, validProfileId } from './case-profiles.ts'
import { checkPegMount, riserPosition } from './riser.ts'
import { adjustChassis, chassisSettings } from './case-adjustments.ts'
import { finishId } from './finishes.ts'
import {
  expansionLayout,
  gpuList,
  withGpus,
  packGpus,
  packCards,
  withCards,
  retargetDisks,
  reconcileExpansion,
} from './expansion.ts'
import {
  diskSlot,
  driveList,
  mismatch,
  packStorage,
  rackList,
  storageLayout,
  finishSataBudget,
  finishGpuStorage,
  syncStorage,
  withStorage,
} from './storage.ts'
import { fanInstances, fanVariant, finishFans, packFans, withFans } from './fan-bank.ts'
import { routingSettings } from './routing-settings.ts'
import { selectCoolerModule, selectMountKit } from './cooling.ts'
import { checkLoop, registerStackSteps, replacedFans } from './liquid.ts'
import { checkRigid } from './rigid-guard.ts'
import { finishBayClearance } from './bay-clearance.ts'
import { roles } from './inventory.ts'
import {
  coolerParts,
  clearCoolerTurn,
  alternatePumpTurns,
  finishCaseHardware,
  swappedRamMargin,
  boardOrigin,
  checkCase,
  checkStockGpu,
  checkCoolerMating,
  expansionChoice,
  powerKnown,
  topOffset,
} from './case-fit.ts'
import { checkStack, sideSamples } from './side-stack.ts'
import { boardFrame } from './placement.ts'
import { assessMemoryKit, checkMemoryCase, chooseMemoryPair } from './memory-bridge.ts'

// Only stable catalog keys travel in a share link. Never persist a model URL,
// firmware setting, generated HTML or a compatibility verdict from the sender.
export const localKey = 'ps:build:v1'
const slotName = /^[A-Za-z0-9._-]{1,36}$/
type EncodedSelection = Omit<
  BuildConfig,
  'routing' | 'gpus' | 'cards' | 'fans' | 'rotors' | 'disks' | 'adapters'
> & {
  routing?: unknown
  gpus?: Parameters<typeof withGpus>[1]
  cards?: Parameters<typeof withCards>[1]
  fans?: Parameters<typeof withFans>[1]
  rotors?: Parameters<typeof rotorList>[0]
  disks?: Parameters<typeof driveList>[0]['disks']
  adapters?: Parameters<typeof rackList>[0]['adapters']
}
// Shared URLs and browser storage can contain compact tuples, old formats, or malformed values.
// Only copy fields after validation, including the per-device list decoders below.
export function sanitize(input: unknown, previous?: BuildConfig): BuildConfig {
  const out: BuildConfig = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out
  const value = input as EncodedSelection
  for (const k of roles)
    if (typeof value[k] === 'string' && /^[a-z0-9_-]{1,96}$/i.test(value[k])) out[k] = value[k]
  for (const k of roles)
    if (out[k] && finishId(value.finishes?.[k])) (out.finishes ??= {})[k] = value.finishes?.[k]
  if (value.count != null && [1, 2, 4, 6, 8].includes(value.count)) out.count = value.count
  if (out.memory && (out.count == null || out.count === 2)) {
    const pair = value.dimmPair
    if (
      out.board &&
      Array.isArray(pair) &&
      pair.length === 2 &&
      pair[0] !== pair[1] &&
      pair.every((id) => typeof id === 'string' && slotName.test(id))
    )
      out.dimmPair = [...pair]
    const option = value.memoryBridge
    if (option === 'off' || (option !== undefined && Number.isInteger(option) && option >= 0 && option < 32))
      out.memoryBridge = option
  }
  if (
    out.board &&
    out.memory &&
    out.count === 1 &&
    typeof value.dimmSlot === 'string' &&
    slotName.test(value.dimmSlot)
  )
    out.dimmSlot = value.dimmSlot
  for (const k of ['drive', 'second'] as const)
    if (
      out[k] &&
      typeof value[(k + 'Slot') as 'driveSlot' | 'secondSlot'] === 'string' &&
      diskSlot(value[(k + 'Slot') as 'driveSlot' | 'secondSlot'])
    )
      out[(k + 'Slot') as 'driveSlot' | 'secondSlot'] = value[(k + 'Slot') as 'driveSlot' | 'secondSlot']
  if (out.board && value.boardCards && typeof value.boardCards === 'object') {
    const entries = Object.entries(value.boardCards)
      .filter(([id, on]) => slotName.test(id) && typeof on === 'boolean')
      .slice(0, 8)
    if (entries.length) out.boardCards = Object.fromEntries(entries)
  }
  if (out.board && typeof value.omitCard === 'boolean') out.omitCard = value.omitCard
  if (out.chassis && typeof value.rearMount === 'string' && slotName.test(value.rearMount))
    out.rearMount = value.rearMount
  if (out.chassis && typeof value.psuMount === 'string' && slotName.test(value.psuMount))
    out.psuMount = value.psuMount
  if (out.chassis && typeof value.riserMount === 'string' && slotName.test(value.riserMount))
    out.riserMount = value.riserMount
  if (out.chassis && validProfileId(value.caseProfile)) out.caseProfile = value.caseProfile
  if (out.chassis && validProfileId(value.caseEdition)) out.caseEdition = value.caseEdition
  if (out.chassis) Object.assign(out, chassisSettings(value))
  if (out.chassis && Array.isArray(value.removedFans)) {
    const seats = [
      ...new Set(value.removedFans.filter((id) => typeof id === 'string' && slotName.test(id))),
    ].slice(0, 16)
    if (seats.length) out.removedFans = seats
  }
  if (out.chassis && sideSamples.some((item) => item.id === value.sideTest)) out.sideTest = value.sideTest
  for (const k of ['hoseBend', 'wireBend'] as const)
    if (value[k] != null && Number.isFinite(value[k]) && value[k] >= 1 && value[k] <= 90)
      out[k] = Math.round(value[k] * 10) / 10
  if (out.chassis && value.freeRoute === true) out.freeRoute = true
  if (value.gpuCable === 'custom') out.gpuCable = 'custom'
  if (value.hideWires === true) out.hideWires = true
  if (out.fan && out.chassis && value.reverseFan === true) out.reverseFan = true
  if (out.cooler && typeof value.insert === 'string' && slotName.test(value.insert)) out.insert = value.insert
  if (out.cooler && out.chassis) {
    if (typeof value.rail === 'string' && slotName.test(value.rail)) out.rail = value.rail
    if (value.railOffset != null && Number.isFinite(value.railOffset) && Math.abs(value.railOffset) <= 2000)
      out.railOffset = +value.railOffset.toFixed(4)
    if (value.flipRail === true) out.flipRail = true
  }
  if (out.gpu && out.board && typeof value.gpuSlot === 'string' && slotName.test(value.gpuSlot))
    out.gpuSlot = value.gpuSlot
  if (out.gpu && value.gpus) Object.assign(out, withGpus(out, value.gpus))
  if (out.gpu && out.chassis) {
    if (typeof value.gpuRail === 'string' && slotName.test(value.gpuRail)) out.gpuRail = value.gpuRail
    if (
      value.gpuRailOffset != null &&
      Number.isFinite(value.gpuRailOffset) &&
      Math.abs(value.gpuRailOffset) <= 2000
    )
      out.gpuRailOffset = +value.gpuRailOffset.toFixed(4)
    if (value.flipGpuRail === true) out.flipGpuRail = true
  }
  if (out.fan && value.bareFan === true) out.bareFan = true
  if (out.fan && out.chassis) {
    if (typeof value.fanSlot === 'string' && slotName.test(value.fanSlot)) out.fanSlot = value.fanSlot
    if (value.fanCount === 2) out.fanCount = 2
  }
  if (out.cooler && value.pumpTurn != null && [0, 1, 2, 3].includes(value.pumpTurn))
    out.pumpTurn = value.pumpTurn
  if (out.cooler && value.coolerTurn != null && [0, 2].includes(value.coolerTurn))
    out.coolerTurn = value.coolerTurn
  if (value.singleFan === true && out.cooler) out.singleFan = true
  if (out.cooler && typeof value.coolerPosition === 'string' && slotName.test(value.coolerPosition))
    out.coolerPosition = value.coolerPosition
  if (
    out.cooler &&
    value.towerLifts &&
    typeof value.towerLifts === 'object' &&
    !Array.isArray(value.towerLifts)
  ) {
    const lifts = Object.entries(value.towerLifts).filter(
      ([site, mm]) =>
        slotName.test(site) &&
        !Object.hasOwn(Object.prototype, site) &&
        Number.isFinite(mm) &&
        mm > 0 &&
        mm <= 200,
    )
    if (lifts.length) out.towerLifts = Object.fromEntries(lifts.slice(0, 8))
  }
  const rotors = rotorList(value.rotors, out)
  if (rotors.length) out.rotors = rotors
  if (value.fullM2 === true) out.fullM2 = true
  const data = withCards(
    out.chassis && Array.isArray(value.fans) ? withFans(out, value.fans) : out,
    value.cards,
  )
  // Only clean up stale seats on edits that carry over the old preferences.
  // An imported or restored plan describes its own hardware and socket names.
  if (Object.hasOwn(value, 'routing')) {
    const prior = previous?.routing === value.routing ? previous : undefined
    const routing = routingSettings(value.routing, data, prior)
    if (routing) data.routing = routing
  }
  if (Array.isArray(value.disks) || Array.isArray(value.adapters))
    return withStorage(data, driveList(value), rackList(value))
  return data
}
export function encode(value: BuildConfig) {
  return (
    '#build/list/' +
    encodeURIComponent(
      JSON.stringify(packRotors(packGpus(packCards(packStorage(packFans(sanitize(value))))))),
    )
  )
}
export function decode(s?: string) {
  if (!s) return null
  try {
    if (
      s?.length < 2400 ||
      (s?.length <= 32768 && /%22(?:fans|disks|adapters|cards|gpus|rotors|towerLifts|routing)%22/.test(s))
    ) {
      const v: unknown = JSON.parse(decodeURIComponent(s))
      if (v && typeof v === 'object' && !Array.isArray(v)) return sanitize(v)
    }
  } catch {}
  return null
}
function isChassis(info: InventoryRow['info']): info is ChassisInfo {
  return 'formats' in info || ('mounts' in info && !!info.mounts && 'psu' in info.mounts)
}
export function replace(value: BuildConfig, k: PrimaryRole, id: string | undefined, index?: Inventory) {
  const next = { ...value, [k]: id }
  // An explicit edit may release an obsolete seat. Importing a saved
  // list still checks the pinned seat exactly, including its conflicts.
  if (k === 'psu' && value[k] !== id && value.psuMount && id && index) {
    const item = value.chassis && index.lookup.get(value.chassis)
    const power = index.lookup.get(id)
    const p = power && 'factor' in power.info ? power.info : undefined
    if (item && isChassis(item.info) && powerKnown(p)) {
      const h = caseEquipment(
        selectCaseProfile(item.info, value.caseProfile, value.caseEdition, value.finishes?.chassis),
        item.product?.assembly?.hash,
        p,
      )
      const mounts = powerPositions(h)
      const selected = mounts.find((m) => m.id === value.psuMount)
      if ((!selected || !matchesPowerPosition(selected, p)) && mounts.some((m) => matchesPowerPosition(m, p)))
        delete next.psuMount
    }
  }
  if (next.finishes && value[k] !== id) {
    next.finishes = { ...next.finishes }
    delete next.finishes[k]
  }
  if (k === 'board') {
    delete next.dimmSlot
    delete next.dimmPair
    if (next.memoryBridge !== 'off') delete next.memoryBridge
    delete next.omitCard
    delete next.boardCards
    delete next.gpuSlot
    if (next.gpus) next.gpus = gpuList(value).map(({ id, key }) => ({ id, key }))
    if (!next.driveSlot?.includes('/')) delete next.driveSlot
    if (!next.disks && !next.secondSlot?.includes('/')) delete next.secondSlot
    delete next.fullM2
  }
  if (k === 'fan' || k === 'chassis') {
    if (next.fans && k === 'chassis') delete next.fan
    delete next.fans
    delete next.bareFan
  }
  if (k === 'gpu' || k === 'chassis') {
    delete next.gpuRail
    delete next.gpuRailOffset
    delete next.flipGpuRail
  }
  if (k === 'gpu' && id !== value.gpu && value.gpu)
    retargetDisks(next, 'gpu/gpu/', !id ? gpuList(value)[0]?.key : undefined)
  if (k === 'gpu' && !id && value.gpus) {
    const [first, ...extra] = gpuList(value)
    if (first) {
      next.gpu = first.id
      next.gpuSlot = first.slot
      next.gpus = extra
    }
  }
  if (k === 'cooler' || k === 'chassis') {
    delete next.flipRail
    delete next.railOffset
    if (k === 'chassis') delete next.freeRoute
    delete next.rail
  }
  if (k === 'chassis') {
    delete next.sideTest
    delete next.hubOffset
    delete next.slideOffsets
    delete next.removedTrays
    delete next.removedFans
    delete next.psuMount
    delete next.riserMount
    delete next.caseProfile
    delete next.caseEdition
    delete next.rearMount
  }
  if (k === 'chassis' || k === 'fan') {
    delete next.fanSlot
    delete next.reverseFan
    delete next.fanCount
  }
  if (k === 'cooler') {
    delete next.coolerTurn
    delete next.pumpTurn
    delete next.insert
    delete next.singleFan
    delete next.coolerPosition
    delete next.towerLifts
    if (next.fanSlot === 'cooler') delete next.fanSlot
    if (next.fans)
      return sanitize(
        withFans(
          next,
          next.fans.filter((c) => c.slot !== 'cooler'),
        ),
        value,
      )
  }
  if (k === 'memory') {
    delete next.count
    delete next.dimmPair
    delete next.memoryBridge
  }
  if (k === 'second' && value.disks) {
    const disks: NewMount[] = driveList(value)
    disks.splice(0, 1, ...(id ? [{ id, key: disks[0]?.key }] : []))
    return sanitize(withStorage(next, disks), value)
  }
  if (k === 'drive' || k === 'second') delete next[k === 'drive' ? 'driveSlot' : 'secondSlot']
  return sanitize(next, value)
}

const cut = (v: number) => Math.round(v * 10) / 10
function supports(v: DriveInfo, d: DiskSlot) {
  return (
    (!driveUsesSata(v) || d.sata) &&
    isM2Size(v.format) &&
    DriveSize.has(d.formats, v.format) &&
    !(v.dual && d.singleOnly) &&
    !(v.heatsink && d.noSink)
  )
}
function bestSlot(v: DriveInfo, d: DiskSlot, board: BoardInfo) {
  // Prefer an independent link, then match link speed. Keep distinct sockets.
  return (
    (d.name === board.usbShare || board.gpuShare?.includes(d.name) ? 50 : 0) +
    (d.accessory ? 80 : d.sharedUnknown ? 45 : d.back ? 4 : d.singleOnly ? 5 : 0) +
    (v.gen ? Math.max(0, v.gen - d.gen) * 3 : 0) +
    (driveUsesSata(v) ? 0 : d.sata ? 1 : 0) +
    (4 - d.width) * 2
  )
}
function mountDisks(ctx: FitContext & { b?: BoardInfo }) {
  const { b, config, add, fit, unplaced } = ctx
  const used = new Set<string>()
  const state = (fit.storage = storageLayout(ctx))
  const rank = (u: SelectedDrive) =>
    u.choice.slot ? -1 : b?.slots?.filter((s) => supports(u.row.info, s)).length || 99
  const units = state.units
    .filter((u): u is SelectedDrive => !!u.row && DriveForm.is(u.row.info.form, DriveForm.M2))
    .sort((a, b) => rank(a) - rank(b))
  for (const u of units) {
    const k = u.role,
      d = u.row.info
    const issue = (level: IssueLevel, short: string, text: string, url = b?.diskUrl) => {
      if (level === 'bad') u.reason = text
      add(
        level,
        ['board', k],
        short,
        (u.role === 'second' && units.length > 2 ? u.row.name + ' · ' : '') + text,
        url,
        k,
      )
    }
    if (u.choice.slot === 'pending') {
      u.reason = '待分配盘位'
      issue('check', '未选盘位', u.reason)
      continue
    }
    if (d.optaneHybrid) {
      issue(
        'check',
        '需要 Optane 双设备支持',
        '此盘使用 ×2 + ×2 分拆，普通 NVMe ×4 插座不保证识别两款设备。需核对平台和 RST。',
      )
      continue
    }
    const manual = u.choice.slot
    const disabled = (key: string) =>
      (config.omitCard && b?.extension?.slots?.includes(key) && b.extension) ||
      fit.expansion.accessories.find((ex) => ex.omitted && ex.slots.includes(key))
    const daughter = manual
      ? state.positions.find((p) => p.card && p.m2 && p.id === manual)
      : !b?.slots?.some((s) => supports(d, s) && !disabled(s.name) && !used.has(s.name)) &&
        state.positions.find((p) => p.card && p.m2 && !used.has(p.id) && !mismatch(p, d))
    if (daughter && daughter.m2) {
      const slot = daughter.m2
      const reason = used.has(slot.name) ? '该卡位已有硬盘。' : mismatch(daughter, d)
      if (reason) {
        issue('bad', daughter.label + ' · 未装入', reason)
      } else {
        used.add(slot.name)
        if (daughter.tailNote) u.install = daughter.tailNote
        u.m2 = {
          slot,
          link:
            (slot.gen ? 'Gen ' + Math.min(d.gen || slot.gen, slot.gen) + ' ' : '') +
            (slot.width ? '×' + slot.width : '卡端') +
            ' · 上行待核对',
          manual: !!manual,
        }
        if (!slot.gpu)
          issue(
            'check',
            daughter.label + ' · ' + daughter.location,
            '已分配扩展卡上的盘位，需核对卡端固件和上行链路。',
          )
      }
      continue
    }
    if (!b?.slots?.length) {
      if (b) issue('check', '盘位尚未核实', '缺少完整的长度和协议支持表。')
      continue
    }
    const candidates = b.slots
      .filter((s) => supports(d, s) && !disabled(s.name))
      .sort((a, c) => bestSlot(d, a, b) - bestSlot(d, c, b))
    const slot = manual ? b.slots.find((s) => s.name === manual) : candidates.find((s) => !used.has(s.name))
    let error: string | undefined
    if (!slot) {
      if (manual) error = manual + ' 不在当前板的接口表中。'
      else if (candidates.length) error = '合适的盘位已占用，调整另一块盘的位置。'
      else if (driveUsesSata(d) && !b.slots.some((s) => s.sata)) error = '此板没有支持 SATA 协议的 M.2 盘位。'
      else error = '本板没有可用的 ' + d.format + ' 固定点和协议组合。'
    } else if (disabled(slot.name)) error = slot.name + ' 位于已取下的 ' + disabled(slot.name)?.name + ' 上。'
    else if (used.has(slot.name)) error = slot.name + ' 已装另一块盘。'
    else if (!isM2Size(d.format) || !DriveSize.has(slot.formats, d.format))
      error = slot.name + ' 仅支持 ' + slot.formats.join(' / ') + '，不能固定 ' + d.format + '。'
    else if (driveUsesSata(d) && !slot.sata) error = slot.name + ' 只支持 PCIe，当前盘为 M.2 SATA。'
    else if ((slot.singleOnly && d.dual) || (slot.noSink && d.heatsink))
      error = slot.name + ' 竖卡仅支持单面、无散热片的 SSD。'
    if (error || !slot) {
      issue(
        'bad',
        '没有可用盘位',
        error + (candidates.length ? ' 可选 ' + candidates.map((c) => c.name).join('、') + '。' : ''),
      )
      continue
    }
    if (slot.back) issue('check', '背面净空', '检查主板托盘、开孔和 SSD 背面的安全间隙。')
    if (slot.singleOnly && !d.single)
      issue('check', '需核实单面封装', '只有单面无散热片的 2280 模组可装入竖卡。')
    if (d.heatsink) issue('check', '自带散热片', '不能叠加主板散热盖，需核对相邻显卡、叠层与托盘净空。')
    if (slot.singleOnly)
      issue('note', '竖卡安装顺序', '先接 24 针电源，再装 5-in-1 竖卡。单面 2280 不带散热片。')
    if (slot.accessory)
      issue('check', '需要 ' + slot.accessory, '该位置在随附扩展卡上，需安装扩展卡才可使用。')
    const warning = b.rules?.slotWarnings?.[slot.name]
    const allocation = b.rules?.slotAllocation?.[slot.name]
    if (warning) issue('warn', ...warning)
    const split = slot.name === b.usbShare
    const width = split && !config.fullM2 ? 2 : slot.width
    const link = driveUsesSata(d)
      ? 'SATA 6 Gb/s'
      : 'Gen' + Math.min(d.gen || slot.gen, slot.gen) + ' ×' + width
    used.add(slot.name)
    u.m2 = { slot, link, manual: !!manual, split }
    if (k === 'drive' || u === state.units.find((a) => a.role === 'second')) fit[k] = u.m2
    if (split) {
      let text = config.fullM2
        ? '双口 USB4 的 40 Gb/s 功能停用。' + (b.rules?.usbFallback || '低速回退模式待核。')
        : '自动分配给盘和 USB4 控制器各两条 PCIe 通道。'
      issue('warn', slot.name + ' 与 USB4 共享', text + ' ' + (b.hint || ''))
    } else if (allocation) issue('warn', ...allocation)
    else if (!driveUsesSata(d) && ((d.gen != null && d.gen > slot.gen) || width < 4))
      issue('warn', '盘位协商至 ' + link, '盘的额定接口为 ' + d.bus + '。')
    else
      issue(
        'ok',
        slot.name + ' · ' + link,
        slot.origin + ' 提供上行连接，已核对协议和 ' + d.format + ' 固定点。',
      )
  }
  // Use the set of successfully seated drives on THIS card, independent
  // of install order or identical SKUs installed on another card.
  for (const card of fit.expansion.cards) {
    const attached = state.units.filter(
      (u): u is SelectedDrive & { m2: FittedDisk } => !!u.row && !!u.m2 && u.m2.slot.card === card.key,
    )
    const support = attached.find((u) => u.install)?.install
    if (support)
      add(
        'check',
        ['aic', ...new Set(attached.map((u) => u.role))],
        (card.socket?.id ?? card.key) + ' · 盘尾需独立支撑',
        support,
        card.row?.url,
        'aic',
      )
    const populated = new Set(attached.map((u) => u.m2.slot.id))
    const changed: (string | undefined)[] = []
    for (const unit of attached) {
      const port = unit.m2.slot
      if (!port.width || !port.sharedWidth || !port.sharesWith?.some((id) => populated.has(id))) continue
      const width = Math.min(port.width, port.sharedWidth)
      unit.m2.width = width
      unit.m2.link =
        (port.gen ? 'Gen ' + Math.min(unit.row.info.gen || port.gen, port.gen) + ' ' : '') +
        '×' +
        width +
        ' · 卡内共享'
      changed.push(port.label || port.id)
    }
    if (changed.length)
      add(
        'warn',
        ['aic', 'second', ...(attached.some((u) => u.role === 'drive') ? ['drive'] : [])],
        (card.socket?.id ?? card.key) + ' · 卡内通道共享',
        changed.join('、') +
          ' 按当前占用降为 ×' +
          attached.find((u) => u.m2.width)?.m2.width +
          '。所有卡上设备仍共享同一上行链路。',
        card.row?.url,
        'aic',
      )
  }
  syncStorage(fit, unplaced)
  for (const link of b?.rules?.sharedLinks || []) {
    if (link.slots.every((slot) => used.has(slot)))
      add(
        'warn',
        ['board', 'drive', 'second'],
        link.caption,
        link.explanation,
        b?.manual + (link.page ? '#page=' + link.page : ''),
        'second',
      )
  }
  if (b?.gpuShare?.length && fit.expansion.gpu?.socket?.primary !== false) {
    const on = b.gpuShare.filter((name) => used.has(name))
    if (on.length) {
      fit.pegWidth = 8
      const cut = b.rules?.secondaryLaneCut
      const behavior = cut
        ? used.has(cut)
          ? '第二长槽停用。'
          : '第二长槽保留 ×4。'
        : b.rules?.verifySingleShare && on.length === 1
          ? '单盘自动拆分行为需核对 BIOS。'
          : '主槽降至 ×8。'
      add(
        'warn',
        ['board', 'gpu', ...new Set(units.filter((u) => on.includes(u.position ?? '')).map((u) => u.role))],
        '显卡长槽预留 ×8',
        on.join('、') + ' 与主槽共享。' + behavior + ' ' + (b.hint || ''),
        b?.diskUrl,
        units.find((u) => on.includes(u.position ?? ''))?.role,
      )
    }
    const uncertain = b.rules?.uncertainWidthIfAlone
    if (!on.length && uncertain && used.has(uncertain)) {
      fit.pegWidth = null
      add(
        'check',
        ['board', 'gpu', ...new Set(units.filter((u) => u.position === uncertain).map((u) => u.role))],
        '核对主槽协商宽度',
        uncertain + ' 属于显卡共享组。手册未单列只启用该盘的分配。',
        b?.diskUrl,
      )
    }
  }
  reconcileExpansion(fit, used, add, unplaced)
}
// A multi-layout chassis in the picker is compatible if *any* of its
// assemblies accepts this parts list. Rank by missing hardware first, then
// confirmed case conflicts. Preserve declaration order for equivalent fits.
// Never reinterpret a saved list or an explicit choice from the atlas.
export function caseCandidate(index: Inventory, config: BuildConfig, id: string, profileId?: string) {
  const base = config.chassis === id ? config : replace(config, 'chassis', id)
  const row = index.lookup.get(id)
  if (row?.role !== 'chassis') return { choice: base }
  const chassis = row.info
  if (profileId && validProfileId(profileId)) return { choice: changeCaseProfile(base, chassis, profileId) }
  const modes = caseProfiles(chassis)
  if (config.chassis === id || !modes.length) return { choice: base }
  let best: { choice: BuildConfig; test: Evaluation; missing: number; bad: number } | undefined
  for (const option of modes) {
    const choice = { ...base, caseProfile: option.id }
    const test = evaluate(index, choice)
    const missing = test.unplaced.size
    const bad = test.issues.filter((i) => i.level === 'bad' && i.keys.includes('chassis')).length
    if (!best || missing < best.missing || (missing === best.missing && bad < best.bad))
      best = { choice, test, missing, bad }
    if (!missing && !bad) break
  }
  return best ?? { choice: base }
}

export function evaluate(index: Inventory, config: BuildConfig, memorySeats?: MemorySeats): Evaluation {
  const base = evaluateLayout(index, config, memorySeats)
  for (const pumpTurn of alternatePumpTurns(base, config)) {
    const alt = evaluateLayout(index, { ...config, pumpTurn }, memorySeats)
    if (
      alt.fit.coolerTurn !== pumpTurn ||
      alt.unplaced.size ||
      alt.counts.bad ||
      !alt.fit.case?.loop ||
      !base.fit.case?.loop ||
      alt.fit.case.loop.id !== base.fit.case.loop.id ||
      alt.fit.case.loop.flip !== base.fit.case.loop.flip
    )
      continue
    alt.fit.pumpAutoClearance = true
    return alt
  }
  return base
}
// A close dimensional fit does not establish compatibility with a keyed
// opening, a bespoke retention plate, or a PSU with a replacement cover.
// Check the installed variant IDs. A manufacturer's optional list of
// examples (gpuSupport) is deliberately not a restriction.
function checkModelLimits(
  h: ChassisInfo,
  rows: SelectedRows,
  fit: FitState,
  unplaced: Set<string>,
  add: ReportIssue,
) {
  const limits = h.modelLimits || {}
  const noSlots = h.mounts?.gpu?.slots === 0
  const external = h.mounts?.psu?.external === true
  if (!h.modelLimits && !noSlots && !external) return
  const excluded = new Set<string>()
  const ref = h.activeProfile?.url || h.manual || rows.chassis?.url
  const check = (role: 'board' | 'psu' | 'gpu' | 'cooler', label: string, card?: MountedGpu) => {
    const rule = limits[role]
    const row = card ? card.row : rows[role]
    if (!row) return
    const absent = (role === 'gpu' && noSlots) || (role === 'psu' && external)
    if (!absent && (!rule || rule.ids.includes(row.id))) return
    if (absent) label = role === 'gpu' ? '机箱没有独立显卡槽位' : '机箱使用外置直流电源'
    const key = card?.assetKey || role
    const slot = card?.socket?.id
    const reason = (slot ? slot + ' · ' : '') + label
    excluded.add(key)
    unplaced.add(key)
    if (card) {
      card.place = false
      card.reason = label
    }
    add(
      'bad',
      [role, 'chassis'],
      reason,
      absent
        ? role === 'gpu'
          ? '请选择带核显的处理器，并移除独立显卡。'
          : '请移除机内电源，核对外置电源与直流输入座。'
        : '此布局仅支持以下型号。' + rule?.label,
      ref,
      role,
    )
  }
  check('board', '主板型号与机架不匹配')
  check('psu', '电源型号与支架不匹配')
  check('cooler', '此机箱需要配套散热器')
  check('gpu', '显卡型号与固定架不匹配', fit.expansion.gpu)
  for (const card of fit.expansion.gpus) check('gpu', '显卡型号与固定架不匹配', card)
  const max = limits.maxMemoryHeight
  if (max && rows.memory) {
    const height = fit.memoryBridge?.height ?? rows.memory.info.height
    if (!Number.isFinite(height)) {
      add('check', ['memory', 'chassis'], '内存高度待核对', '机箱内存限高 ' + max + ' mm。', ref)
    } else if (height > max) {
      unplaced.add('memory')
      add(
        'bad',
        ['memory', 'chassis'],
        '内存超过机箱限高',
        '内存高度 ' + height + ' mm，机箱内存限高 ' + max + ' mm。',
        ref,
      )
    }
  }
  return excluded
}

function evaluateLayout(
  index: Inventory,
  config: BuildConfig,
  memorySeats?: MemorySeats,
  rejectedSteps?: RejectedSteps,
  bridgeHeight?: number,
): Evaluation {
  if (config?.disks || config?.adapters) config = withStorage(config, driveList(config), rackList(config))
  if (config?.fans) config = withFans(config, config.fans)
  const rows: SelectedRows = {},
    v: Selection = {},
    issues: InstallIssue[] = [],
    unplaced = new Set<string>(),
    fit: FitState = {
      pegWidth: 16,
      count: 0,
      expansion: {
        boardKey: '',
        cards: [],
        gpus: [],
        accessories: [],
        slots: [],
        deep: false,
        firstPosition: 1,
        occupied: [],
      },
      storage: { units: [], positions: [], adapters: [], catalog: [], budget: [], banks: [], drivePower: 0 },
    }
  const add: ReportIssue = (level, keys, label, text, url, jump = keys[0], source) =>
    issues.push({ level, keys, label, text, url, jump, ...(source === 'observedContact' ? { source } : {}) })
  for (const k of roles) {
    const row = index.lookup.get(config[k] ?? '')
    if (!row || !index.groups[k].some((entry) => entry === row)) {
      if (config[k]) add('check', [k], '型号未载入', '这个版本的图鉴没有 ' + config[k] + '，可以替换或移除。')
      continue
    }
    Object.assign(rows, { [k]: row })
    Object.assign(v, { [k]: row.info })
  }
  if (v.chassis) {
    v.chassis = caseEquipment(
      selectCaseProfile(v.chassis, config.caseProfile, config.caseEdition, config.finishes?.chassis),
      rows.chassis?.product?.assembly?.hash,
      v.psu,
    )
    const position = riserPosition(v.chassis, config)
    if (position && (position.maxGpu || position.gpuD)) {
      const h = v.chassis
      v.chassis = { ...h }
      for (const field of ['maxGpu', 'gpuD'] as const)
        if (position[field] != null && Number.isFinite(position[field]) && position[field] > 0)
          v.chassis[field] = Math.min(h[field] ?? position[field], position[field])
    }
    if (config.caseProfile && v.chassis.activeProfile?.id !== config.caseProfile)
      add(
        'check',
        ['chassis'],
        '安装模式已失效',
        '当前模型不含此模式，已按默认布局复核。请重新选择安装方式。',
      )
  }
  if (v.chassis?.removable?.length || v.chassis?.fanHub?.adjustment) {
    const occupied = new Set(
      [
        config.driveSlot,
        ...driveList(config).map((d) => d.slot),
        ...rackList(config).map((d) => d.slot),
      ].filter((s): s is string => !!s && typeof s === 'string'),
    )
    const power = v.psu && v.chassis.mounts?.psu && powerPosition(v.chassis, config, v.psu)
    v.chassis = adjustChassis(
      v.chassis,
      config,
      occupied,
      add,
      power && v.psu && { mount: power.id, depth: v.psu.size[0] },
    )
  }
  // An orientation is a rigid rotation about the socket, independent of
  // daughtercard selection, fan setting, and case installation.
  if (v.cooler?.modules) {
    const selected = selectCoolerModule(v.cooler, config.insert)
    fit.insert = selected.current
    v.cooler = selected.info
  }
  const socket = v.cpu?.socket || v.board?.socket
  if (v.cooler) {
    const mounted = selectMountKit(v.cooler, socket)
    v.cooler = mounted.info
    if (mounted.current?.replaceILM === true && v.board && CpuSocket.is(v.board.socket, socket)) {
      fit.removeILM = true
      add(
        'check',
        ['board', 'cooler'],
        '需更换原装压框',
        '使用散热器随附的接触框，保留插座背板。请核对安装说明、螺钉规格和框边元件净空。',
        v.cooler.manual || rows.cooler?.url,
      )
    }
    if (
      mounted.current &&
      CpuSocket.has([CpuSocket.AM4, CpuSocket.AM5], socket) &&
      mounted.current.retainClips !== true
    )
      fit.removeSocketClips = true
    if (mounted.missing && CpuSocket.has(v.cooler.sockets, socket))
      add(
        'check',
        ['cooler', 'board'],
        '扣具位置待核',
        '此插座适用的扣具没有完整装配基准。图中隐藏其他平台的扣具，只展示冷头位置。',
        v.cooler.manual || rows.cooler?.url,
      )
  }
  const turns = v.cooler?.mountTurns
  if (v.cooler?.radiator && Array.isArray(turns) && turns.length) {
    const pose = config.pumpTurn ?? config.coolerTurn
    const n = pose != null && turns.includes(pose) ? pose : turns[0]!
    if (pose != null && n !== pose)
      add(
        'check',
        ['cooler'],
        '所选出管方向不可用',
        '模型包未提供 ' + pose * 90 + '° 装法，已按 ' + n * 90 + '° 展示和检查。可在冷头设置中选择可用方向。',
        rows.cooler?.url,
        'cooler',
      )
    v.cooler = { ...v.cooler, turns: n }
    fit.coolerTurn = n
  } else if (v.cooler && Array.isArray(turns) && turns.includes(0)) {
    // A one-way mounting kit still has a physical pose and a clearance survey.
    const n = config.coolerTurn === 2 && turns.includes(2) ? 2 : 0
    v.cooler = { ...v.cooler, turns: n }
    fit.coolerTurn = n
  }
  if (
    v.cooler?.frontFan ||
    v.cooler?.mountPositions?.length ||
    v.cooler?.fanSites?.some?.((s) => s?.heightAdjust)
  ) {
    const framed =
      v.memory?.bridge && (config.count || v.memory.kit || 2) === 2 && config.memoryBridge !== 'off'
    const height = bridgeHeight ?? (framed ? v.memory?.bridge?.top : v.memory?.height)
    v.cooler = towerLayout(v.cooler, socket, height, config, {
      board: v.board,
      memory: v.memory,
      summary: rows.memory?.product?.assembly,
      index,
    })
  }
  if (config.rotors) arrangeRotors(index, config, v, rows, fit, add)
  const stepped = registerStackSteps(v, config, rejectedSteps)
  if (config.fans) {
    fit.fanSet = fanInstances(index, config)
    const first = fit.fanSet.find((u) => u.row)
    if (first && !v.fan) {
      rows.fan = first.row
      v.fan = first.info
    }
  }
  if (v.fan) v.fan = fanVariant(v.fan, config.bareFan)
  const { cpu: c, board: b, memory: r, psu: p, gpu: g, cooler: t, chassis: h, fan: f } = v
  if (p && !powerKnown(p)) {
    add('check', ['psu'], '电源规格或尺寸待核对', '缺少完整的电源规格或尺寸，暂不装入。', rows.psu?.url)
    unplaced.add('psu')
  }
  fit.expansion = expansionLayout({ index, config, v, rows, add, unplaced })
  mountDisks({ v, b, rows, index, fit, config, add, unplaced })
  for (const ex of fit.expansion.accessories) {
    ex.uses = fit.storage.units.filter((u) => ex.slots.includes(u.position ?? ''))
    if (
      fit.expansion.gpu?.socket?.primary !== false &&
      ex.place &&
      ex.primaryWidth &&
      fit.pegWidth &&
      ex.primaryWidth < fit.pegWidth
    ) {
      fit.pegWidth = ex.primaryWidth
      if (v.gpu)
        add(
          'warn',
          ['board', 'gpu'],
          ex.name + ' · ' + ex.socket,
          '与显卡共享通道，主槽可用 ×' + ex.primaryWidth + '。',
          ex.url,
        )
    }
  }
  checkPegMount({ v, rows, fit, add, unplaced })
  fit.extension = expansionChoice(v, config, fit, rows)
  if (fit.coolerTurn != null && t && !t.radiator && turns?.includes(2) && fit.extension) {
    const alt = { ...v, cooler: { ...t, turns: 2 - fit.coolerTurn } }
    const second = expansionChoice(alt, config, fit, rows)
    // Never override an explicit pose. A bounding-box recommendation does
    // not inherit clearance figures from another CPU or another fan.
    if (
      !t.frontFit &&
      !t.airFit &&
      config.coolerTurn == null &&
      v.cpu &&
      fit.extension.coolerHits?.length &&
      second?.coolerClear
    ) {
      second.otherHits = fit.extension.coolerHits
      fit.extension = second
      fit.coolerTurn = alt.cooler.turns
      fit.coolerAuto = true
      v.cooler = alt.cooler
    } else
      fit.extension.otherHits =
        second?.coolerClear || second?.coolerHits?.length ? second.coolerHits : undefined
  }
  const count = config.count || r?.kit || 2,
    sp3 = CpuSocket.is(b?.socket, CpuSocket.SP3)
  const missing: string[] = (['board', 'cpu', 'memory', 'drive', 'cooler', 'psu', 'chassis'] as const).filter(
    (k) => !v[k] && !(k === 'psu' && h?.mounts?.psu?.external),
  )
  if (!g && c && !c.graphics && b && !sp3 && !b.buffered) missing.push('gpu')
  fit.count = count
  const absentSocket =
    c?.socket && !index.groups.board.some((board) => CpuSocket.same(board.info.socket, c.socket))
  if (c && !b) {
    unplaced.add('cpu')
    unplaced.add('cooler')
    if (absentSocket)
      add(
        'check',
        ['cpu', 'board'],
        '未安装 ' + c.socket + ' 主板模型',
        '已保留处理器。添加对应主板模型并核对支持清单后，才能在装机台定位。',
        rows.cpu?.url,
        'board',
      )
  }
  if (b && c) {
    const addr = b.qvl || b.spec
    if (!CpuSocket.of(b.socket) || !CpuSocket.of(c.socket))
      add('check', ['cpu', 'board'], '插座待确认', '双方的插座资料不完整。', addr)
    else if (!CpuSocket.same(c.socket, b.socket)) {
      add(
        'bad',
        ['cpu', 'board'],
        'CPU 插座不同',
        c.socket +
          ' 处理器无法装入 ' +
          b.socket +
          ' 主板。' +
          (absentSocket
            ? '当前图鉴中没有 ' + c.socket + ' 主板，已保留处理器供参考。'
            : '请选择同一插座的处理器。'),
        addr,
      )
      unplaced.add('cpu')
      unplaced.add('cooler')
    } else {
      const bios = rows.cpu && b.cpu?.[rows.cpu?.name]
      fit.bios = bios
      if (bios)
        add(
          bios === 'all' ? 'ok' : 'check',
          ['cpu', 'board'],
          bios === 'all' ? b.socket + ' · 支持表全版本' : '核对 BIOS ' + bios,
          rows.cpu?.name +
            (bios === 'all'
              ? ' 在此板全部已列 BIOS 版本中受支持。'
              : ' 的厂商支持表起始版本为 ' + bios + '。请核对实机固件，旧版本可能无法启动。'),
          addr,
        )
      else
        add(
          'check',
          ['cpu', 'board'],
          '待核实 CPU 清单',
          c.socket + ' 接口匹配，未核实该型号的最低 BIOS。请按完整 SKU 复核。',
          addr,
        )
    }
  }
  if (b && r) {
    const mem = (level: IssueLevel, label: string, text: string) =>
      add(level, ['memory', 'board'], label, text, b.memUrl || b.spec)
    const maxGB = (MemoryForm.is(r.kind, MemoryForm.ECC_RDIMM) && b.rdimmTotalGB) || b.maxGB
    // Keep measuring the physical height of legacy, untyped DIMMs.
    const shapeOnly =
      !r.kind && !b.memoryForms && MemoryType.same(b.type, r.type) && !!b.buffered === !!r.buffered
    if (shapeOnly) mem('check', '内存外形待核实', '未登记内存条外形，仅检查代际、缓冲类型和尺寸。')
    if (!shapeOnly && !acceptsMemory(b, r)) {
      mem(
        'bad',
        '内存类型不匹配',
        '主板需要 ' +
          b.type +
          (b.buffered ? ' ECC RDIMM 类模组' : ' 非缓冲内存') +
          '，当前为 ' +
          r.type +
          ' ' +
          r.kind +
          '。',
      )
      unplaced.add('memory')
    } else if (b.positions && count > b.positions) {
      mem('bad', '内存插槽不足', '主板只有 ' + b.positions + ' 个插槽，清单选了 ' + count + ' 条。')
      unplaced.add('memory')
    } else if (MemoryForm.is(r.kind, MemoryForm.ECC_RDIMM) && b.rdimmGB && r.gb > b.rdimmGB) {
      add(
        'bad',
        ['memory', 'board'],
        '单条容量超限',
        '此板普通 RDIMM 单条上限 ' + b.rdimmGB + ' GB。',
        b.spec,
      )
      unplaced.add('memory')
    } else if (maxGB && r.gb * count > maxGB) {
      mem('bad', '超出内存规格', '主板上限 ' + maxGB + ' GB，当前选择 ' + count * r.gb + ' GB。')
      unplaced.add('memory')
    } else {
      fit.dimm = { 1: b.one, 2: b.two, 4: b.four, 6: b.six, 8: b.eight }[count]
      if (r.bridge) chooseMemoryPair(b, config, fit, mem)
      if (count === 1 && b.one?.length === 1) {
        const slots = [b.one, b.two, b.four, b.six, b.eight]
          .filter((names): names is string[] => Array.isArray(names))
          .flat()
        fit.singleSlots = [...new Set(slots.filter((name) => slotName.test(name)))]
        if (config.dimmSlot && fit.singleSlots.includes(config.dimmSlot) && config.dimmSlot !== b.one[0]) {
          fit.dimm = [config.dimmSlot]
          fit.otherSlot = b.onePreferred !== false
          if (fit.otherSlot)
            mem(
              'warn',
              '仅作机械试装 · ' + config.dimmSlot,
              '单条应先装 ' +
                b.one[0] +
                '。当前槽位仅用于检查几何间距，请按主板手册安装，不能据此判断可启动。',
            )
        }
      }
      if (!fit.otherSlot && fit.dimm?.length === count)
        mem(
          'ok',
          r.gb * count + ' GB · ' + fit.dimm.join(' + '),
          (count === b.positions
            ? '插满全部内存槽。'
            : count === 1 && b.onePreferred === false
              ? '手册未指定单条优先槽。'
              : '按手册推荐顺序安装。') +
            (b.buffered ? '需保持缓冲类型一致。' : '高频 XMP / EXPO 仍需核实套条 QVL。'),
        )
      else if (!fit.otherSlot)
        mem(
          'check',
          '插法待确认',
          sp3 ? '单条插法未核对，建议双条安装在 C1 和 D1。' : '尚未取得此组合的插槽顺序。',
        )
      if (count >= 4 && !sp3 && !((b.channels ?? 0) >= count))
        mem(
          'check',
          '多条内存频率待核',
          '每通道插入两条时可用频率可能降低。核对 CPU 的通道配置和内存列表，分购套条不能保证混用稳定。',
        )
      if (r.clocked && CpuSocket.is(b.socket, CpuSocket.AM5))
        mem(
          'check',
          '核对时钟驱动器',
          'AM5 不能据 DDR5 直接判定 CUDIMM 可用。核实 BIOS、CPU 和 CKD 旁路模式。',
        )
      else if ((r.rate ?? 0) > 6400 || ((r.rate ?? 0) > 5600 && CpuSocket.is(b.socket, CpuSocket.AM5)))
        mem(
          'check',
          '标称频率需核实',
          '模组标称 ' + r.rate + ' MT/s。内存控制器、配置文件、插法与 QVL 共同决定实际速率。',
        )
    }
  }
  clearCoolerTurn(v, rows, fit, config)
  if (r?.modules || r?.bridge) {
    const model = rows.board?.product
    const frame = b && model?.data && boardFrame({ profile: model.profile, data: model.data }, b)
    const zones = b && t && coolerParts(v, config, [0, 0, 0])?.zones
    assessMemoryKit({ v, rows, fit, config, add, unplaced }, frame, zones, memorySeats)
  }
  if (t) {
    const mount = c?.socket || b?.socket
    if (mount && !CpuSocket.has(t.sockets, mount)) {
      add(
        'bad',
        ['cooler', c ? 'cpu' : 'board'],
        '散热器扣具不符',
        '此款适配 ' + t.sockets.join(' / ') + '，不能按 ' + mount + ' 安装。',
        rows.cooler?.url,
      )
      unplaced.add('cooler')
    }
    const ramHeight = fit.memoryBridge?.height ?? r?.height
    const framed = fit.memoryBridge?.active || fit.memoryBridge?.pending
    const front = t.frontFit
    if (front && bridgeHeight == null && fit.memoryBridge && ramHeight !== front.ramHeight)
      return evaluateLayout(index, config, memorySeats, rejectedSteps, ramHeight)
    const single = front?.single ?? config.singleFan
    const limit = front && t.frontFan ? t.frontFan.ramLimit : 59
    const baseClearance = front && t.frontFan ? t.frontFan.ramBase : 32
    const source = t.frontFan?.source || t.rule || rows.cooler?.url
    fit.raise =
      front?.raise ??
      (ramHeight != null && r && t.dual && !single ? Math.max(0, cut(ramHeight - baseClearance)) : 0)
    fit.air = cut(t.size[2] + (front ? 0 : fit.raise))
    for (const slide of t.airFit?.slides || []) {
      if (!slide.need) continue
      const blocked = slide.need > slide.raise + 1e-6
      const where = slide.slots?.join('、') || '内存槽位置待核，保守估算'
      add(
        blocked ? 'bad' : 'warn',
        ['cooler', 'memory'],
        slide.label + (blocked ? '夹具行程不足' : '上移 ' + slide.raise + ' mm'),
        where +
          '。内存高 ' +
          ramHeight +
          ' mm，原位净空 ' +
          slide.base +
          ' mm。' +
          (blocked ? '仍缺 ' + cut(slide.need - slide.raise) + ' mm。' : '散热器总高 ' + fit.air + ' mm。'),
        slide.source || source,
      )
      if (blocked) unplaced.add('cooler')
    }
    if (
      t.dual &&
      ((ramHeight != null && ramHeight > limit) || (front?.need != null && front.need > fit.raise))
    ) {
      add(
        'bad',
        ['cooler', 'memory'],
        '鳍片下净空不足',
        rows.cooler?.name +
          ' 的鳍片下预留 ' +
          limit +
          ' mm。' +
          (framed ? '可拆下内存散热架后重新核对。' : ''),
        source,
      )
      unplaced.add('cooler')
    }
    if (t.dual && r)
      add(
        fit.raise ? 'warn' : 'note',
        ['cooler', 'memory'],
        fit.raise ? '前风扇上移 ' + fit.raise + ' mm' : single ? '单风扇模式' : '前风扇原位',
        (framed ? '内存含架高 ' : '内存高 ') +
          ramHeight +
          ' mm，' +
          (single
            ? '移除前风扇后净空为 ' + limit + ' mm。'
            : t.turns === 2
              ? '反装 180°。'
              : '双风扇默认净空 ' + baseClearance + ' mm。') +
          '散热器总高 ' +
          fit.air +
          ' mm。',
        source,
      )
    if (
      t.ramClearance != null &&
      ramHeight != null &&
      Number.isFinite(t.ramClearance) &&
      Number.isFinite(r?.height)
    ) {
      const revised = swappedRamMargin(v, rows, fit)
      const available = (fit.ramMargin = revised?.gap ?? cut(t.ramClearance - ramHeight))
      const seats = fit.dimm?.map((k) => b?.rules?.frame?.seats?.[k]?.at?.[2])
      const mask = b?.rules?.frame?.coolerHoles?.maskOffset
      if (
        seats?.length &&
        seats.every((n): n is number => Number.isFinite(n)) &&
        mask != null &&
        Number.isFinite(mask)
      )
        fit.dimmHeight = Math.round(100 * (Math.max(...seats) - mask + ramHeight)) / 100
      const blocked = available < 0
      add(
        blocked ? 'bad' : 'ok',
        ['cooler', 'memory'],
        revised
          ? revised.id +
              ' 与 ' +
              revised.part +
              (blocked ? ' 重叠约 ' : ' 净距约 ') +
              Math.abs(available) +
              ' mm'
          : blocked
            ? '内存高出' + (t.swapMount ? '下置风扇净空 ' : '散热器标称净空 ') + -available + ' mm'
            : '内存标称限高余量 ' + available + ' mm',
        (framed ? '内存含架高 ' : '模组高 ') +
          ramHeight +
          ' mm，' +
          (fit.dimmHeight ? '安装后顶边距主板约 ' + fit.dimmHeight + ' mm，' : '') +
          (revised ? '换扇后按安装面与模组包络估算。原装标称净空 ' : '散热器下方标称净空 ') +
          t.ramClearance +
          ' mm。' +
          (blocked ? (framed ? '可拆下内存散热架后重新核对。' : '可换用标准高度的低矮内存。') : ''),
        t.spec || rows.cooler?.url,
        'memory',
      )
      if (blocked) unplaced.add('cooler')
    }
    const back = t.backplate,
      holes = b?.rules?.frame?.coolerHoles
    if (back && holes && CpuSocket.same(back.socket, mount) && b.mount?.cpu && c?.ihsZ != null) {
      const plane = holes.maskOffset - b.mount.cpu.max[2] - topOffset(c, b)
      fit.useBackplate =
        holes.pitch === back.pitch &&
        Math.abs(plane - back.board) < 0.05 &&
        holes.thickness != null &&
        Math.abs(plane - holes.thickness - back.back) < 0.05
      if (fit.useBackplate && h?.mounts?.board?.trayZ != null) {
        const gap = (fit.backplateGap = cut(
          boardOrigin(h, b)[2] + holes.maskOffset - plane + back.bottom - h.mounts.board.trayZ,
        ))
        add(
          'check',
          ['cooler', 'board', 'chassis'],
          '核对散热器背板与托盘',
          '按 ' +
            holes.pitch +
            ' mm 孔距安装背板和隔柱。螺柱末端' +
            (gap < 0 ? '超出托盘面约 ' + -gap : '与托盘面相距约 ' + gap) +
            ' mm，请实测螺帽、绝缘垫和铜柱高度。',
          t.manual,
          'cooler',
        )
      }
    }
    const support = rows.board && t.boardSupport?.[rows.board.id]
    if (support)
      add('check', ['cooler', 'board'], '主板在兼容表中 · 留意外伸', support.note, support.url, 'cooler')
    const ext = fit.extension
    if (ext?.coolerHits?.length && !ext.omitted) {
      const other = ext.otherHits?.length === 0
      add(
        'bad',
        ['board', 'cooler'],
        ext.coolerCheck === 'mesh' ? '竖卡挡住下置风扇' : '竖卡与散热器外廓重叠',
        ext.name +
          ' 与散热器下层空间重叠。' +
          (other
            ? '可切换到' + (fit.coolerTurn ? '正装' : '反装 180°') + '，保留竖卡并核对机箱。'
            : ext.uses?.length
              ? '竖卡上的硬盘必须先换位。'
              : '可在主板选项中取下竖卡。'),
        other ? t.orientationUrl : b?.extension?.url,
        other ? 'cooler' : 'board',
      )
      if (other) fit.inspectClash = true
      else unplaced.add('cooler')
    }
    if (config.cooler && b?.coolerQvl?.ids.includes(config.cooler))
      add(
        'ok',
        ['board', 'cooler'],
        '散热器列入主板兼容表',
        rows.cooler?.name +
          ' 与 ' +
          rows.board?.name +
          ' 的组合已列入散热器厂商机械兼容表。图中矩形轮廓包含实际鳍片下方的空隙。',
        b.coolerQvl.url,
        'cooler',
      )
    if (config.cooler && c?.coolerQvl?.ids.includes(config.cooler))
      add(
        'check',
        ['cooler', 'cpu'],
        '核对风道和功耗限制',
        '散热器厂商将该 CPU 列为可安装。小机箱内的温度、频率和噪声需实测。',
        c.coolerQvl.url,
      )
    else if ((c?.power ?? 0) >= 200 || t.dual || t.size[2] <= 125)
      add(
        'check',
        ['cooler', 'cpu'],
        '核对散热能力',
        '尺寸匹配不保证满载散热。核对散热器兼容清单、功率限制和风道。',
        rows.cooler?.url,
      )
  }
  if (h) {
    const ref = rows.chassis?.url
    const excluded = checkModelLimits(h, rows, fit, unplaced, add)
    if (b && !excluded?.has('board')) {
      const match = boardFit(h, b)
      fit.boardMatch = match
      if (match.covered?.length && h.routing) {
        const blocked = new Set(match.covered)
        v.chassis = {
          ...h,
          routing: { ...h.routing, zones: h.routing.zones.filter((zone) => !blocked.has(zone.id)) },
        }
      }
      if (!match.fits) {
        add(
          'bad',
          ['chassis', 'board'],
          '机箱不支持此板型',
          b.shape +
            ' ' +
            (b.w ? b.w + ' × ' + b.h + ' mm' : '') +
            '，机箱支持 ' +
            h.formats.join(' / ') +
            '。',
          ref,
        )
        if (h.mounts) unplaced.add('board')
        else unplaced.add('chassis')
      } else if (match.trial) {
        add(
          'check',
          ['chassis', 'board'],
          '非标称板型 · 可试装',
          '安装孔、后窗和托盘净空初检通过。请复核挡片、悬伸和接线空间。',
          ref,
        )
        if (match.covered?.length)
          add('check', ['chassis', 'board'], '主板遮挡穿线孔', match.covered.join(' / '), ref)
      } else
        add(
          'ok',
          ['chassis', 'board'],
          b.shape + ' · 板型匹配',
          (b.w ? b.w + ' × ' + b.h + ' mm 基板。' : '') + h.desc,
          ref,
        )
      if (b?.rules?.extensionNote && !h.mounts && !config.omitCard)
        add('check', ['board', 'chassis'], '预留竖卡和背部空间', b.rules.extensionNote, b.diskUrl)
    }
    if (t && fit.air != null) {
      fit.airMargin = cut(h.maxAir - fit.air)
      if (!h.mounts || fit.airMargin < 0)
        add(
          fit.airMargin < 0 ? 'bad' : 'ok',
          ['chassis', 'cooler', ...(fit.raise ? ['memory'] : [])],
          fit.airMargin < 0 ? '散热器超高 ' + -fit.airMargin + ' mm' : '散热器余量 ' + fit.airMargin + ' mm',
          '机箱限高 ' +
            h.maxAir +
            ' mm，装配高度 ' +
            fit.air +
            ' mm。' +
            (fit.airMargin < 0 && fit.raise ? '可改用单风扇或矮条。' : ''),
          ref,
          'cooler',
        )
      if (fit.airMargin < 0) unplaced.add('cooler')
    }
    if (
      g?.size &&
      !excluded?.has('gpu') &&
      !(fit.expansion.gpu?.bank === 'direct' && (h.mounts?.gpu?.riser || b?.pegMount))
    ) {
      fit.gpuMargin = cut(h.maxGpu - g.size[0])
      for (const [i, dim, limit] of [
        [0, '长度', h.maxGpu],
        [1, '高度', h.gpuH],
        [2, '厚度', h.gpuD],
      ] as const) {
        if (limit && g.size[i] > limit) {
          add(
            'bad',
            ['gpu', 'chassis'],
            '显卡' + dim + '超限',
            g.size[i] + ' mm，机箱上限 ' + limit + ' mm。',
            ref,
          )
          unplaced.add('gpu')
        }
      }
      if (!unplaced.has('gpu') && g.recommendedDepth && g.recommendedCableSpace)
        add(
          'check',
          ['gpu', 'chassis'],
          '复核显卡进风与出线空间',
          '厂商建议留出 ' +
            g.recommendedDepth +
            ' mm 厚度和 ' +
            g.recommendedCableSpace +
            ' mm 出线空间。双槽外廓只用于核对卡身。',
          rows.gpu?.url,
        )
      if (!h.mounts && g.rad != null && g.rad > h.topRad && !h.sideRad?.includes(g.rad)) {
        add(
          'bad',
          ['gpu', 'chassis'],
          '无法安装 ' + g.rad + ' 冷排',
          '当前机箱布局没有符合要求的冷排位。',
          ref,
        )
        unplaced.add('gpu')
      } else if (g.rad && !h.mounts)
        add(
          'check',
          ['gpu', 'chassis', 'fan'],
          '预留' + (g.rad <= h.topRad ? '顶部' : '侧面') + '冷排空间',
          '采用 ' + g.rad + ' 冷排，水管走向、冷排厚度和风扇位置需另核。',
          ref,
        )
      if (!h.mounts && !unplaced.has('gpu'))
        add(
          'check',
          ['gpu', 'chassis'],
          '显卡长度余量 ' + fit.gpuMargin + ' mm',
          '显卡长 ' +
            g.size[0] +
            ' mm，限长 ' +
            h.maxGpu +
            ' mm。' +
            (h.gpuH ? (h.mounts ? '限高 ' : '含插头限高 ') + h.gpuH + ' mm。' : '') +
            (g.slotEnvelope ? '厚度按双槽空间估算。' : '') +
            '还需核对供电线弯折净空及相邻插槽。',
          ref,
        )
    }
    if (powerKnown(p) && !excluded?.has('psu')) {
      if (!PsuForm.has(h.power, p.factor) || p.size[0] > h.maxPsu) {
        if (PsuForm.has(h.power, p.factor) && h.psuLengthBasis === 'reference')
          add(
            'check',
            ['psu', 'chassis'],
            '电源超过参考长度',
            '请实测支架至出线面的可用长度，厂商仅列明电源规格。',
            ref,
          )
        else if (
          !PsuForm.has(h.power, p.factor) &&
          PsuForm.has(h.power, PsuForm.ATX) &&
          PsuForm.has([PsuForm.SFX, PsuForm.SFX_L], p.factor) &&
          (h.psuLengthBasis === 'reference' || p.size[0] <= h.maxPsu)
        )
          add('check', ['psu', 'chassis'], '需 ATX 转接框', '请确认转换框与延长线是否齐全。', rows.psu?.url)
        else {
          add(
            'bad',
            ['psu', 'chassis'],
            '电源规格超限',
            '机箱支持 ' +
              h.power.join(' / ') +
              (h.psuLengthBasis === 'reference' ? '，参考长度 ' : '，限长 ') +
              h.maxPsu +
              ' mm。当前为 ' +
              p.factor +
              ' ' +
              p.size[0] +
              ' mm。',
            ref,
          )
          unplaced.add('psu')
        }
      } else if (h.psuLengthBasis === 'reference')
        add(
          'note',
          ['psu', 'chassis'],
          p.factor + ' · 支架方向已核对',
          '电源长 ' + p.size[0] + ' mm，以 ' + h.maxPsu + ' mm 长为参考。模组线出线与折弯另计。',
          ref,
        )
      else
        add(
          'ok',
          ['psu', 'chassis'],
          p.factor + ' · 长度余量 ' + cut(h.maxPsu - p.size[0]) + ' mm',
          '电源长 ' + p.size[0] + ' mm，限长 ' + h.maxPsu + ' mm，未计模组线弯折。',
          ref,
        )
    }
    checkCase({ v, rows, fit, config, add, unplaced })
    if (!h.mounts && f && !h.fanSizes.includes(f.diameter)) {
      add(
        'bad',
        ['fan', 'chassis'],
        '安装位尺寸不符',
        h.fanPos + '支持 ' + h.fanSizes.join(' / ') + ' mm 风扇。',
        ref,
      )
      unplaced.add('fan')
    } else if (!h.mounts && f)
      add(
        'note',
        ['fan', 'chassis'],
        h.fanPos + ' · ' + f.diameter + ' mm',
        '试装一枚风扇，厚 ' + f.thickness + ' mm，替换此处已有风扇。',
        ref,
      )
  }
  if (config.omitCard && b?.extension)
    add(
      'note',
      ['board', 'chassis'],
      '已取下 ' + b.extension.name,
      b.extension.removal ?? '',
      b.extension.url,
    )
  if (unplaced.has('board'))
    for (const k of ['memory', 'drive', 'second', 'gpu', 'cooler', 'cpu'] as const) if (v[k]) unplaced.add(k)
  const loopContext = { rows, v, fit, config, unplaced, add, rejectedSteps }
  if (t?.radiator) checkLoop(loopContext)
  if (h?.mounts && (g?.rad || g?.radiator)) checkLoop(loopContext, 'gpu')
  finishFans(fit, unplaced)
  checkStack({ rows, v, fit, config, unplaced, add })
  checkCoolerMating({ rows, v, fit, config, unplaced, add })
  checkRigid({ v, fit, unplaced, add })
  if (fit.memoryBridge?.active) checkMemoryCase({ v, rows, fit, unplaced, add })
  finishFans(fit, unplaced)
  checkStockGpu({ v, fit, unplaced, add }, replacedFans)
  const gpus = [g, ...(fit.expansion.gpus || []).map((card) => card.row?.info)].filter((card) => card != null)
  const peg = fit.expansion.gpu?.socket
  const slotNameLabel = peg?.id ?? b?.peg
  const slotGen = peg?.gen ?? b?.gen
  if (g && slotNameLabel && fit.pegWidth && fit.case?.riser && fit.expansion.gpu?.bank !== 'direct') {
    const riser = fit.case.riser
    const gen = Math.min(...[slotGen, g.gen, riser.gen].filter((n): n is number => Number.isFinite(n)))
    if (!unplaced.has('gpu'))
      add(
        'note',
        ['gpu', 'board', 'chassis'],
        slotNameLabel + ' · 转接 Gen' + gen + ' ×' + fit.pegWidth,
        '按主板、延长线和显卡的共同上限估算。实际速率还需检查固件设置及信号质量。',
        h?.manual,
      )
  } else if (g && slotGen && slotNameLabel && fit.pegWidth && !unplaced.has('gpu'))
    add(
      'note',
      ['gpu', 'board'],
      slotNameLabel + ' · Gen' + Math.min(g.gen || slotGen, slotGen) + ' ×' + fit.pegWidth,
      '按当前插槽和显卡的共同上限估算。' + (g.gen != null && g.gen > slotGen ? '链路受主板代际限制。' : ''),
      b?.diskUrl,
    )
  if (p && b?.eps) {
    if (p.eps == null || !Number.isInteger(p.eps))
      add(
        'check',
        ['psu', 'board'],
        'CPU 供电线材待核',
        '板上 ' +
          b.eps +
          ' 个 8 针，未核实电源附送的 EPS 线数量。' +
          (p.shared8 ? '电源侧的 ' + p.shared8 + ' 个共用插座不能当作随附线材数。' : ''),
        rows.psu?.url,
      )
    else if (p.eps < b.eps)
      add(
        b.minimum != null && p.eps < b.minimum ? 'bad' : 'check',
        ['psu', 'board'],
        'CPU 供电数量待核',
        '板上 ' + b.eps + ' 个 8 针，电源有 ' + p.eps + ' 路 EPS。',
        b?.powerUrl,
      )
    else
      add(
        sp3 ? 'check' : 'ok',
        ['board', 'psu'],
        sp3 ? 'ATX 转接线 + 2 路 EPS' : b.eps + ' 路 CPU 8 针供电',
        sp3
          ? '用原厂 24 转 4 针控制线并接两路 EPS。SATAPWR1 不是主板主电源。'
          : '按全部 ' + b.eps + ' 个 EPS 接口预留，额外 PCIe 供电及前置快充单独核对。',
        b?.powerUrl,
      )
  }
  const activeGPUCount =
    Number(!!g && !unplaced.has('gpu')) +
    fit.expansion.gpus.filter((c) => c.place && !unplaced.has(c.assetKey)).length
  const aux8 = (Array.isArray(b?.headers) ? b.headers : []).filter(
    (h) =>
      !h.dualPsuOnly &&
      PowerPlug.is(h.type, PowerPlug.PCIE8) &&
      h.pins === 8 &&
      h.minGpus != null &&
      Number.isInteger(h.minGpus) &&
      activeGPUCount >= h.minGpus,
  )
  const direct8 = gpus.reduce(
    (sum, card) => sum + (card.gpu8 != null && Number.isInteger(card.gpu8) ? card.gpu8 : 0),
    0,
  )
  if (aux8.length) {
    const leads = p?.pcieLead?.singles
    add(
      'check',
      ['board', 'gpu', 'psu'],
      '多卡主板辅助供电',
      '主板 ' +
        aux8.map((h) => h.id).join('、') +
        ' 需接 PCIe 8 针。计入显卡共需 ' +
        (aux8.length + direct8) +
        ' 路独立 6+2 针线。' +
        (Number.isInteger(leads) ? '电源已登记 ' + leads + ' 路。' : '核对电源原装线。'),
      b?.powerUrl,
    )
  }
  const demand = gpus.reduce(
    (sum, card) =>
      sum + (card.gpu16 != null && Number.isInteger(card.gpu16) && card.gpu16 > 0 ? card.gpu16 : 0),
    0,
  )
  if (p && demand) {
    const supplied = p.gpu16 != null && Number.isInteger(p.gpu16) ? p.gpu16 : null
    const ports = p.gpu16Ports
    const shared = ports === 2 && p.shared8 != null && p.shared8 > 0
    const perLead =
      ports === 2
        ? '每条线接电源侧两个 8 针口'
        : ports === 1
          ? '每条线接电源侧一个独立 16 针口'
          : '电源侧接法请核对原厂线序'
    const cpuNeeds = b?.eps ?? 0
    const need8 = shared ? cpuNeeds + ports * demand + direct8 + aux8.length : 0
    const deficit = shared && p.shared8 != null && need8 > p.shared8
    const shortage = supplied === null || supplied < demand
    const sockets = p.gpu16Sockets ? '。电源侧有 ' + p.gpu16Sockets + ' 个独立 16 针口' : ''
    const reserve = shared
      ? '。' +
        (b?.eps != null ? '预留 ' + cpuNeeds + ' 个 CPU 供电口后，' : '暂未计入 CPU 供电，') +
        '共需 ' +
        need8 +
        ' / ' +
        p.shared8 +
        ' 个共用口'
      : ''
    const header = shortage
      ? '显卡 16 针线材待核'
      : deficit
        ? '共用模组口不足'
        : '显卡 16 针线材 · ' + (p.gpu16Type || '12+4 针')
    const detail =
      '显卡需要 ' +
      demand +
      ' 路，' +
      (supplied === null
        ? '电源没有登记线材数量'
        : (p.gpu16Minimum ? '已确认至少 ' : '配套线材有 ') + supplied + ' 条') +
      '。' +
      perLead +
      reserve +
      sockets +
      '。'
    fit.gpuCable = { demand, supplied, ports, shared, need8 }
    add(
      shortage || deficit ? 'check' : 'note',
      ['psu', 'gpu', ...(shared && b ? ['board'] : [])],
      header,
      detail +
        (shortage || deficit
          ? '需单独核对原厂转接方案。'
          : '这里只核对数量，仍需确认配套线的功率及插头净空。'),
      rows.psu?.url,
    )
  }
  if (g && p && g.minimum)
    add(
      g.minimum > p.watts ? 'bad' : 'ok',
      ['psu', 'gpu'],
      g.minimum > p.watts ? '低于显卡厂商建议' : '满足显卡建议电源',
      '厂商建议 ' + g.minimum + ' W 电源，当前 ' + p.watts + ' W。此项不代替整机预算。',
      rows.gpu?.url,
    )
  if (c?.power && gpus.every((card) => card.tgp)) {
    const gpuWatts = gpus.reduce((sum, card) => sum + (card.tgp ?? 0), 0)
    fit.base = c.power + gpuWatts
    fit.budget = Math.ceil((fit.base + 90) * 1.2)
    if (p)
      add(
        fit.budget > p.watts ? 'warn' : 'note',
        ['psu', 'cpu', ...(g ? ['gpu'] : [])],
        '粗估电源预算 ' + fit.budget + ' W',
        'CPU ' +
          c.power +
          ' W ' +
          (c.powerType || 'TDP') +
          (g ? '，GPU 参考功率 ' + gpuWatts + ' W' : '') +
          '。另估 90 W 给其余器件，再留 20%。不代表实测峰值。',
        rows.psu?.url,
      )
  }
  // An absent cooler cannot move the chassis. Revert dependent seats and
  // retain the reason the assembly failed. At most two hosts can drop out.
  if (stepped?.some((s) => unplaced.has(s.role))) {
    const removed = new Map(rejectedSteps)
    for (const { role } of stepped)
      if (unplaced.has(role))
        removed.set(
          role,
          issues.filter((q) => q.level === 'bad' && q.keys.includes(role) && q.keys.includes('chassis')),
        )
    return evaluateLayout(index, config, memorySeats, removed)
  }
  finishGpuStorage({ v, fit, unplaced, add })
  finishBayClearance({ v, fit, unplaced, add })
  finishSataBudget({ v, fit, rows, unplaced, add })
  fitSupport({ v, fit, rows, unplaced, add })
  finishCaseHardware({ v, rows, fit, unplaced, add })
  const priority = { bad: 0, check: 1, warn: 2, ok: 3, note: 4 }
  issues.sort((a, b) => priority[a.level] - priority[b.level])
  const counts = { bad: 0, check: 0, warn: 0, ok: 0, note: 0 }
  for (const issue of issues) counts[issue.level]++
  return { rows, v, fit, issues, counts, missing, unplaced }
}
