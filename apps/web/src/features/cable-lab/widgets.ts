// SPDX-License-Identifier: AGPL-3.0-only
import { getLocale, msgText } from '@partscope/i18n'
import { modelText } from './translation.ts'
import type { LabWire, LabScene, LabContext, Connection } from './types.ts'
import { color } from './view.ts'
import { keyOf, topology, connection } from './wiring.ts'
import { portals } from '@partscope/fit/loom/corridor'
import { legend } from './profile.ts'
type PanelContext = Pick<LabContext, 'base' | 'bank' | 'live' | 'prefs' | 'focus' | 'sel'>

export const esc = (s: string | undefined) =>
  String(s ?? '').replace(
    /[<>&"]/g,
    (v) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[v] ?? v,
  )
const icons: Record<string, string> = {
  book: 'M3 4h5a4 4 0 0 1 4 3 4 4 0 0 1 4-3h5v15h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3zM12 7v14',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  undo: 'M9 5 4 10l5 5m-5-5h10a6 6 0 0 1 0 12h-3',
  close: 'M6 6l12 12M6 18 18 6',
  compare: 'M12 2v20M8 5H3v14h5m8-14h5v14h-5',
  chev: 'm9 6 6 6-6 6',
  check: 'm5 12 5 5L20 7',
  err: 'M12 8v4m0 4v1M2.5 12a9.5 9.5 0 1 0 19 0 9.5 9.5 0 1 0-19 0',
  eye: 'M2 12Q12 -3 22 12Q12 27 2 12M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  pin: 'M8 4h8l-1 6 4 4H5l4-4zM12 14v7',
  fan: 'M10 10C7 4 13 1 16 4c2 2-1 4-2 6m0 1c6-4 10 2 6 5-2 2-4-1-6-2m-1 0c4 6-3 10-5 6-2-3 1-4 2-6m0-1c-7 4-10-3-6-5 2-2 4 1 6 2M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
}
export const ico = (t: string) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[t] + '"/></svg>'
const fans: Record<string, () => string> = {
  'front-140-1': () => msgText('cable.frontTop'),
  'front-140-2': () => msgText('cable.frontMiddle'),
  'front-140-3': () => msgText('cable.frontLow'),
  'rear-140-1': () => msgText('cable.rear'),
  'shroud-120-2': () => msgText('cable.shroudRear'),
  'shroud-120-3': () => msgText('cable.shroudFront'),
  'rear-140-a': () => msgText('cable.rear140'),
  'cooler/front': () => msgText('cable.towerFront'),
  'cooler/middle': () => msgText('cable.towerMiddle'),
  'cooler/rear': () => msgText('cable.towerRear'),
  'cooler/cpu': () => msgText('cable.aioCombined'),
  'cooler/rad-output': () => msgText('cable.radiatorTrio'),
  'cooler/pump': () => msgText('cable.pump'),
  'cooler/rad-1': () => msgText('cable.radiatorRear'),
  'cooler/rad-2': () => msgText('cable.radiatorMiddle'),
  'cooler/rad-3': () => msgText('cable.radiatorFront'),
  'cooler/link-1': () => msgText('cable.radiatorLink'),
}
export const meter = (a: number) =>
  Number(a || 0)
    .toFixed(2)
    .replace(/\.?0+$/, '')
export const slots = (s: string) => fans[s]?.() || modelText(s)
const windowNames: Record<string, () => string> = {
  'over-tray': () => msgText('cable.trayTop'),
  'tray-right-return': () => msgText('cable.psuGap'),
  'side-window': () => msgText('cable.boardSide'),
  'up-window': () => msgText('cable.topOpening'),
  'bottom-window': () => msgText('cable.bottomSlot'),
  'tray-top-rear': () => msgText('cable.trayTopRear'),
  'pcie-bracket-gap': () => msgText('cable.bracketGap'),
}
export const gateName = (g: { id?: string; label?: string }) =>
  (g.id && windowNames[g.id]?.()) || modelText(g.label || g.id || '')
export const nameOf = (s: LabWire | undefined) => {
  if (!s) return msgText('cable.disconnected')
  const h = s.line
  if (h.adapter) return msgText('cable.splitterReturn', h.adapter)
  if (h.control) return msgText('cable.hubControl')
  if (h.slot) return slots(h.slot)
  if (h.family === 'sata') return msgText('cable.hubSata')
  if (h.kind === 'hose') return msgText('cable.hose', h.id.split('-').pop() ?? '')
  return modelText(h.header && h.id.endsWith('→ ' + h.header) ? h.id.split(' → ')[0] || h.id : h.id)
}
export const groupLabel = (s: LabWire) =>
  s.line.usage === 'link' ? msgText('cable.rearLink') : modelText(s.line.header || '')
export const route = (s: LabWire) =>
  (s.report.through || [])
    .filter((g) => g.kind !== 'strap')
    .map(gateName)
    .join(' → ')
const held = (s: LabWire) =>
  (s.report.through || [])
    .filter((g) => g.kind === 'strap')
    .map((g) => modelText(g.label || ''))
    .join(getLocale() === 'en' ? ', ' : '、')
const opt = (id: string | undefined, text: string, sel: string | undefined) =>
  '<option value="' + esc(id) + '"' + (id === sel ? ' selected' : '') + '>' + esc(text) + '</option>'
const btn = (k: string, t: string) => '<button class="tiny" data-fn="' + k + '">' + esc(t) + '</button>'
const radio = (id: string, current: string) => ' aria-pressed="' + (id === current) + '" '
const title = (s: string, sub: string, f = '') =>
  '<div class="row"><h3>' + s + '</h3>' + f + '</div><p>' + sub + '</p>'
const note = (t: string) => '<div class="hint">' + t + '</div>'
const dot = (s: LabWire) => '<i class="stripe" style="background:' + color(s.line) + '"></i>'
export const reason = (f: string, d: LabScene) => {
  if (f === '@rad') return msgText('cable.radiatorCpu')
  if (f?.startsWith('@')) return legend[+f.slice(1)]?.[1]()
  return nameOf(d.sol.find((s) => keyOf(s) === f))
}
function item(s: LabWire | undefined, selected: string, subtitle = '', end = '', name = '', group = '') {
  if (!s) return ''
  const id = group || keyOf(s)
  const way = [groupLabel(s), route(s)].filter(Boolean).join('　·　') || msgText('cable.directConnection')
  return (
    '<button class="line" data-focus="' +
    esc(id) +
    '" ' +
    radio(id, selected) +
    '>' +
    dot(s) +
    '<span><strong>' +
    esc(name || nameOf(s)) +
    '</strong><small>' +
    esc(subtitle || way) +
    '</small></span>' +
    (end ? '<em>' + esc(end) + '</em>' : ico(selected === id ? 'eye' : 'chev')) +
    '</button>'
  )
}
export function wireList(ctx: PanelContext) {
  let d = ctx.live,
    f = ctx.focus
  const group = (label: string, ls: LabWire[]) =>
    ls.length
      ? '<div class="section"><h3>' +
        label +
        '</h3>' +
        ls
          .map((s) =>
            item(
              s,
              f,
              [groupLabel(s), route(s), held(s)].filter(Boolean).join(' · ') ||
                msgText('cable.directEndpoints'),
              s.tracks.length > 1 ? msgText('cable.wires', s.tracks.length) : '',
            ),
          )
          .join('') +
        '</div>'
      : ''
  return (
    title(
      msgText('cable.connected', d.sol.length),
      msgText('cable.highlightHelp'),
      btn('clear', msgText('cable.showAll')),
    ) +
    group(
      msgText('cable.power'),
      d.sol.filter((s) => ['eps', 'atx', 'gpu', 'ac', 'sata'].includes(s.line.family)),
    ) +
    group(
      msgText('cable.fansPump'),
      d.sol.filter((s) => s.line.family === 'pwm'),
    ) +
    group(
      msgText('cable.frontIO'),
      d.sol.filter((s) => ['audio', 'usb19', 'usb2', 'panel', 'type-e'].includes(s.line.family)),
    ) +
    group(
      msgText('cable.hoses'),
      d.sol.filter((s) => s.line.kind === 'hose'),
    )
  )
}
export function fanPlan(ctx: PanelContext) {
  const { base, live, focus, bank, prefs } = ctx
  if (!bank) {
    const at = (f: string) => live.sol.find((s) => s.line.family === f || s.line.slot === f)
    return (
      title(
        msgText('cable.stockFans'),
        msgText('cable.rotationHelp'),
        btn('back', msgText('cable.rearView')),
      ) +
      '<div class="checks">' +
      item(
        at('cooler/rad-output'),
        focus,
        msgText('cable.fanExitHelp'),
        '180°',
        msgText('cable.rearEdge'),
        '@rad',
      ) +
      item(at('cooler/pump'), focus, msgText('cable.pumpHelp'), '', msgText('cable.pumpControl')) +
      item(at('rear-140-a'), focus, msgText('cable.caseFanHelp'), '180°', msgText('cable.rearCaseFan')) +
      '</div>' +
      '<div class="section">' +
      title(msgText('cable.hiddenRuns'), msgText('cable.hiddenHelp'), btn('clear', msgText('cable.clear'))) +
      item(at('eps'), focus, msgText('cable.cpuPowerHelp'), '', msgText('cable.cpuPower')) +
      item(at('audio'), focus, msgText('cable.audioHelp'), '', msgText('cable.frontAudio')) +
      item(at('panel'), focus, msgText('cable.panelHelp'), '', msgText('cable.powerSwitch')) +
      '</div>' +
      note(msgText('cable.singleFanHelp'))
    )
  }
  const plan = topology(base, bank, prefs)
  const select = (g: Connection, mode: string, options: string, desc: string) =>
    '<label class="gsettings"><span>' +
    desc +
    '</span><select aria-label="' +
    esc(modelText(g.label) + ' ' + desc) +
    '" data-field="' +
    mode +
    '" data-k="' +
    esc(g.id) +
    '">' +
    options +
    '</select></label>'
  const blocks = plan.groups
    .map((g) => {
      const id = g.id,
        port = g.header || msgText('cable.unassigned'),
        tach = g.tach
      let opts =
        opt('auto', msgText('cable.autoPort', port), prefs.headers[id] || 'auto') +
        plan.available
          .map((p) =>
            opt(p.id, p.usage === 'full-speed' ? msgText('cable.fullSpeed', p.id) : p.id, prefs.headers[id]),
          )
          .join('')
      const text = g.direct ? msgText('cable.directFan', slots(g.id)) : modelText(g.label)
      let rpm =
        opt('auto', msgText('cable.autoPort', slots(tach)), prefs.rpm[id] || 'auto') +
        g.members.map((s) => opt(keyOf(s), slots(keyOf(s)), prefs.rpm[id])).join('')
      return (
        '<div class="block"><div class="trow">' +
        esc(text) +
        '<small>' +
        meter(g.amps) +
        ' A' +
        (g.capacity ? ' / ' + meter(g.capacity) + ' A' : '') +
        (g.controlOnly ? ' · SATA' : '') +
        '</small></div>' +
        select(g, 'headers', opts, msgText('cable.header')) +
        (g.members.length > 1 ? select(g, 'rpm', rpm, msgText('cable.rpmSource')) : '') +
        '</div>'
      )
    })
    .join('')
  const messages = (arr: string[], c: string) =>
    arr.length ? '<div class="alertbox ' + c + '">' + arr.map(esc).join('<br>') + '</div>' : ''
  const targets: [string, string][] = [
    ['hub', msgText('cable.caseHub')],
    ['direct', msgText('cable.direct')],
    ['A', msgText('cable.splitter', 'A')],
    ['B', msgText('cable.splitter', 'B')],
    ['C', msgText('cable.splitter', 'C')],
  ]
  const rows = plan.fans
    .map((s) => {
      const k = keyOf(s),
        target = connection(prefs, k)
      const port = plan.groups.find((g) => g.id === 'hub')?.ports?.[k]?.label?.match(/FAN [0-9]+/)?.[0]
      return (
        '<div class="fan"><button data-focus="' +
        k +
        '" ' +
        radio(k, focus) +
        '>' +
        ico('fan') +
        esc(slots(k)) +
        '<b>' +
        k.split('-')[1] +
        ' mm</b></button><select aria-label="' +
        esc(msgText('cable.wiringFor', slots(k))) +
        '" data-field="targets" data-k="' +
        k +
        '">' +
        targets.map(([v, n]) => opt(v, n + (v === 'hub' && port ? ' · ' + port : ''), target)).join('') +
        '</select></div>'
      )
    })
    .join('')
  const cooler = live.sol.filter((s) => s.line.usage === 'cpu' || s.line.usage === 'pump')
  return (
    title(
      msgText('cable.onHub', plan.hubFans, plan.fans.length),
      msgText('cable.fanHelp'),
      btn('mix', msgText('cable.mixed')),
    ) +
    '<div class="checks">' +
    rows +
    '</div>' +
    messages(plan.errors, 'error') +
    messages(plan.alerts, '') +
    '<div class="section"><h3>' +
    msgText('cable.boardConnections') +
    '</h3>' +
    blocks +
    '</div>' +
    '<div class="section"><h3>' +
    msgText('cable.cpuCooling') +
    '</h3>' +
    cooler.map((s) => item(s, focus)).join('') +
    '</div>' +
    note(msgText('cable.splitterHelp'))
  )
}
const canChange = (s: LabWire) =>
  s.line.kind === 'wire' && !['link', 'pump'].includes(s.line.usage ?? '') && s.line.family !== 'ac'
export function gates(ctx: PanelContext) {
  const { base, live } = ctx,
    arr = live.sol.filter(canChange)
  const groups = portals(base.world).filter(
    (g) => !g.id.startsWith('tray-fold-') && !g.id.startsWith('tray-tail-'),
  )
  let selected =
    arr.find((s) => keyOf(s) === ctx.sel) ||
    arr.find((s) => s.line.family === (base.name === 'mf' ? 'gpu' : 'usb19')) ||
    arr[0]
  if (!selected) throw Error('Missing selectable cable')
  return { arr, groups, selected }
}
export function pinView(ctx: PanelContext) {
  let { arr, groups, selected } = gates(ctx),
    k = keyOf(selected)
  const locks = Object.entries(ctx.prefs.windows),
    p = ctx.prefs.windows[k] || ''
  const sel =
    '<select class="gateSelect" id="sel" aria-label="' +
    esc(msgText('cable.chooseCable')) +
    '">' +
    arr
      .map((s) => opt(keyOf(s), nameOf(s) + (s.line.header ? ' → ' + modelText(s.line.header) : ''), k))
      .join('') +
    '</select>'
  const pins = groups
    .map(
      (g, i) =>
        '<button class="gate" data-gate="' +
        g.id +
        '" ' +
        radio(g.id, p) +
        ' title="' +
        esc(modelText(g.label || g.id)) +
        '"><span>' +
        (i + 1) +
        '</span>' +
        esc(gateName(g)) +
        '</button>',
    )
    .join('')
  const idToName = (id: string) => {
    let s = arr.find((q) => keyOf(q) === id)
    return s ? nameOf(s) : modelText(id)
  }
  const tags = locks
    .map(
      ([id, gid]) =>
        '<button data-drop="' +
        esc(id) +
        '" title="' +
        esc(msgText('cable.clearChoice')) +
        '">' +
        esc(idToName(id)) +
        ' · ' +
        esc(gateName(groups.find((g) => g.id === gid) || { id: gid, label: gid })) +
        ' ×</button>',
    )
    .join('')
  return (
    title(msgText('cable.chooseOpening'), msgText('cable.chooseOpeningHelp')) +
    sel +
    '<p>' +
    esc(msgText('cable.currentPath', route(selected) || msgText('cable.noOpenings'))) +
    '</p><div class="gates"><button class="gate" data-gate="" ' +
    radio('', p) +
    '>' +
    msgText('cable.auto') +
    '</button>' +
    pins +
    '</div>' +
    '<div class="section"><div class="row"><h3>' +
    msgText('cable.assigned', locks.length) +
    '</h3>' +
    (locks.length ? btn('unpin', msgText('cable.clearAll')) : '') +
    '</div><div class="locks">' +
    tags +
    '</div></div>' +
    note(msgText('cable.openingHelp'))
  )
}
