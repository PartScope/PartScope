// Embedded into a single-file review. Keep runtime dependencies in the document.
import type { ReviewPage } from '../ps-review.ts'
function find<E extends HTMLElement = HTMLElement>(selector: string): E {
  const node = document.querySelector<E>(selector)
  if (!node) throw Error('Missing review element ' + selector)
  return node
}
const payload = find('#records').textContent
if (!payload) throw Error('Missing review data')
const data: ReviewPage = JSON.parse(payload)
const requested = new URL(location.href).searchParams.get('lang')
const locale =
  requested === 'zh-CN' || (requested !== 'en' && /^zh\b/i.test(navigator.language)) ? 'zh-CN' : 'en'
const messages = data.messages[locale]
type Label = keyof typeof messages
const text = (key: Label, ...args: (number | string)[]) =>
  messages[key].replace(/\{(\d+)\}/g, (token: string, i: string) => String(args[Number(i)] ?? token))
document.documentElement.lang = locale
document.title = 'PartScope · ' + text('review.title')
for (const [sel, key] of [
  ['.title', 'review.title'],
  ['#home', 'review.home'],
  ['aside h2', 'review.stations'],
  ['.sideHint', 'review.keys'],
  ['#empty', 'review.empty'],
  ['#decision', 'review.decision'],
  ['.limit h2', 'review.limits'],
  ['summary', 'review.sources'],
  ['footer', 'review.offline'],
] as const)
  find(sel).textContent = text(key)
for (const [sel, key] of [
  ['input', 'review.search'],
  ['select', 'review.switch'],
  ['#list', 'review.products'],
  ['.arrows button', 'review.previous'],
  ['.arrows button:last-child', 'review.next'],
  ['#actions', 'review.actions'],
  ['figure .media', 'review.zoom'],
  ['#tabs', 'review.choose'],
  ['dialog', 'review.full'],
  ['.close', 'review.close'],
] as const) {
  const elem = find(sel)
  elem.setAttribute('aria-label', text(key))
  if (elem.title) elem.title = text(key)
}
const input = find<HTMLInputElement>('input'),
  select = find<HTMLSelectElement>('select')
input.placeholder = text('review.search')
function el<K extends keyof HTMLElementTagNameMap>(tag: K, content?: string) {
  const node = document.createElement(tag)
  if (content !== undefined) node.textContent = content
  return node
}
const fmt = (v?: number | null) => v?.toLocaleString(locale) || '0'
const code = (n: number) => String(n).padStart(2, '0')
const dialog = find<HTMLDialogElement>('dialog'),
  img = find<HTMLImageElement>('dialog img')
function zoom(src: string | undefined, label: string) {
  if (!src) return
  img.classList.remove('full')
  img.src = src
  img.alt = label
  dialog.showModal()
  dialog.scrollTop = dialog.scrollLeft = 0
}
find('.close').onclick = () => dialog.close()
dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close()
}
img.onclick = () => img.classList.toggle('full')
function link(box: HTMLElement, title: string | undefined, href?: string | null, style?: string) {
  if (!href || !title) return
  const a = el('a', title + ' ↗')
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  a.href = href
  if (style) a.className = style
  box.append(a)
}
find<HTMLAnchorElement>('#home').href = data.home
find('time').textContent =
  new Date(data.at).toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Shanghai',
  }) +
  ' · ' +
  text('review.time')
find('#count').textContent =
  data.rows.filter((q) => 'catalog' in q && q.catalog).length +
  ' / ' +
  data.rows.length +
  ' ' +
  text('review.published')
let visible = data.rows,
  active =
    Number(location.hash.slice(1)) ||
    data.rows.find((t) => t.id === data.focus)?.slot ||
    data.rows[0]?.slot ||
    0,
  index = 0
type Picture = ReviewPage['media'][string][number]
let images: Picture[] = []
const shotLabel = (item: Picture, i: number) =>
  item.view
    ? text(('review.' + item.view) as 'review.hero' | 'review.inside' | 'review.port')
    : item.title || String(i + 1)
const pic = find<HTMLImageElement>('#pic')
function slide(n: number) {
  if (!images.length) return
  index = (n + images.length) % images.length
  const item = images[index]
  if (!item) return
  pic.src = item.src
  pic.alt = shotLabel(item, index)
  find('figcaption').textContent = item.caption || ''
  document
    .querySelectorAll('#tabs button')
    .forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)))
}
find('figure .media').onclick = () => zoom(pic.src, pic.alt)
function show(num: number) {
  const r = visible.find((q) => q.slot === num) || visible[0]
  if (!r) return
  active = r.slot
  select.value = String(active)
  document
    .querySelectorAll<HTMLButtonElement>('.item')
    .forEach((b) => b.setAttribute('aria-current', String(Number(b.value) === active)))
  const ready = 'trial' in r ? r : undefined
  find('#eyebrow').textContent = [
    text('review.station', code(active)),
    text(ready?.catalog ? 'review.listed' : 'review.queued'),
    text('review.frame', r.frame || '—'),
  ].join('   /   ')
  find('h1').textContent = r.title || r.name
  find('#sku').textContent = [r.brand, r.sku, text('review.references', fmt(r.references))]
    .filter(Boolean)
    .join('　·　')
  const a = find('#actions')
  a.replaceChildren()
  link(a, text('review.atlas'), ready?.catalog, 'primary')
  for (const [label, href] of r.targets || []) link(a, label, href)
  link(a, text('review.live'), r.live, ready?.catalog ? '' : 'primary')
  link(a, text('review.chat'), r.chat)
  images = data.media[r.id] || []
  find('figure').hidden = !images.length
  find('#tabs').replaceChildren()
  images.forEach((item, i) => {
    const b = el('button', shotLabel(item, i))
    b.onclick = () => slide(i)
    find('#tabs').append(b)
  })
  slide(0)
  find('#decision').textContent = text(ready?.catalog ? 'review.passed' : 'review.pending')
  find('#result').textContent = 'issueKey' in r ? text(r.issueKey) : r.highlight || text('review.awaiting')
  find('#limit').textContent = r.limit || ready?.scope || text('review.unavailable')
  find('.stats').replaceChildren()
  for (const [label, key] of [
    ['review.verified', 'verified'],
    ['review.observed', 'observed'],
    ['review.inferred', 'inferred'],
  ] as const) {
    const c = el('div')
    c.append(el('dt', text(label)), el('dd', fmt(ready?.grades?.[key])))
    find('.stats').append(c)
  }
  find('#mesh').textContent = ready?.parts
    ? text('review.totals', fmt(ready.parts), fmt(ready.triangles))
    : ''
  find('.checks').replaceChildren()
  for (const table of ready?.contacts || []) {
    find('.checks').append(el('h2', text('review.pins')))
    for (const c of table.checks) {
      const row = el('div')
      row.className = 'check'
      const names: Record<string, Label> = {
        closed: 'review.closed',
        open: 'review.open',
        half: 'review.half',
        full: 'review.wide',
        overview: 'review.overview',
      }
      const key = c.name ? names[c.name] : undefined
      row.append(
        el('span', key ? text(key) : (c.name ?? '—')),
        el('strong', fmt(c.hits) + ' / ' + fmt(table.count)),
      )
      find('.checks').append(row)
    }
  }
  find<HTMLDetailsElement>('#more').open = false
  find('#scope').textContent = ready?.scope || ''
  const evidence = find('.evidence')
  evidence.replaceChildren()
  for (const [name, u] of ready?.links || []) link(evidence, name, u)
}

function list() {
  const query = input.value.toLowerCase().replace(/\s+/g, '')
  visible = data.rows.filter((r) =>
    [r.title, r.sku, r.name, r.brand, r.id, code(r.slot)]
      .join('')
      .toLowerCase()
      .replace(/\s+/g, '')
      .includes(query),
  )
  find('#list').replaceChildren()
  select.replaceChildren()
  for (const r of visible) {
    const published = 'catalog' in r && r.catalog
    const btn = el('button')
    btn.className = 'item' + (published ? '' : ' held')
    btn.value = String(r.slot)
    const title = r.title || r.name
    const name = el('b', title)
    name.append(
      el(
        'i',
        text(published ? 'review.published' : 'review.queued') + ' · ' + text('review.frame', r.frame || '—'),
      ),
    )
    btn.append(el('span', code(r.slot)), name)
    btn.onclick = () => show(r.slot)
    find('#list').append(btn)
    select.add(new Option(code(r.slot) + '　' + title, String(r.slot)))
  }
  select.disabled = !visible.length
  find('#empty').hidden = !!visible.length
  find('#view').hidden = !visible.length
  show(active)
}
function step(d: number) {
  const i = visible.findIndex((r) => r.slot === active),
    next = visible[(i + d + visible.length) % visible.length]
  if (next) show(next.slot)
}
find('.arrows button').onclick = () => step(-1)
find('.arrows button:last-child').onclick = () => step(1)
input.oninput = list
select.onchange = () => show(Number(select.value))
window.onkeydown = (e) => {
  if (
    dialog.open ||
    (e.target instanceof Element && e.target.matches('input,select,textarea')) ||
    e.altKey ||
    e.metaKey ||
    e.ctrlKey ||
    !visible.length
  )
    return
  if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') slide(index + (e.key === 'ArrowRight' ? 1 : -1))
  else step(e.key === 'ArrowDown' ? 1 : -1)
}
for (const item of data.extra) {
  const article = el('article')
  if (item.src) {
    const b = el('button'),
      i = el('img')
    i.src = item.src
    i.alt = item.title
    b.className = 'media'
    b.onclick = () => zoom(item.src, item.title)
    b.append(i)
    article.append(b)
  }
  const txt = el('div'),
    actions = el('div')
  actions.className = 'links'
  link(actions, text('review.interactive'), item.link)
  link(actions, item.label || text('review.reference'), item.url)
  txt.append(el('h2', item.title), el('p', item.text), actions)
  article.append(txt)
  find('#extra').append(article)
}
list()
