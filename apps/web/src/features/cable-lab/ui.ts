// SPDX-License-Identifier: AGPL-3.0-only
import { getLocale, msgText } from '@partscope/i18n'
import { modelText } from './translation.ts'
import type {
  LabContext,
  LabScene,
  Side,
  Preferences,
  Solution,
  SolveResponse,
  SolveRequest,
} from './types.ts'
import { catalog, legend } from './profile.ts'
import { startView, color } from './view.ts'
import { config, keyOf, topology } from './wiring.ts'
import { $, all } from './dom.ts'
import { esc, ico, slots, reason, wireList, fanPlan, gates, pinView } from './widgets.ts'
import { library, getCase, bootLocale } from './library.ts'
import './review.css'
const seq = ['mf', 'mx', 'nx', 'u36', 'a6']
let ctx: LabContext,
  rig: (typeof catalog)[number],
  key: string,
  view: ReturnType<typeof startView>,
  job: null | Worker = null,
  stamp = 0,
  tab = 'fans',
  mode = 'color',
  side: Side = 'f',
  before = false
const changed = () => JSON.stringify(ctx.prefs) !== JSON.stringify(ctx.applied)
function byid(k: string) {
  const entry = catalog.find((s) => s.id === k)
  if (!entry) throw Error('Unknown cable rig')
  return entry
}
const press = (els: string, k: string, test: string, type = 'pressed') =>
  all(els).forEach((el) => el.setAttribute('aria-' + type, el.dataset[k] === test ? 'true' : 'false'))
const plain = (s?: string) => String(s).replace(/front-140-(\d)|rear-140-1|shroud-120-[23]/g, (m) => slots(m))
function message(status: string, text?: string) {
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
  $('#apply').textContent = job
    ? msgText('cable.cancel')
    : dirty
      ? msgText('cable.apply')
      : msgText('cable.applied')
  $('#reset').disabled = !!job
  $('#sidebar').inert = !!job
  if (job) return
  if (forbidden && plan) message('error', plan.errors[0])
  else if (ctx.notice) message(ctx.notice[0], ctx.notice[1])
  else if (dirty) message('pending', msgText('cable.pending'))
  else message('ok', msgText('cable.loaded', ctx.live.sol.length))
}
function classify(d: LabScene) {
  const candidates = d.sol.map((s) => color(s.line))
  $('#legend').innerHTML = legend
    .map(([col, label], i) =>
      candidates.includes(col)
        ? '<button data-focus="@' +
          i +
          '"><b style="background:' +
          col +
          '"></b>' +
          (i === 5 && key === 'mf' ? msgText('cable.acInput') : label()) +
          '</button>'
        : '',
    )
    .join('')
}
function overlay() {
  if (!ctx) return
  const isBase = before && !!ctx.old
  $('#before').hidden = !isBase
  if (isBase && ctx.old) $('#before').src = ctx.old[side]
  $('#cables').style.visibility = isBase ? 'hidden' : 'visible'
  $('#plate').style.visibility = isBase ? 'hidden' : 'visible'
  $('#compare').setAttribute('aria-pressed', String(isBase))
  $('#compare').innerHTML = ico('compare') + (isBase ? msgText('cable.current') : msgText('cable.before'))
  $('#compare').hidden = !ctx.old
  press('[data-mode]', 'mode', mode)
  press('[data-side]', 'side', side)
  press('[data-focus]', 'focus', ctx.focus)
  const tag = $('#tag')
  let selected = ctx.live.sol.find((s) => keyOf(s) === ctx.focus)
  let label = isBase
    ? msgText('cable.originalRouting')
    : ctx.focus
      ? reason(ctx.focus, ctx.live)
      : mode === 'xray'
        ? msgText('cable.inspectXray')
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
      b.textContent = String(n + 1)
      b.title = modelText(g.label || g.id)
      b.setAttribute('aria-label', msgText('cable.selectInView', b.title))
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
  $('#tabs [data-tab="fans"]').textContent = ctx.bank
    ? msgText('cable.fanWiring')
    : msgText('cable.cableExits')
  press('[data-tab]', 'tab', tab, 'selected')
  el.innerHTML = (tab === 'fans' ? fanPlan : tab === 'gates' ? pinView : wireList)(ctx)
  el.scrollTop = pos
  setState()
}
function showWire(id: string) {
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
async function see(other: Side, reset = false) {
  const id = ++stamp
  side = other
  if (reset) before = false
  if (reset) view.home()
  await view.setSide(ctx.images, side, key)
  if (id === stamp) overlay()
}
function stop(text?: string) {
  if (!job) return
  job.terminate()
  job = null
  if (text) {
    ctx.notice = ['pending', text]
    setState()
  }
}
function install(solved: Solution, applied: Preferences, note?: [string, string]) {
  let live = { ...ctx.base, ...solved }
  try {
    view.lay(live)
  } catch (error) {
    console.error(error)
    view.lay(ctx.live)
    ctx.notice = ['error', msgText('cable.drawFailure')]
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
async function activate(k: string) {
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
    (ctx.bank ? 'FLUX PRO Noctua Edition' : 'MasterFrame 400 Mesh Gold') + '　·　' + msgText('cable.routing')
  ctx.focus = ''
  classify(ctx.live)
  rail(false)
  const draw = see('f', true)
  view.lay(ctx.live)
  await draw
}
function switchTab(t: string) {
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
function lock(g: string) {
  if (job || tab !== 'gates') return
  const k = keyOf(gates(ctx).selected)
  if (!g) delete ctx.prefs.windows[k]
  else ctx.prefs.windows[k] = g
  edit()
}
function changeFan(el: HTMLSelectElement) {
  const p = ctx.prefs,
    { field, k } = el.dataset
  if (!k || (field !== 'targets' && field !== 'rpm' && field !== 'headers') || !ctx.bank) return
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
    stop(msgText('cable.canceled'))
    return
  }
  if (!changed()) return
  if (JSON.stringify(ctx.prefs) === JSON.stringify(config())) {
    restore()
    return
  }
  before = false
  job = new Worker(new URL('./engine-entry.ts', import.meta.url), {
    type: 'module',
    name: 'PartScope cable lab',
  })
  setState()
  message('busy', msgText('cable.preparing'))
  overlay()
  const worker = job
  job.onmessage = ({ data: r }: MessageEvent<SolveResponse>) => {
    if (job !== worker) return
    if ('step' in r) {
      const { line, j, total, m } = r.step
      message(
        'busy',
        m
          ? msgText('cable.alternative', j, total, modelText(line))
          : msgText('cable.progress', j, total, modelText(line)),
      )
      return
    }
    stop()
    if ('ready' in r) {
      const seconds = (r.elapsed / 1000).toFixed(1)
      const info = msgText('cable.solved', r.ready.sol.length, seconds)
      install(r.ready, ctx.prefs, ['ok', info])
    } else {
      if (r.detail) console.error(r.detail)
      ctx.notice = ['error', msgText('cable.retained', r.errors?.[0] || msgText('cable.noRoute'))]
      setState()
    }
  }
  job.onerror = (e) => {
    console.error(e.message)
    stop()
    ctx.notice = ['error', msgText('cable.incomplete')]
    setState()
  }
  job.postMessage({
    locale: getLocale(),
    base: ctx.base,
    bank: ctx.bank,
    prefs: ctx.prefs,
  } satisfies SolveRequest)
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
  if (!rig.split) return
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
    if (!(e.target instanceof Element)) return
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
    if (dir === 'f' || dir === 'r') {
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
    if (!(el instanceof HTMLSelectElement)) return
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
      if (job) stop(msgText('cable.canceledResult'))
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
function fail(e: unknown) {
  console.error(e instanceof Error ? e.stack || e : e)
  $('#stage').classList.add('waiting')
  $('#opening').textContent = msgText('cable.loadFailure')
  $('#veil .spinner').hidden = true
}
async function init() {
  $('#stage').classList.add('waiting')
  for (const b of all('[data-ico]')) if (b.dataset.ico) b.insertAdjacentHTML('afterbegin', ico(b.dataset.ico))
  view = startView(showWire)
  $('#cases').innerHTML = seq
    .map(
      (k, i) =>
        '<button class="rig" data-rig="' +
        k +
        '"><img alt="" src="' +
        library[k]?.thumb +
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
