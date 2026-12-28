// Expansion devices are independent instances. Neither the PCIe opening
// in the chassis nor a populated motherboard slot is a spare drive bay.
import { CardLayout, CardProfile, PegMount, isPcieBus, specEntry } from './specs-storage.js'
import { insertionDepth } from './pcie.js'
import { riserPosition } from './riser.js'
const token = (v) => typeof v === 'string' && /^[a-z0-9_.-]{1,60}$/i.test(v)
export function cardList(c) {
  const result = []
  if (!Array.isArray(c?.cards)) return result
  for (const item of c.cards.slice(0, 16)) {
    const [key, id, slot] = Array.isArray(item) ? item : [item?.key, item?.id, item?.slot]
    const bare = Array.isArray(item) ? item[3] === 1 : item?.bare === true
    if (
      typeof id !== 'string' ||
      !/^[a-z0-9_-]{1,96}$/i.test(id) ||
      (key && (!/^c[1-9][0-9]{0,3}$/.test(key) || result.some((c) => c.key === key)))
    )
      continue
    let n = 1
    while (result.some((c) => c.key === 'c' + n)) n++
    result.push({ key: key || 'c' + n, id, ...(token(slot) ? { slot } : {}), ...(bare ? { bare } : {}) })
  }
  return result
}
export function withCards(c, cards) {
  const next = { ...c },
    valid = cardList({ cards })
  if (valid.length) next.cards = valid
  else delete next.cards
  return next
}
export function reviseCard(c, key, item) {
  const list = cardList(c)
  const changed = key && list.some((e) => e.key === key && e.id !== item?.id)
  const next = withCards(
    c,
    key ? list.flatMap((e) => (e.key !== key ? [e] : item ? [{ ...item, key }] : [])) : [...list, item],
  )
  if (changed) {
    const clear = (s) => (s?.startsWith('card/' + key + '/') ? 'pending' : s)
    for (const name of ['driveSlot', 'secondSlot']) if (next[name]) next[name] = clear(next[name])
    if (next.disks) next.disks = next.disks.map((d) => (d.slot ? { ...d, slot: clear(d.slot) } : d))
  }
  return next
}
export function packCards(c) {
  if (c.cards)
    c.cards = c.cards.map((i) =>
      i.bare === true ? [i.key, i.id, i.slot ?? null, 1] : i.slot ? [i.key, i.id, i.slot] : [i.key, i.id],
    )
  return c
}
const isVec = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const count = (n, max) => Number.isInteger(n) && n > 0 && n <= max
const millimetres = (n) => (Number.isFinite(n) ? +n.toFixed(2) : n)

// Early carrier assemblies treated removal of the sliding frame and tail
// support as loss of the socket. Only recover that registration when the
// matching socket body still encloses the measured contact datum.
function exposedDrive(port, disabled, hidden, kept) {
  const missing = disabled.includes(port.id)
  if (!missing && port.shellOffTailSupport !== false) return port
  const n = /^m2-([1-9]\d*)$/.exec(port.id)?.[1]
  const legacy =
    missing &&
    port.shellOffTailSupport === undefined &&
    n &&
    hidden.has('carrier-' + n) &&
    hidden.has('tail-' + n)
  const socket = kept.get(port.owner ?? port.id)
  if (
    (!missing || legacy) &&
    socket &&
    isVec(port.at) &&
    port.at.every((v, i) => v >= socket.min[i] && v <= socket.max[i])
  )
    return { ...port, needsTailSupport: true }
  return { ...port, disabled: '已拆下外壳和盘架，请装回后再安装硬盘' }
}

// A shell change is local to one card instance. Keep the source mesh, edge
// datum and bracket reference fixed. Old insertion trials and keepouts are
// specific to the assembled housing and cannot describe the exposed board.
export function cardInfo(info, bare) {
  const off = info?.shellOff
  if (
    bare !== true ||
    !off ||
    info.unavailable === true ||
    !Number.isFinite(info.length) ||
    !Array.isArray(off.ids) ||
    !off.ids.length ||
    !off.ids.every(token) ||
    !Number.isFinite(off.length) ||
    off.length <= 0 ||
    off.length > info.length ||
    typeof off.note !== 'string' ||
    !off.note.trim() ||
    !Array.isArray(off.keepouts) ||
    !off.keepouts.length
  )
    return info
  const disabled = off.disabledDrives === undefined ? [] : off.disabledDrives
  if (
    !Array.isArray(disabled) ||
    disabled.length !== new Set(disabled).size ||
    disabled.some((id) => !token(id) || !Array.isArray(info.drives) || !info.drives.some((d) => d?.id === id))
  )
    return info
  const hidden = new Set(off.ids.map((id) => id.toLowerCase()))
  const removed = (id) => typeof id === 'string' && hidden.has(id.toLowerCase())
  if (
    hidden.size !== off.ids.length ||
    ['pcb', 'card-edge', 'bracket', 'fan-port'].some(removed) ||
    removed(info.edge?.id) ||
    removed(info.edge?.owner) ||
    [info.power, info.storagePorts, info.drives, info.headers].some(
      (ports) => ports && (!Array.isArray(ports) || ports.some((p) => removed(p?.id) || removed(p?.owner))),
    ) ||
    Object.values(info.brackets || {}).some(
      (b) => removed(b?.id) || (Array.isArray(b?.hide) && b.hide.some(removed)),
    ) ||
    (info.rotors &&
      (!Array.isArray(info.rotors) ||
        info.rotors.some((r) => !Array.isArray(r?.ids) || (r.ids.some(removed) && !r.ids.every(removed))))) ||
    !off.keepouts.every(
      (p) =>
        token(p?.id) && !removed(p.id) && isVec(p.min) && isVec(p.max) && p.min.every((v, i) => v < p.max[i]),
    ) ||
    new Set(off.keepouts.map((p) => p.id.toLowerCase())).size !== off.keepouts.length
  )
    return info
  const kept = new Map(off.keepouts.map((p) => [p.id, p]))
  return {
    ...info,
    length: off.length,
    fitHidden: [...new Set([...(info.fitHidden || []), ...off.ids])],
    keepouts: off.keepouts,
    boardChecks: off.boardChecks,
    lowProfileChecks: off.lowProfileChecks,
    hostNote: off.note,
    rotors: info.rotors?.filter((r) => !r.ids.some(removed)),
    drives: info.drives?.map((d) => exposedDrive(d, disabled, hidden, kept)),
  }
}

export function cardSummary(info) {
  return [
    info.mechanical && 'PCIe ×' + info.mechanical + ' 机械',
    slotCount(info) + ' 挡',
    info.length && '长 ' + millimetres(info.length) + ' mm',
  ]
    .filter(Boolean)
    .join(' · ')
}

// Older packages identify the replacement profile by its map key alone.
function bracketFor(info, wanted) {
  const b = specEntry(CardProfile, info?.brackets, wanted)
  if (
    wanted &&
    !CardProfile.same(info.profile, wanted) &&
    token(b?.id) &&
    (b.profile == null || CardProfile.same(b.profile, wanted)) &&
    Array.isArray(b.hide) &&
    b.hide.length &&
    b.hide.every(token)
  )
    return b
}
// A board can expose fewer electrical lanes than its socket accepts.
// Place a short card by the common PCIe datum, never by its visual centre.
export function sockets(board) {
  const seats = board?.rules?.frame?.seats || {}
  const slots = Array.isArray(board?.expansionSlots) ? board.expansionSlots : []
  const rear = PegMount.is(board?.pegMount?.kind, PegMount.REAR_DIRECT)
  if (!rear && !slots.length && board?.peg && seats[board.peg] && Number.isFinite(seats[board.peg].at?.[1])) {
    // Standard rear opening pitch. Only the explicitly identified primary
    // x16 slot can be recovered from the legacy single-GPU datum.
    const y = seats[board.peg].at[1],
      n = Math.round((y - 162.26) / 20.32)
    if (n >= 0 && Math.abs(y - 162.26 - n * 20.32) < 2.2)
      return [
        {
          id: board.peg,
          mechanical: 16,
          position: n + 1,
          primary: true,
          gen: board.gen,
          seat: seats[board.peg],
        },
      ]
  }
  const verified = slots.filter(
    (s) => token(s?.id) && count(s.position, 16) && [1, 2, 4, 8, 16].includes(s.mechanical),
  )
  return verified
    .map((s) => {
      const slot = { ...s, seat: seats[s.id] }
      // Bank membership comes from the host registration, never from an
      // unrelated vendor extension named "side" on a legacy slot.
      delete slot.side
      if (rear && (s.primary || s.id === board.peg)) {
        slot.side = 'rear'
        slot.disabled = '背面插槽仅登记了显卡直插位置'
      }
      return slot
    })
    .sort((a, b) => a.position - b.position)
}
export const slotCount = (info) => Math.max(1, Math.ceil(info?.slots || info?.size?.[2] / 20.32 || 1))
export const gpuCoverCount = (info) => info?.removeSlots || info?.bracketSlots || slotCount(info)

// The two opening banks can both start at window one. Share the actual
// removal list across the renderer, cable keepouts and triangle review.
export function expansionHidden(h, c, plan, assets, gpu, dims = []) {
  const mount = h?.mounts?.gpu
  if (!mount || !c) return []
  const hidden = new Set()
  const remove = (covers, key, first, span) => {
    const locks = c.rearLocks?.[key]?.locks || []
    const retain = new Set(locks.filter((l) => l.seated).flatMap((l) => l.screws))
    for (const lock of locks) if (!lock.seated) for (const id of lock.screws) hidden.add(id)
    for (const id of (covers || []).slice(first, first + span).flat()) if (!retain.has(id)) hidden.add(id)
  }
  const front = CardLayout.is(h.layout, CardLayout.BKB) ? mount.rearDirect?.frontCovers : mount.covers
  for (const ex of c.accessories || [])
    if (ex.place && front && assets.board && plan.board?.length) remove(front, ex.id, ex.first, ex.span)
  for (const card of plan.aic || [])
    if (front && assets[card.assetKey]) remove(front, card.slot, card.first, card.span)
  if ((plan.gpu?.length && assets.gpu) || dims.some((item) => item.id === 'gpu'))
    remove(mount.covers, 'gpu', c.firstSlot ?? 0, gpuCoverCount(gpu))
  return [...hidden]
}
// One cover may span several sockets. Remove it once, only for a mounted card.
export function slotCovers(slots, plan) {
  const used = new Set((plan.aic || []).map((p) => p.location))
  for (const ex of plan.accessories || []) if (ex.place) used.add(ex.location)
  const primary = slots.find((s) => s.primary) || slots.find((s) => s.uses?.includes('gpu')) || slots[0]
  if (plan.gpu?.length && primary) used.add(primary.id)
  return [...new Set(slots.filter((s) => used.has(s.id)).flatMap((s) => s.coverParts || []))]
}
// A folded lip can clear the bottom edge of a short board but strike a
// taller PCB. Use the plate that will actually be installed, even on a
// bench. Legacy packages carry just one undifferentiated trial table.
export function cardTrial(s, info, state) {
  const wanted = state.bracketProfile
  const plate = bracketFor(info, wanted) ? wanted : info?.profile
  const checks =
    CardProfile.is(plate, CardProfile.LOW) && info?.lowProfileChecks !== undefined
      ? info.lowProfileChecks
      : info?.boardChecks
  return checks?.[state.boardKey]?.[s.id]
}
const travelAt = (s, info, state) =>
  insertionDepth(s.seat?.engagement, s.seat?.at?.[2], cardTrial(s, info, state))
function obstruction(s, info, state) {
  const names = cardTrial(s, info, state)?.obstacles
  return names?.length ? '，与 ' + names.slice(0, 3).join('、') + ' 干涉' : ''
}
function blockerAt(s, info, layout, key) {
  if (!info) return '缺少扩展卡规格'
  if (!s) return '需要已登记的主板插槽'
  if (s.disabled) return s.disabled
  if (s.mechanical < info.mechanical && !s.open) return '插槽仅容纳 ×' + s.mechanical + ' 金手指'
  const n = slotCount(info)
  if (
    s.position < (layout.firstPosition ?? 1) ||
    s.position + n - (layout.firstPosition ?? 1) > layout.capacity
  )
    return '超出机箱挡片位'
  if (
    layout.lowProfile &&
    !CardProfile.is(info.profile, CardProfile.LOW) &&
    !bracketFor(info, CardProfile.LOW)
  )
    return '机箱仅支持半高挡板'
  const length = info.length ?? info.size?.[0]
  if (length > layout.maxLength)
    return '扩展卡长 ' + millimetres(length) + ' mm，当前扩展区限长 ' + millimetres(layout.maxLength) + ' mm'
  for (let i = s.position; i < s.position + n; i++) {
    const conflict = layout.occupied.find((e) => e.side === s.side && e.position === i && e.key !== key)
    if (conflict) return conflict
  }
  if (travelAt(s, info, layout)?.blocked) return '有效插入行程内无空位' + obstruction(s, info, layout)
}
function conflictText(blocker) {
  return blocker?.key ? '第 ' + blocker.position + ' 挡已由' + blocker.name + '占用' : blocker
}
export function cardConflict(s, info, layout, key) {
  return conflictText(blockerAt(s, info, layout, key))
}
function unavailableSlot(slots, info, state) {
  // Rear PEG and front expansion windows can share number 1. Explain the
  // front bank's actual limit when it is the only place an add-in card can go.
  const front = slots.filter((s) => !s.disabled)
  const reasons = new Set((front.length ? front : slots).map((s) => blockerAt(s, info, state)))
  if (reasons.size === 1) return [...reasons][0]
  return '没有可用的 PCIe 插槽或挡片位'
}
export function expansionLayout({ index, config, v, rows, add }) {
  const riser = riserPosition(v.chassis, config)
  const slots = sockets(v.board),
    mount = v.chassis?.mounts?.gpu
  const rear = CardLayout.is(v.chassis?.layout, CardLayout.BKB) && mount?.rearDirect
  const rearBoard = PegMount.is(v.board?.pegMount?.kind, PegMount.REAR_DIRECT)
  if (riser) for (const slot of slots) slot.disabled = '此机箱只登记了显卡转接座，未登记扩展卡直插位置'
  if (rear && !rear.frontSlots)
    for (const slot of slots) if (!slot.side) slot.disabled = '此布局没有正面扩展卡挡片位'
  if (v.chassis && !riser && rearBoard !== !!rear)
    for (const slot of slots) slot.disabled = '主板与机箱布局不匹配'
  const lowProfile = rear ? rear.frontLowProfile : mount?.lowProfile
  const state = {
    boardKey: rows.board?.id + '@' + rows.board?.product?._bundle?.version,
    slots,
    cards: [],
    occupied: [],
    firstPosition: !rear && !riser ? (mount?.firstPosition ?? 1) : 1,
    capacity: rear ? rear.frontSlots : mount?.slots,
    lowProfile,
    bracketProfile: mount ? (lowProfile ? CardProfile.LOW : CardProfile.FULL) : undefined,
    maxLength: rear ? rear.frontMaxLength : v.chassis?.maxGpu,
  }
  const claim = (key, name, pos, n) => {
    const side = key === 'gpu' && rearBoard ? { side: 'rear' } : {}
    for (let i = 0; i < Math.min(n, 16); i++) state.occupied.push({ key, name, position: pos + i, ...side })
  }
  if (v.gpu)
    claim(
      'gpu',
      '显卡',
      riser
        ? riser.firstSlot + 1
        : (slots.find((s) => s.primary) || slots.find((s) => s.uses?.includes('gpu')) || slots[0])
            ?.position ||
            v.board?.primaryPosition ||
            1,
      rearBoard ? gpuCoverCount(v.gpu) : slotCount(v.gpu),
    )
  state.accessories = (v.board?.extensions || [])
    .slice(1)
    .filter((ex) => ex.socket)
    .map((ex) => {
      const slot = slots.find((s) => s.id === ex.socket)
      const requested = config.boardCards?.[ex.id] ?? !ex.defaultOff
      const span = ex.occupiedSlots ?? 1
      const key = 'board/' + ex.id
      const reason =
        requested &&
        cardConflict(slot, { slots: span, mechanical: ex.mechanical ?? 16, length: ex.length }, state, key)
      const place = requested && !reason
      if (reason) add('bad', ['board', 'chassis', 'gpu'], ex.name + ' · 待安装', reason, ex.url)
      if (place) claim(key, ex.name, slot.position, span)
      return {
        ...ex,
        requested,
        omitted: !place,
        place,
        reason,
        location: ex.socket,
        first: slot?.position - state.firstPosition,
        span,
      }
    })
  const choices = cardList(config)
  for (const item of choices.slice().sort((a, b) => Number(!!b.slot) - Number(!!a.slot))) {
    const found = index.lookup.get(item.id),
      source = found?.role === 'aic' ? found : null,
      info = cardInfo(source?.info, item.bare),
      bare = info !== source?.info,
      row = bare ? { ...source, info, sub: cardSummary(info) } : source
    const slot = item.slot
      ? slots.find((s) => s.id === item.slot)
      : slots
          .filter((s) => !cardConflict(s, info, state))
          .sort(
            (a, b) =>
              Number(!!slotWarning(a, info, state)) - Number(!!slotWarning(b, info, state)) ||
              Math.min(info.lanes || 1, b.lanes || 1) - Math.min(info.lanes || 1, a.lanes || 1) ||
              a.mechanical - b.mechanical,
          )[0]
    const c = { ...item, row }
    if (!bare) delete c.bare
    state.cards.push(c)
    const issue = (level, title, detail, gpuConflict = false) =>
      add(
        level,
        ['aic', 'board', 'chassis', ...(gpuConflict ? ['gpu'] : [])],
        title,
        detail,
        row?.url || rows.board?.url,
        'aic',
      )
    if (item.bare && row && !bare) issue('check', '扩展卡拆壳数据不可用', '按带壳状态核对尺寸和安装位。')
    const blocker =
      item.slot === 'pending'
        ? '尚未选择 PCIe 插槽'
        : !row
          ? '当前图鉴未载入此卡'
          : !slots.length
            ? '缺少主板插槽定位或通道资料'
            : riser
              ? slots[0].disabled
              : !slot && !item.slot
                ? rear && !rear.frontSlots
                  ? '此布局没有正面扩展卡挡片位'
                  : unavailableSlot(slots, info, state)
                : blockerAt(slot, info, state)
    if (blocker) {
      const reason = conflictText(blocker)
      c.reason = reason
      // Only a shared opening can implicate a GPU. A rear card and an
      // independent low-profile card may both use window number one.
      issue(
        !row || !slots.length ? 'check' : 'bad',
        (row?.name || item.id) + ' · 待安装',
        reason + '。请核对插槽规格、显卡厚度和机箱挡片。',
        blocker.key === 'gpu',
      )
      continue
    }
    if (Array.isArray(info.bifurcation)) {
      const required = info.bifurcation.reduce((a, b) => a + b, 0)
      issue(
        slot.lanes < required ? 'warn' : 'check',
        slot.id + ' · PCIe ' + info.bifurcation.map((n) => '×' + n).join(' / '),
        '请核对处理器、插槽布线和 BIOS 拆分模式，未启用所需的通道拆分时部分硬盘可能无法识别。',
      )
    }
    c.socket = slot
    c.insertion = travelAt(slot, info, state)
    c.first = slot.position - state.firstPosition
    c.span = slotCount(info)
    claim(c.key, row.name, slot.position, c.span)
    if (
      !isVec(slot.seat?.at) ||
      !isVec(
        info.edge?.atBySlot?.[slot.mechanical] ||
          (slot.mechanical === (info.edge?.referenceWidth || 16) && info.edge?.at),
      )
    )
      issue('check', slot.id + ' · 仅占位', '缺少安装基准，保留插槽和挡片，不显示悬空的卡。')
    else c.place = true
    const wanted = state.bracketProfile
    c.bracket = bracketFor(info, wanted) || null
    if (c.bracket)
      issue(
        c.bracket.evidenceKind === 'design' ? 'check' : 'note',
        c.bracket.label,
        '已换装' + (CardProfile.is(wanted, CardProfile.LOW) ? '半高' : '全高') + '挡片。' + c.bracket.detail,
      )
    else if (!state.lowProfile && mount && CardProfile.is(info.profile, CardProfile.LOW))
      issue('check', '半高挡片 · 核对固定高度', '当前卡带半高挡片，请核对是否有全高替换挡板。')
    for (const lead of Array.isArray(info.power) ? info.power : [])
      if (lead?.requiredFor?.length) {
        add(
          'check',
          ['aic', 'psu'],
          row.name + ' · ' + lead.requiredFor.join(' / ').toUpperCase() + ' 供电',
          lead.note || '需要额外电源线。',
          lead.source || row.url,
          'aic',
        )
      }
  }
  const removed = slotCovers(slots, {
    gpu: v.gpu ? [{}] : [],
    accessories: state.accessories,
    aic: state.cards.filter((c) => c.place).map((c) => ({ location: c.socket.id })),
  })
  if (removed.length) {
    const affected = slots.filter((s) => s.coverParts?.some((id) => removed.includes(id))).map((s) => s.id)
    add(
      'note',
      ['board', ...(choices.length ? ['aic'] : ['gpu'])],
      '拆下 PCIe 插槽饰板',
      '安装前先取下覆盖 ' + affected.join('、') + ' 的饰板。装机预览会在卡片落位后移除对应饰板。',
      rows.board?.url,
      'board',
    )
  }
  state.cards.sort(
    (a, b) => choices.findIndex((e) => e.key === a.key) - choices.findIndex((e) => e.key === b.key),
  )
  return state
}
// Evidence belongs to the tested card package and a specific board version.
// A chassis opening, link negotiation and board-level insertion are separate checks.
export function slotWarning(slot, info, state, showDepth = true) {
  const travel = travelAt(slot, info, state)
  const obstacle = obstruction(slot, info, state)
  if (travel?.blocked) return '有效插入行程内无空位' + obstacle
  if (!travel && obstacle) return '默认位置' + obstacle + '，需核对净空'
  if (showDepth && travel?.lift) return '插入深度可调整，需另核对机箱挡片'
  if (slot.uses?.length && !slot.uses.includes('aic')) return '厂商仅列显卡和 NVMe，需核对扩展卡识别'
  return ''
}
export function reconcileExpansion(fit, used, add) {
  const state = fit.expansion
  for (const slot of state.slots) {
    if (used.has(slot.disabledByM2)) slot.disabled = slot.disabledByM2 + ' 已占用此槽通道'
    if (used.has(slot.limitedByM2) && count(slot.sharedLanes, slot.lanes)) {
      slot.lanes = slot.sharedLanes
      slot.laneNote = '与 ' + slot.limitedByM2 + ' 共享通道'
    }
  }
  for (const c of state.cards) {
    if (!c.socket) continue
    const { row, socket: s } = c,
      info = row.info
    const issue = (level, title, detail, roles = []) =>
      add(level, ['aic', 'board', ...roles], title, detail, s.url || row.url, 'aic')
    if (s.disabled) {
      c.link = '未接通 · ' + s.disabled
      issue('bad', s.id + ' · 通道不可用', s.disabled + '。可更换扩展卡或硬盘位置。', ['drive', 'second'])
      continue
    }
    const warn = slotWarning(s, info, state, false)
    if (c.insertion?.lift)
      issue('note', s.id + ' · 插入深度可调', '已测得可避开板上部件的插入位置。机箱挡片的固定孔另行检查。')
    if (warn) issue('check', s.id + ' · 试装提醒', warn + '。')
    if (s.sharesPrimary && state.occupied.some((o) => o.key === 'gpu')) {
      if (fit.pegWidth) fit.pegWidth = Math.min(fit.pegWidth, s.sharesPrimary)
      issue(
        'warn',
        s.id + ' · 共享显卡通道',
        '按双槽拆分估算，主槽最多 ×' +
          s.sharesPrimary +
          '。' +
          (s.alternate || '实际分配取决于处理器及 BIOS。'),
        ['gpu'],
      )
    }
    const special = info.hostNote || (info.protocol && !isPcieBus(info.protocol))
    const notice =
      info.hostNote ||
      (special ? '该卡需要主机专用支持，机械插合不能确认链路可用。' : '请核对通道共享、固件与驱动。')
    const restricted = info.lanes && s.lanes && s.lanes < info.lanes
    c.link = s.lanes
      ? '主板提供 ' +
        (s.gen ? 'Gen ' + s.gen + ' ' : '') +
        '×' +
        s.lanes +
        (s.laneNote ? ' · ' + s.laneNote : '')
      : '主板通道数待核对'
    issue(
      special || !s.lanes ? 'check' : restricted ? 'warn' : 'note',
      row.name + ' · ' + s.id + (c.bare ? ' · 已拆下扩展卡外壳' : ''),
      c.link + '。' + (restricted ? '通道数少于卡端需求。' : '') + notice,
    )
  }
}
export function exportCards(fit) {
  return (fit.expansion?.cards || []).map((c) => ({
    id: c.id,
    role: '扩展卡',
    name: c.row?.name || c.id,
    brand: c.row?.brand,
    version: c.row?.product?._bundle?.version,
    instance: c.key,
    ...(c.bare ? { bare: true } : {}),
    quantity: 1,
    slot: c.socket?.id,
    requested: c.slot,
    location: c.socket ? '第 ' + c.socket.position + ' 挡' : undefined,
    connection: c.link,
    source: c.row?.url,
    note: c.reason || c.row?.info.hostNote,
  }))
}
