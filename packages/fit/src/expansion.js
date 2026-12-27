// Expansion devices are independent instances. Neither the PCIe opening
// in the chassis nor a populated motherboard slot is a spare drive bay.
import { insertionDepth } from './pcie.js'
import { riserPosition } from './riser.js'
const token = (v) => typeof v === 'string' && /^[a-z0-9_.-]{1,60}$/i.test(v)
export function cardList(c) {
  const result = []
  if (!Array.isArray(c?.cards)) return result
  for (const item of c.cards.slice(0, 16)) {
    const [key, id, slot] = Array.isArray(item) ? item : [item?.key, item?.id, item?.slot]
    if (
      typeof id !== 'string' ||
      !/^[a-z0-9_-]{1,96}$/i.test(id) ||
      (key && (!/^c[1-9][0-9]{0,3}$/.test(key) || result.some((c) => c.key === key)))
    )
      continue
    let n = 1
    while (result.some((c) => c.key === 'c' + n)) n++
    result.push({ key: key || 'c' + n, id, ...(token(slot) ? { slot } : {}) })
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
  if (c.cards) c.cards = c.cards.map((i) => (i.slot ? [i.key, i.id, i.slot] : [i.key, i.id]))
  return c
}
const isVec = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const count = (n, max) => Number.isInteger(n) && n > 0 && n <= max
// A board can expose fewer electrical lanes than its socket accepts.
// Place a short card by the common PCIe datum, never by its visual centre.
export function sockets(board) {
  const seats = board?.rules?.frame?.seats || {}
  const slots = Array.isArray(board?.expansionSlots) ? board.expansionSlots : []
  if (!slots.length && board?.peg && seats[board.peg] && Number.isFinite(seats[board.peg].at?.[1])) {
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
  return verified.map((s) => ({ ...s, seat: seats[s.id] })).sort((a, b) => a.position - b.position)
}
export const slotCount = (info) => Math.max(1, Math.ceil(info?.slots || info?.size?.[2] / 20.32 || 1))
// One cover may span several sockets. Remove it once, only for a mounted card.
export function slotCovers(slots, plan) {
  const used = new Set((plan.aic || []).map((p) => p.location))
  const primary = slots.find((s) => s.primary) || slots.find((s) => s.uses?.includes('gpu')) || slots[0]
  if (plan.gpu?.length && primary) used.add(primary.id)
  return [...new Set(slots.filter((s) => used.has(s.id)).flatMap((s) => s.coverParts || []))]
}
const travelAt = (s, info, state) =>
  insertionDepth(s.seat?.engagement, s.seat?.at?.[2], info?.boardChecks?.[state.boardKey]?.[s.id])
function obstruction(s, info, state) {
  const names = info?.boardChecks?.[state.boardKey]?.[s.id]?.obstacles
  return names?.length ? '，与 ' + names.slice(0, 3).join('、') + ' 干涉' : ''
}
export function cardConflict(s, info, layout, key) {
  if (!info) return '缺少扩展卡规格'
  if (!s) return '需要已登记的主板插槽'
  if (s.disabled) return s.disabled
  if (s.mechanical < info.mechanical && !s.open) return '插槽仅容纳 ×' + s.mechanical + ' 金手指'
  const n = slotCount(info)
  if (s.position + n - 1 > layout.capacity) return '超出机箱挡片位'
  if (layout.lowProfile && info.profile === 'full' && !info.brackets?.low) return '机箱仅支持半高挡板'
  if (info.length > layout.maxLength) return '长度超过当前扩展区上限'
  for (let i = s.position; i < s.position + n; i++) {
    const conflict = layout.occupied.find((e) => e.position === i && e.key !== key)
    if (conflict) return '第 ' + i + ' 挡已由' + conflict.name + '占用'
  }
  if (travelAt(s, info, layout)?.blocked) return '有效插入行程内无空位' + obstruction(s, info, layout)
}
export function expansionLayout({ index, config, v, rows, add }) {
  const riser = riserPosition(v.chassis, config)
  const slots = sockets(v.board),
    mount = v.chassis?.mounts?.gpu
  if (riser) for (const slot of slots) slot.disabled = '此机箱只登记了显卡转接座，未登记扩展卡直插位置'
  const state = {
    boardKey: rows.board?.id + '@' + rows.board?.product?._bundle?.version,
    slots,
    cards: [],
    occupied: [],
    capacity: mount?.slots,
    lowProfile: mount?.lowProfile,
    maxLength: v.chassis?.maxGpu,
  }
  const claim = (key, name, pos, n) => {
    for (let i = 0; i < Math.min(n, 16); i++) state.occupied.push({ key, name, position: pos + i })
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
      slotCount(v.gpu),
    )
  const choices = cardList(config)
  for (const item of choices.slice().sort((a, b) => Number(!!b.slot) - Number(!!a.slot))) {
    const found = index.lookup.get(item.id),
      row = found?.role === 'aic' ? found : null,
      info = row?.info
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
    state.cards.push(c)
    const issue = (level, title, detail) =>
      add(
        level,
        ['aic', 'board', 'chassis', ...(v.gpu ? ['gpu'] : [])],
        title,
        detail,
        row?.url || rows.board?.url,
        'aic',
      )
    const reason =
      item.slot === 'pending'
        ? '尚未选择 PCIe 插槽'
        : !row
          ? '当前图鉴未载入此卡'
          : !slots.length
            ? '缺少主板插槽定位或通道资料'
            : riser
              ? slots[0].disabled
              : !slot && !item.slot
                ? '没有可用的 PCIe 插槽或挡片位'
                : cardConflict(slot, info, state)
    if (reason) {
      c.reason = reason
      issue(
        !row || !slots.length ? 'check' : 'bad',
        (row?.name || item.id) + ' · 待安装',
        reason + '。请核对插槽规格、显卡厚度和机箱挡片。',
      )
      continue
    }
    c.socket = slot
    c.insertion = travelAt(slot, info, state)
    c.first = slot.position - 1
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
    const wanted = mount && (mount.lowProfile ? 'low' : 'full')
    c.bracket = (wanted && info.brackets?.[wanted]) || null
    if (c.bracket)
      issue(
        c.bracket.evidenceKind === 'design' ? 'check' : 'note',
        c.bracket.label,
        '已换装' + (wanted === 'low' ? '半高' : '全高') + '挡片。' + c.bracket.detail,
      )
    else if (!mount?.lowProfile && mount && info.profile === 'low')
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
    aic: state.cards.filter((c) => c.place).map((c) => ({ location: c.socket.id })),
  })
  if (removed.length) {
    const affected = slots.filter((s) => s.coverParts?.some((id) => removed.includes(id))).map((s) => s.id)
    add(
      'note',
      ['board', ...(choices.length ? ['aic'] : ['gpu'])],
      '拆下 PCIe 插槽饰板',
      '安装前先取下覆盖 ' + affected.join('、') + ' 的饰板。装机预览已自动移除，退出相应插槽后恢复。',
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
    const special = info.hostNote || (info.protocol && info.protocol !== 'PCIe')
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
      row.name + ' · ' + s.id,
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
    quantity: 1,
    slot: c.socket?.id,
    requested: c.slot,
    location: c.socket ? '第 ' + c.socket.position + ' 挡' : undefined,
    connection: c.link,
    source: c.row?.url,
    note: c.reason || c.row?.info.hostNote,
  }))
}
