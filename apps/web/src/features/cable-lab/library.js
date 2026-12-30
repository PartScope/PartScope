// SPDX-License-Identifier: AGPL-3.0-only
import { config } from './wiring.js'
import frames from './frames.json'
import { english } from './translation.js'

// Every network read is a versioned static image or an immutable JSON scene.
// A user selection stays in memory; worker code is part of the local build.
const media = import.meta.glob('./media/*', { query: '?url', import: 'default', eager: true })
const url = (file) => media['./media/' + file]
export const library = Object.fromEntries(frames.map(({ id }) => [id, { thumb: url(id + '-thumb.webp') }]))
const bufToHex = (b) => Array.from(new Uint8Array(b), (c) => c.toString(16).padStart(2, '0')).join('')
const pending = new Map()
async function unpack(id) {
  const f = frames.find((t) => t.id === id)
  if (!f) throw Error('Unknown selection')
  const reply = await fetch(url(id + '.gz'))
  if (!reply.ok) throw Error('Scene not available')
  const buf = await reply.arrayBuffer()
  if (buf.byteLength !== f.bytes || bufToHex(await crypto.subtle.digest('SHA-256', buf)) !== f.hash)
    throw Error('Unexpected scene data')
  const source = await new Response(
    new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).text()
  if (source.length !== f.length) throw Error('Unexpected scene length')
  const { base, bank } = JSON.parse(source)
  if (base.name !== id || base.sol.length !== f.links || !Array.isArray(base.world.obstacles))
    throw Error('Incomplete scene')
  const images = {},
    old = f.compare ? {} : null
  for (const s of ['f', 'r']) {
    const stem = id + '-' + s
    images[s] = { meta: f.images[s], image: url(stem + '.webp'), z: url(stem + '-z.png') }
    if (old) old[s] = url(stem + '-old.webp')
  }
  return Object.assign(library[id], {
    base,
    bank,
    old,
    images,
    live: base,
    applied: config(),
    prefs: config(),
    focus: '',
    sel: '',
  })
}
export async function getCase(id) {
  if (library[id]?.base) return library[id]
  if (!pending.has(id))
    pending.set(
      id,
      unpack(id).finally(() => pending.delete(id)),
    )
  return pending.get(id)
}

const q = new URL(location.href).searchParams.get('lang')
const en = q ? q === 'en' : !navigator.language.toLowerCase().startsWith('zh')
const attributes = ['title', 'alt', 'aria-label']
function translate(root) {
  if (root.nodeType === 3) {
    const s = root.nodeValue
    if (!/[\u3400-\u9fff]/.test(s)) return
    const t = english(s.trim())
    if (t !== s.trim()) root.nodeValue = s.replace(s.trim(), () => t)
    return
  }
  if (root.nodeType !== 1 || root.matches('script,style,svg,#language')) return
  for (const attr of attributes) {
    let src = root.getAttribute(attr)
    if (src) {
      const dest = english(src)
      if (src !== dest) root.setAttribute(attr, dest)
    }
  }
  for (const n of root.childNodes) translate(n)
}
export function bootLocale() {
  const rev = import.meta.env.VITE_PARTSCOPE_REVISION
  const source = document.getElementById('source')
  if (/^[a-f0-9]{40}$/.test(rev)) source.href += '/tree/' + rev
  document.documentElement.lang = en ? 'en' : 'zh-CN'
  document.getElementById('builder').href = './?lang=' + (en ? 'en' : 'zh-CN') + '#build/wiring'
  const switcher = document.getElementById('language')
  switcher.textContent = en ? '中文' : 'EN'
  switcher.href = '?lang=' + (en ? 'zh-CN' : 'en')
  switcher.onclick = () => {
    switcher.hash = location.hash
  }
  if (!en) return
  document.title = 'Cable routing · PartScope'
  source.textContent = 'Source'
  translate(document.body)
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') for (const n of r.addedNodes) translate(n)
      else translate(r.target)
    }
  }).observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: attributes,
  })
}
