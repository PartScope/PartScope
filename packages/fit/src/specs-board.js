import { boardTip, riserHostAt } from './riser.js'
import { boardSlideMoves, slideKeepouts } from './case-adjustments.js'
import { defineSpec } from './spec-enum.js'
import { bearingDepth, registerStandoffs } from './board-posts.js'
import { CardLayout, PegMount } from './specs-storage.js'

// Spellings only. In particular the longer axis of Mini-DTX differs from
// Deep Mini-ITX. Neither dimensions nor socket determine the mounting family.
export const BoardForm = defineSpec({
  MINI_ITX: ['Mini-ITX', 'Mini ITX', 'MiniITX', 'mITX', 'm-ITX'],
  DEEP_MINI_ITX: ['Deep Mini-ITX', 'Deep Mini ITX', 'Deep MiniITX', 'Deep-Mini-ITX', 'Deep ITX'],
  THIN_MINI_ITX: ['Thin Mini-ITX', 'Thin Mini ITX', 'Thin MiniITX'],
  MINI_DTX: ['Mini-DTX', 'Mini DTX', 'MiniDTX', 'mDTX'],
  DTX: 'DTX',
  MICRO_ATX: ['Micro-ATX', 'microATX', 'Micro ATX', 'mATX', 'm-ATX', 'µATX', 'uATX', 'µ-ATX', 'M ATX'],
  ATX: 'ATX',
  E_ATX: ['E-ATX', 'EATX', 'Extended ATX', 'E ATX'],
  XL_ATX: ['XL-ATX', 'XL ATX', 'XLATX'],
  FLEX_ATX: ['FlexATX', 'Flex ATX', 'Flex-ATX'],
  MINI_ATX: ['Mini ATX', 'Mini-ATX', 'MiniATX'],
  SSI_CEB: ['SSI-CEB', 'SSI CEB', 'CEB'],
  SSI_EEB: ['SSI-EEB', 'SSI EEB', 'EEB'],
  SSI_MEB: ['SSI-MEB', 'SSI MEB', 'MEB'],
  SSI_TEB: ['SSI-TEB', 'SSI TEB'],
  YTX: 'YTX',
  HPTX: 'HPTX',
  WTX: 'WTX',
  AT: 'AT',
  BABY_AT: ['Baby AT', 'Baby-AT'],
  BTX: 'BTX',
  MICRO_BTX: ['microBTX', 'micro-BTX'],
  PICO_BTX: ['picoBTX', 'pico-BTX'],
  NANO_BTX: ['nanoBTX', 'nano-BTX'],
  LPX: 'LPX',
  NLX: 'NLX',
  ITX: 'ITX',
  NANO_ITX: ['Nano-ITX', 'Nano ITX'],
  PICO_ITX: ['Pico-ITX', 'Pico ITX'],
  MOBILE_ITX: 'Mobile-ITX',
  MINI_STX: ['Mini-STX', 'Mini STX', '5x5'],
  MICRO_STX: 'Micro-STX',
  NUC: 'NUC',
  SBC_35: '3.5-inch SBC',
  SBC_525: '5.25-inch SBC',
  COM_EXPRESS: 'COM Express',
  SMARC: 'SMARC',
  QSEVEN: 'Qseven',
  PICMG13: 'PICMG 1.3',
  SW_TX: ['SW-TX', 'SWTX'],
  EE_ATX: ['EE-ATX', 'Enhanced Extended ATX'],
  PROPRIETARY: 'Proprietary',
})

export function boardOrigin(h, b) {
  const { at, holes } = h.mounts.board
  const top = holes.reduce((n, a) => n + a[2], 0) / holes.length
  const depth = bearingDepth(h.mounts.board, b?.mount)
  return [at[0], at[1], depth ? top + depth : at[2]]
}
const compact = [BoardForm.MINI_ITX, BoardForm.MINI_DTX, BoardForm.DEEP_MINI_ITX]
const center = (box, i) => (box.min[i] + box.max[i]) / 2
const validBox = (box, n = 3) =>
  Array.from(
    { length: n },
    (_, i) => Number.isFinite(box?.min?.[i]) && Number.isFinite(box?.max?.[i]) && box.max[i] > box.min[i],
  ).every(Boolean)

// Only unlisted members of a known mounting family can enter a trial.
// A measured envelope belongs to a particular tray and orientation. It
// must not increase ATX limits or imply a manufacturer support claim.
export function boardFit(h, b) {
  const no = { fits: false, trial: false }
  const form = BoardForm.of(b?.shape)
  if (!h || !form || form === BoardForm.PROPRIETARY) return no
  if (BoardForm.has(h.formats, form)) {
    if ((h.maxW && b.w > h.maxW) || (h.maxH && b.h > h.maxH)) return no
    return { fits: true, trial: false }
  }
  const seat = h.mounts?.board,
    gpu = h.mounts?.gpu,
    mount = b.mount
  if (
    !compact.includes(form) ||
    !BoardForm.has(h.formats, BoardForm.MINI_ITX) ||
    !CardLayout.has([CardLayout.DIRECT, CardLayout.RISER], h.layout) ||
    PegMount.is(b.pegMount?.kind, PegMount.REAR_DIRECT) ||
    !seat?.holes?.length ||
    !Number.isFinite(seat.trayZ) ||
    mount?.holes?.length !== 4 ||
    !(mount.thickness > 0) ||
    !validBox(seat.io) ||
    !validBox(mount.io) ||
    !validBox(mount.peg) ||
    !Array.isArray(mount.outliers) ||
    !h.keepouts?.length
  )
    return no
  const w = Math.max(b.w, mount.width),
    height = Math.max(b.h, mount.height)
  const limit = h.trialEnvelope || { width: h.maxW, height: h.maxH }
  if (!(w > 0 && height > 0 && w <= limit.width && height <= limit.height)) return no
  const origin = boardOrigin(h, b)
  const posts = registerStandoffs(seat, mount, origin)
  if (!posts?.ok) return no
  const [x, y, z] = origin
  const rear = Math.hypot(...[1, 2].map((i) => origin[i] + center(mount.io, i) - center(seat.io, i)))
  // Screen registration only. Flange tabs and lips need a physical check.
  if (
    !(rear <= 4) ||
    [1, 2].some((i) => seat.io.max[i] - seat.io.min[i] + 0.5 < mount.io.max[i] - mount.io.min[i])
  )
    return no
  const peg = y + center(mount.peg, 1)
  if (CardLayout.is(h.layout, CardLayout.RISER)) {
    const host = gpu?.riser?.host
    if (host?.follow) {
      const tip = boardTip(b, origin),
        at = riserHostAt(host, tip)
      if (!at || !(Math.hypot(...at.map((n, i) => n - tip[i])) <= 0.5)) return no
    } else if (!(Math.abs(peg - host?.at?.[1]) <= 0.5)) return no
  } else {
    const pitch = gpu?.receiver?.pitch
    if (!(pitch > 0 && gpu.slots > 0)) return no
    const offset = (gpu.at[1] - peg) / pitch
    // The receiver datum is a bracket edge, not the socket centre.
    const row = Math.round(offset)
    if (Math.abs(offset - row) > 0.2 || row + (gpu.firstPosition || 1) < 1 || row >= gpu.slots) return no
  }
  const trayGap =
    z +
    Math.min(-mount.thickness, ...mount.outliers.filter((q) => q.min[0] >= 0).map((q) => q.min[2])) -
    seat.trayZ
  if (!(trayGap > 0)) return no
  if (
    slideKeepouts(h.keepouts, boardSlideMoves(h, b)).some(
      (k) =>
        validBox(k) &&
        k.min[0] < x + w &&
        k.max[0] > x &&
        k.min[1] < y &&
        k.max[1] > y - height &&
        k.min[2] < z &&
        k.max[2] > z - mount.thickness,
    )
  )
    return no
  const covered = (h.routing?.zones || [])
    .filter((q) => {
      if (q.role !== 'window' || q.axis !== 2) return false
      const a = q.gate || q
      return (
        a.at?.[2] < z &&
        a.at[0] - a.size?.[0] / 2 >= x &&
        a.at[0] + a.size[0] / 2 <= x + w &&
        a.at[1] - a.size[1] / 2 >= y - height &&
        a.at[1] + a.size[1] / 2 <= y
      )
    })
    .map((q) => q.id)
  return { fits: true, trial: true, covered, postError: posts.worst, rear, trayGap }
}
