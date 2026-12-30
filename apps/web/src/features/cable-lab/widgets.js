// SPDX-License-Identifier: AGPL-3.0-only
import { color } from './view.js'
import { keyOf, topology, connection, config, onHub } from './wiring.js'
import { portals } from '@partscope/fit/loom/corridor'
import { legend } from './profile.js'
export const $ = (s) => document.querySelector(s)
export const all = (s) => [...document.querySelectorAll(s)]
export const esc = (s) =>
  String(s ?? '').replace(/[<>&"]/g, (v) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[v])
const icons = {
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
export const ico = (t) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[t] + '"/></svg>'
export const fans = {
  'front-140-1': '前上',
  'front-140-2': '前中',
  'front-140-3': '前下',
  'rear-140-1': '后置',
  'shroud-120-2': '仓顶后',
  'shroud-120-3': '仓顶前',
  'rear-140-a': '后置 140',
  'cooler/front': '塔前风扇',
  'cooler/middle': '塔间风扇',
  'cooler/rear': '塔后风扇',
  'cooler/cpu': '水冷一体线',
  'cooler/rad-output': '三把冷排扇',
  'cooler/pump': '水泵',
  'cooler/rad-1': '后侧冷排扇',
  'cooler/rad-2': '中间冷排扇',
  'cooler/rad-3': '前侧冷排扇',
  'cooler/link-1': '冷排串接桥',
}
export const meter = (a) =>
  Number(a || 0)
    .toFixed(2)
    .replace(/\.?0+$/, '')
export const slots = (s) => fans[s] || s
const windowNames = {
  'over-tray': '托盘上沿',
  'tray-right-return': '电源侧缝',
  'side-window': '主板侧窗',
  'up-window': '上方小窗',
  'bottom-window': '下方横窗',
  'tray-top-rear': '托盘上后沿',
  'pcie-bracket-gap': 'PCIe 挡板间隙',
}
export const gateName = (g) => windowNames[g.id] || g.label
export const nameOf = (s) => {
  if (!s) return '未接入'
  const h = s.line
  if (h.adapter) return '分线器 ' + h.adapter + ' 回线'
  if (h.control) return 'Hub 调速回线'
  if (h.slot) return slots(h.slot)
  if (h.family === 'sata') return 'Hub · SATA 供电'
  if (h.kind === 'hose') return '冷却液管 ' + h.id.split('-').pop()
  return h.header && h.id.endsWith('→ ' + h.header) ? h.id.split(' → ')[0] : h.id
}
export const groupLabel = (s) => (s.line.usage === 'link' ? '冷排后侧串接' : s.line.header || '')
export const route = (s) =>
  (s.report.through || [])
    .filter((g) => g.kind !== 'strap')
    .map(gateName)
    .join(' → ')
const held = (s) =>
  (s.report.through || [])
    .filter((g) => g.kind === 'strap')
    .map((g) => g.label)
    .join('、')
const opt = (id, text, sel) =>
  '<option value="' + esc(id) + '"' + (id === sel ? ' selected' : '') + '>' + esc(text) + '</option>'
const btn = (k, t) => '<button class="tiny" data-fn="' + k + '">' + esc(t) + '</button>'
const radio = (id, current) => ' aria-pressed="' + (id === current) + '" '
const title = (s, sub, f = '') => '<div class="row"><h3>' + s + '</h3>' + f + '</div><p>' + sub + '</p>'
const note = (t) => '<div class="hint">' + t + '</div>'
const dot = (s) => '<i class="stripe" style="background:' + color(s.line) + '"></i>'
export const reason = (f, d) => {
  if (f === '@rad') return '冷排风扇串接 → CPU_FAN1'
  if (f?.startsWith('@')) return legend[+f.slice(1)]?.[1]
  return nameOf(d.sol.find((s) => keyOf(s) === f))
}
function item(s, selected, subtitle = '', end = '', name = '', group = '') {
  if (!s) return ''
  const id = group || keyOf(s)
  const way = [groupLabel(s), route(s)].filter(Boolean).join('　·　') || '端点之间直连'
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
export function wireList(ctx) {
  let d = ctx.live,
    f = ctx.focus
  const group = (label, ls) =>
    ls.length
      ? '<div class="section"><h3>' +
        label +
        '</h3>' +
        ls
          .map((s) =>
            item(
              s,
              f,
              [groupLabel(s), route(s), held(s)].filter(Boolean).join(' · ') || '两端直接连接',
              s.tracks.length > 1 ? s.tracks.length + ' 根' : '',
            ),
          )
          .join('') +
        '</div>'
      : ''
  return (
    title(
      '已连接 ' + d.sol.length + ' 条',
      '点选一条线高亮查看，切到透视可看完整路径。',
      btn('clear', '全部显示'),
    ) +
    group(
      '供电',
      d.sol.filter((s) => ['eps', 'atx', 'gpu', 'ac', 'sata'].includes(s.line.family)),
    ) +
    group(
      '风扇和水泵',
      d.sol.filter((s) => s.line.family === 'pwm'),
    ) +
    group(
      '前置接口',
      d.sol.filter((s) => ['audio', 'usb19', 'usb2', 'panel', 'type-e'].includes(s.line.family)),
    ) +
    group(
      '水冷管',
      d.sol.filter((s) => s.line.kind === 'hose'),
    )
  )
}
export function fanPlan(ctx) {
  const { base, live, focus, bank, prefs } = ctx
  if (!bank) {
    const at = (f) => live.sol.find((s) => s.line.family === f || s.line.slot === f)
    return (
      title('G360 原装三联扇', '三把风扇各自绕轴转 180°，保持原来的风向。', btn('back', '查看背面')) +
      '<div class="checks">' +
      item(
        at('cooler/rad-output'),
        focus,
        '三把风扇从后缘出线，串接到 CPU_FAN1',
        '180°',
        '冷排后缘',
        '@rad',
      ) +
      item(at('cooler/pump'), focus, '沿 VRM 上沿回接 PUMP_SYS1，保留冷头根部短段', '', '水泵控制线') +
      item(at('rear-140-a'), focus, '出线口朝下，从后部沿板边接 SYS_FAN1', '180°', '机箱后扇') +
      '</div>' +
      '<div class="section">' +
      title('正面藏线', '选中路径后可切到背面或透视查看。', btn('clear', '取消高亮')) +
      item(at('eps'), focus, '从托盘上沿进入 CPU_PWR1，避开内存上方', '', 'CPU 供电') +
      item(at('audio'), focus, '沿 PCIe 插槽与挡板之间下行，转到显卡后面', '', '前置音频') +
      item(at('panel'), focus, '从主板下沿出线，在显卡背面横走', '', '开机与指示灯') +
      '</div>' +
      note('本例为单后扇，没有额外 Hub。风扇接 Hub、直连主板及共用分线器可在另四套 FLUX PRO 试装。')
    )
  }
  const plan = topology(base, bank, prefs)
  const select = (g, mode, options, desc) =>
    '<label class="gsettings"><span>' +
    desc +
    '</span><select aria-label="' +
    esc(g.label + ' ' + desc) +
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
        port = g.header || '未分配',
        tach = g.tach
      let opts =
        opt('auto', '自动 · ' + port, prefs.headers[id] || 'auto') +
        plan.available
          .map((p) => opt(p.id, p.id + (p.usage === 'full-speed' ? ' · 全速' : ''), prefs.headers[id]))
          .join('')
      const text = g.direct ? slots(g.id) + '直连' : g.label
      let rpm =
        opt('auto', '自动 · ' + slots(tach), prefs.rpm[id] || 'auto') +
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
        select(g, 'headers', opts, '主板接口') +
        (g.members.length > 1 ? select(g, 'rpm', rpm, '回传转速') : '') +
        '</div>'
      )
    })
    .join('')
  const messages = (arr, c) =>
    arr.length ? '<div class="alertbox ' + c + '">' + arr.map(esc).join('<br>') + '</div>' : ''
  const targets = [
    ['hub', '机箱 Hub'],
    ['direct', '直连主板'],
    ['A', '分线器 A'],
    ['B', '分线器 B'],
    ['C', '分线器 C'],
  ]
  const rows = plan.fans
    .map((s) => {
      const k = keyOf(s),
        target = connection(prefs, k)
      const port = plan.groups.find((g) => g.id === 'hub')?.ports[k]?.label?.match(/FAN [0-9]+/)?.[0]
      return (
        '<div class="fan"><button data-focus="' +
        k +
        '" ' +
        radio(k, focus) +
        '>' +
        ico('fan') +
        slots(k) +
        '<b>' +
        k.split('-')[1] +
        ' mm</b></button><select aria-label="' +
        slots(k) +
        '接法" data-field="targets" data-k="' +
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
      '机箱风扇　' + plan.hubFans + ' / ' + plan.fans.length + ' 接 Hub',
      '点风扇名查看当前路径，每个分线器可接两把。',
      btn('mix', '试用混合接法'),
    ) +
    '<div class="checks">' +
    rows +
    '</div>' +
    messages(plan.errors, 'error') +
    messages(plan.alerts, '') +
    '<div class="section"><h3>主板接线</h3>' +
    blocks +
    '</div>' +
    '<div class="section"><h3>CPU 散热</h3>' +
    cooler.map((s) => item(s, focus)).join('') +
    '</div>' +
    note('机箱 Hub 由电源单独供电。分线器按另配的双路 PWM 线计算，每组只回传一把风扇的转速。')
  )
}
const canChange = (s) =>
  s.line.kind === 'wire' && !['link', 'pump'].includes(s.line.usage) && s.line.family !== 'ac'
export function gates(ctx) {
  const { base, live, prefs } = ctx,
    arr = live.sol.filter(canChange)
  const groups = portals(base.world).filter(
    (g) => !g.id.startsWith('tray-fold-') && !g.id.startsWith('tray-tail-'),
  )
  let selected =
    arr.find((s) => keyOf(s) === ctx.sel) ||
    arr.find((s) => s.line.family === (base.name === 'mf' ? 'gpu' : 'usb19')) ||
    arr[0]
  return { arr, groups, selected }
}
export function pinView(ctx) {
  let { arr, groups, selected } = gates(ctx),
    k = keyOf(selected)
  const locks = Object.entries(ctx.prefs.windows),
    p = ctx.prefs.windows[k] || ''
  const sel =
    '<select class="gateSelect" id="sel" aria-label="指定线缆">' +
    arr.map((s) => opt(keyOf(s), nameOf(s) + (s.line.header ? ' → ' + s.line.header : ''), k)).join('') +
    '</select>'
  const pins = groups
    .map(
      (g, i) =>
        '<button class="gate" data-gate="' +
        g.id +
        '" ' +
        radio(g.id, p) +
        ' title="' +
        esc(g.label) +
        '"><span>' +
        (i + 1) +
        '</span>' +
        esc(gateName(g)) +
        '</button>',
    )
    .join('')
  const idToName = (id) => {
    let s = arr.find((q) => keyOf(q) === id)
    return s ? nameOf(s) : id
  }
  const tags = locks
    .map(
      ([id, gid]) =>
        '<button data-drop="' +
        esc(id) +
        '" title="撤销此项指定">' +
        esc(idToName(id)) +
        ' · ' +
        esc(gateName(groups.find((g) => g.id === gid) || { id: gid, label: gid })) +
        ' ×</button>',
    )
    .join('')
  return (
    title('选一条线，指定穿线孔', '可点图中编号，也可直接选择下方孔位。') +
    sel +
    '<p>当前路径　' +
    esc(route(selected) || '未经过已标注孔位') +
    '</p><div class="gates"><button class="gate" data-gate="" ' +
    radio('', p) +
    '>自动选择</button>' +
    pins +
    '</div>' +
    '<div class="section"><div class="row"><h3>已指定 ' +
    locks.length +
    ' 条</h3>' +
    (locks.length ? btn('unpin', '全部撤销') : '') +
    '</div><div class="locks">' +
    tags +
    '</div></div>' +
    note('指定时会重新检查整束线是否穿过该孔。可用空间不足时保留上一次结果。上下左右都按正面观察方向命名。')
  )
}
