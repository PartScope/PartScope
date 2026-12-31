// SPDX-License-Identifier: AGPL-3.0-only
import { catalog, legend } from './profile.ts'
import { startView, color } from './view.js'
import { config, keyOf, topology } from './wiring.js'
import {
  $,
  all,
  esc,
  ico,
  slots,
  fans,
  meter,
  reason,
  nameOf,
  wireList,
  fanPlan,
  gates,
  pinView,
} from './widgets.js'
import { library, getCase, bootLocale } from './library.js'
import './review.css'
const seq = ['mf', 'mx', 'nx', 'u36', 'a6']
let deck,
  ctx,
  rig,
  key,
  view,
  job = null,
  stamp = 0,
  tab = 'fans',
  mode = 'color',
  side = 'f',
  before = false
const changed = () => JSON.stringify(ctx.prefs) !== JSON.stringify(ctx.applied)
const byid = (k) => catalog.find((s) => s.id === k)
const press = (els, k, test, type = 'pressed') =>
  all(els).forEach((el) => el.setAttribute('aria-' + type, el.dataset[k] === test ? 'true' : 'false'))
const plain = (s) => String(s).replace(/front-140-(\d)|rear-140-1|shroud-120-[23]/g, (m) => slots(m))
function message(status, text) {
  const el = $('#report')
  el.dataset.status = status
  el.innerHTML =
    (status === 'busy' ? '<i class="spinner"></i>' : ico(status === 'ok' ? 'check' : 'err')) +
    '<span>' +
    esc(plain(text)) +
    '</span>'
}
function setState() {
  let plan = ctx.bank ? topology(ctx.base, ctx.bank, ctx.prefs) : null
  const dirty = changed(),
    forbidden = plan?.errors.length || false
  $('#apply').classList.toggle('stop', !!job)
  $('#apply').disabled = !job && (!dirty || !!forbidden)
  $('#apply').textContent = job ? '取消计算' : dirty ? '应用并重算' : '已应用'
  $('#reset').disabled = !!job
  $('#sidebar').inert = !!job
  if (job) return
  if (forbidden) message('error', plan.errors[0])
  else if (ctx.notice) message(ctx.notice[0], ctx.notice[1])
  else if (dirty) message('pending', '有未应用的修改，图中保留上一次走线。')
  else message('ok', ctx.live.sol.length + ' 条连接已装入　·　未限制电线长度')
}
function classify(d) {
  const candidates = d.sol.map((s) => color(s.line))
  $('#legend').innerHTML = legend
    .map(([col, label], i) =>
      candidates.includes(col)
        ? '<button data-focus="@' +
          i +
          '"><b style="background:' +
          col +
          '"></b>' +
          (i === 5 && key === 'mf' ? '交流输入' : label) +
          '</button>'
        : '',
    )
    .join('')
}
function overlay() {
  if (!ctx) return
  const isBase = before && !!ctx.old
  $('#before').hidden = !isBase
  if (isBase) $('#before').src = ctx.old[side]
  $('#cables').style.visibility = isBase ? 'hidden' : 'visible'
  $('#plate').style.visibility = isBase ? 'hidden' : 'visible'
  $('#compare').setAttribute('aria-pressed', String(isBase))
  $('#compare').innerHTML = ico('compare') + (isBase ? '返回当前' : '调整前')
  $('#compare').hidden = !ctx.old
  press('[data-mode]', 'mode', mode)
  press('[data-side]', 'side', side)
  press('[data-focus]', 'focus', ctx.focus)
  const tag = $('#tag')
  let selected = ctx.live.sol.find((s) => keyOf(s) === ctx.focus)
  let label = isBase
    ? '初版走线 · 调整前'
    : ctx.focus
      ? reason(ctx.focus, ctx.live)
      : mode === 'xray'
        ? '透视 · 点击线缆查看连接'
        : ''
  tag.hidden = !label
  const rgb = selected
    ? color(selected.line)
    : ctx.focus === '@rad'
      ? '#ff90b7'
      : legend[+ctx.focus?.slice(1)]?.[0] || '#5be5ca'
  tag.innerHTML = label ? '<i style="background:' + (isBase ? '#ffba83' : rgb) + '"></i>' + esc(label) : ''
  const markers = $('#markers')
  markers.innerHTML = ''
  if (tab === 'gates' && !isBase) {
    const { groups, selected: s } = gates(ctx),
      v = ctx.prefs.windows[keyOf(s)]
    for (let [n, g] of groups.entries()) {
      const [x, y] = view.project(g.at),
        b = document.createElement('button')
      b.textContent = n + 1
      b.title = g.label
      b.setAttribute('aria-label', '在图中选择' + g.label)
      b.dataset.gate = g.id
      b.style.left = x + '%'
      b.style.top = y + '%'
      b.setAttribute('aria-pressed', String(g.id === v))
      markers.append(b)
    }
  }
  view.display(ctx.focus, mode === 'xray', mode !== 'plain')
}
function rail(keep = true) {
  let el = $('#sidebar'),
    pos = keep ? el.scrollTop : 0
  $('#tabs [data-tab="fans"]').textContent = ctx.bank ? '风扇接法' : '出线与藏线'
  press('[data-tab]', 'tab', tab, 'selected')
  el.innerHTML = (tab === 'fans' ? fanPlan : tab === 'gates' ? pinView : wireList)(ctx)
  el.scrollTop = pos
  setState()
}
function showWire(id) {
  const { arr } = gates(ctx)
  if (tab === 'gates' && arr.some((s) => keyOf(s) === id)) {
    ctx.sel = id
    ctx.focus = id
    rail()
  } else {
    if (tab === 'gates') {
      tab = 'list'
      rail(false)
    }
    ctx.focus = id === ctx.focus ? '' : id
    if (tab === 'list') rail()
  }
  if (mode === 'plain') mode = 'color'
  before = false
  overlay()
}
async function see(other, reset = false) {
  const id = ++stamp
  side = other
  if (reset) before = false
  if (reset) view.home()
  await view.setSide(ctx.images, side, key)
  if (id === stamp) overlay()
}
function stop(text) {
  if (!job) return
  job.terminate()
  job = null
  if (text) {
    ctx.notice = ['pending', text]
    setState()
  }
}
function install(solved, applied, note) {
  let live = { ...ctx.base, ...solved }
  try {
    view.lay(live)
  } catch (error) {
    console.error(error)
    view.lay(ctx.live)
    ctx.notice = ['error', '绘制失败，已保留上次走线。']
    rail()
    overlay()
    return
  }
  ctx.live = live
  ctx.applied = structuredClone(applied)
  ctx.notice = note || null
  before = false
  if (!ctx.focus.startsWith('@') && !live.sol.some((s) => keyOf(s) === ctx.focus)) ctx.focus = ''
  if (tab === 'gates') {
    ctx.sel = keyOf(gates(ctx).selected)
    ctx.focus = ctx.sel
  }
  classify(live)
  rail()
  overlay()
}
async function activate(k) {
  if (key === k) return
  stop()
  const loadIndex = ++stamp
  $('#stage').classList.add('waiting')
  const record = await getCase(k)
  if (loadIndex !== stamp) return
  key = k
  rig = byid(k)
  ctx = record
  history.replaceState(null, '', '#' + k)
  tab = 'fans'
  before = false
  $('#stage').classList.toggle('mf', key === 'mf')
  $('#stage').classList.add('waiting')
  press('[data-rig]', 'rig', k)
  if (matchMedia('(max-width:930px)').matches)
    $('#cases [aria-pressed=true]').scrollIntoView({ inline: 'center', block: 'nearest' })
  $('#kit').innerHTML =
    '<strong>' +
    esc(rig.board) +
    '</strong><span>/</span>' +
    [rig.cpu, rig.gpu, rig.cool, rig.psu].map(esc).join('<span>/</span>')
  $('#headline').textContent =
    (ctx.bank ? 'FLUX PRO Noctua Edition' : 'MasterFrame 400 Mesh Gold') + '　·　走线试装'
  ctx.focus = ''
  classify(ctx.live)
  rail(false)
  const draw = see('f', true)
  view.lay(ctx.live)
  await draw
}
function switchTab(t) {
  tab = t
  ctx.focus = ''
  before = false
  if (t === 'gates') {
    ctx.sel = keyOf(gates(ctx).selected)
    ctx.focus = ctx.sel
    view.home()
  }
  rail(false)
  overlay()
}
function edit() {
  before = false
  ctx.notice = null
  rail()
  overlay()
}
function lock(g) {
  if (job || tab !== 'gates') return
  const k = keyOf(gates(ctx).selected)
  if (!g) delete ctx.prefs.windows[k]
  else ctx.prefs.windows[k] = g
  edit()
}
function changeFan(el) {
  const p = ctx.prefs,
    { field, k } = el.dataset
  const v = el.value
  if (v === 'auto' || (v === 'hub' && field === 'targets')) delete p[field][k]
  else p[field][k] = v
  if (field === 'targets') {
    const plan = topology(ctx.base, ctx.bank, p)
    for (const entry of ['hub', 'A', 'B', 'C', ...plan.fans.map(keyOf)]) {
      const g = plan.groups.find((g) => g.id === entry)
      if (!g) {
        delete p.headers[entry]
        delete p.rpm[entry]
        if (entry === 'hub' || ['A', 'B', 'C'].includes(entry)) delete p.windows[entry]
      } else if (!g.members.some((s) => keyOf(s) === p.rpm[entry])) delete p.rpm[entry]
    }
    if (!plan.needsPower)
      for (const s of ctx.live.sol) if (s.line.family === 'sata') delete p.windows[keyOf(s)]
  }
  edit()
}
function solve() {
  if (job) {
    stop('已取消计算，保留上次走线。')
    return
  }
  if (!changed()) return
  if (JSON.stringify(ctx.prefs) === JSON.stringify(config())) {
    restore()
    return
  }
  before = false
  job = new Worker(new URL('./engine-entry.js', import.meta.url), {
    type: 'module',
    name: 'PartScope cable lab',
  })
  setState()
  message('busy', '准备机箱空间与接线点…')
  overlay()
  const worker = job
  job.onmessage = ({ data: r }) => {
    if (job !== worker) return
    if (r.step) {
      const { line, j, total, m, max } = r.step
      message('busy', (m ? '尝试其他走法　' : '求解　') + j + ' / ' + total + '　' + line)
      return
    }
    stop()
    if (r.ready) {
      const seconds = (r.elapsed / 1000).toFixed(1)
      const info = r.ready.sol.length + ' 条已接通　·　' + seconds + ' 秒　·　几何复核通过'
      install(r.ready, ctx.prefs, ['ok', info])
    } else {
      if (r.detail) console.error(r.detail)
      ctx.notice = ['error', (r.errors?.[0] || '本次未解出') + '。画面保留上次结果。']
      setState()
    }
  }
  job.onerror = (e) => {
    console.error(e.message)
    stop()
    ctx.notice = ['error', '计算未完成，已保留原走线。']
    setState()
  }
  job.postMessage({ base: ctx.base, bank: ctx.bank, prefs: ctx.prefs })
}
function restore() {
  if (job) stop()
  ctx.prefs = config()
  ctx.focus = ''
  ctx.notice = null
  ctx.sel = ''
  install(ctx.base, ctx.prefs)
  view.home()
}
function mix() {
  const p = ctx.prefs
  p.targets = { 'rear-140-1': 'direct', 'shroud-120-2': 'A', 'shroud-120-3': 'A' }
  p.headers = { 'rear-140-1': rig.direct, A: rig.split, hub: rig.header }
  p.rpm = {}
  for (const k of ['B', 'C']) delete p.windows[k]
  ctx.focus = ''
  edit()
}
function bind() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button')
    if (!el) return
    const { tab: t, rig: k, focus, side: dir, mode: m, fn, gate, drop } = el.dataset
    if (t) {
      switchTab(t)
      return
    }
    if (k) {
      activate(k).catch(fail)
      return
    }
    if (dir) {
      see(dir).catch(fail)
      return
    }
    if (m) {
      mode = m
      before = false
      if (m === 'plain') ctx.focus = ''
      overlay()
      return
    }
    if (focus !== undefined) {
      showWire(focus)
      return
    }
    if (gate !== undefined) {
      lock(gate)
      return
    }
    if (drop) {
      delete ctx.prefs.windows[drop]
      edit()
      return
    }
    if (fn === 'clear') {
      ctx.focus = ''
      before = false
      if (tab === 'list') rail()
      overlay()
    } else if (fn === 'mix') mix()
    else if (fn === 'back') see('r').catch(fail)
    else if (fn === 'unpin') {
      ctx.prefs.windows = {}
      edit()
    } else if (el.id === 'compare') {
      before = !before
      overlay()
    } else if (el.id === 'reset') restore()
    else if (el.id === 'apply') solve()
    else if (el.id === 'info') $('#help').showModal()
  })
  $('#sidebar').addEventListener('change', (e) => {
    const el = e.target
    if (el.id === 'sel') {
      ctx.sel = el.value
      ctx.focus = el.value
      before = false
      overlay()
      rail()
    } else if (el.dataset.field) changeFan(el)
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#help').open) {
      if (job) stop('已取消计算，保留上一次结果。')
      else if (before) {
        before = false
        overlay()
      } else if (ctx.focus) {
        ctx.focus = ''
        overlay()
      } else view.home()
    }
  })
}
function fail(e) {
  console.error(e.stack || e)
  $('#stage').classList.add('waiting')
  $('#opening').textContent = '载入失败。请用支持 WebGL 2 的新版 Edge 或 Chrome 打开。'
  $('#veil .spinner').hidden = true
}
async function init() {
  $('#stage').classList.add('waiting')
  for (let b of all('[data-ico]')) b.insertAdjacentHTML('afterbegin', ico(b.dataset.ico))
  view = startView()
  view.pick = showWire
  deck = library
  $('#cases').innerHTML = seq
    .map(
      (k, i) =>
        '<button class="rig" data-rig="' +
        k +
        '"><img alt="" src="' +
        deck[k].thumb +
        '"><span><small>' +
        (k === 'mf' ? 'MasterFrame 400' : 'FLUX PRO　0' + i) +
        '</small><strong>' +
        esc(k === 'mf' ? 'Z890I  /  G360' : byid(k).title) +
        '</strong></span></button>',
    )
    .join('')
  bind()
  const requested = new URL(location.href).hash.slice(1)
  await activate(seq.includes(requested) ? requested : 'mf')
  document.body.dataset.ready = 'true'
}
bootLocale()
init().catch(fail)
