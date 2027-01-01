import { $t, msgText } from '@partscope/i18n'
import type { ModelComponent } from '@partscope/fit/types'
type Published = ReturnType<typeof import('../engine/publish.ts').product>
export type ProductData = Omit<Published, 'components'> & {
  components: (Published['components'][number] & ModelComponent)[]
  draft?: boolean
  preview?: string
}
import { mountStage, modes } from '../lib/stage.ts'
import '../lib/type.css'
import './sheet.css'
import { setupOffline } from './offline.ts'
window.PS_ASSETS = { ...window.PS_ASSETS, studio: './world/studio.hdr' }
function $(id: 'range'): HTMLInputElement
function $(id: 'type'): HTMLButtonElement
function $(id: string): HTMLElement
function $(id: string) {
  const node = document.getElementById(id)
  if (!node) throw new Error('Missing player element ' + id)
  return node
}
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, t: string) => {
  const x = document.createElement(tag)
  x.textContent = t
  return x
}
let stage: ReturnType<typeof mountStage> | undefined,
  selection = ''
const grades: Record<string, string> = {
  verified: msgText('atlas.viewerVerified'),
  corroborated: msgText('atlas.viewerCorroborated'),
  inferred: msgText('atlas.viewerInferred'),
  observed: msgText('atlas.viewerObserved'),
  unknown: msgText('atlas.viewerUnknown'),
}
async function run() {
  $('type').textContent = msgText('atlas.offlineSave')
  $('feedback').textContent = msgText('atlas.viewerLoading')
  $('reset').textContent = msgText('atlas.viewerReset')
  $('explode').textContent = msgText('atlas.viewerExplode')
  $('navigation').textContent = msgText('atlas.viewerNavigation')
  $('all').textContent = msgText('atlas.viewerAll')
  $('focus').textContent = msgText('atlas.viewerFocus')
  $('specs').textContent = msgText('atlas.viewerSpecs')
  $('range').setAttribute('aria-label', msgText('atlas.viewerExplode'))
  const raw = await fetch('./product.json'),
    data: ProductData = await raw.json()
  const { width, height, depth } = data.dimensions
  document.title = data.name + ' · PartScope'
  $('version').textContent = data.draft
    ? msgText('atlas.viewerDraft')
    : data.sandbox
      ? msgText('atlas.viewerSandbox')
      : 'v' + data.version
  if (!data.draft) setupOffline($('type')).catch(() => {})
  $('make').textContent = data.manufacturer + '  /  ' + data.variant
  $('title').textContent = data.name
  $('numbers').textContent = [width, height, depth].join(' × ') + ' mm'
  const range = $('range')
  range.oninput = () => stage?.act('explode', range.valueAsNumber)
  $('reset').onclick = () => stage?.act('reset')
  $('all').onclick = () => stage?.act('restore')
  $('focus').onclick = () => stage?.act('focus', selection)
  const modeNodes: Record<string, HTMLButtonElement> = {}
  for (const [id, label] of Object.entries(modes)) {
    const b = el('button', label)
    $('tools').append(b)
    b.onclick = () => stage?.act('view', id)
    modeNodes[id] = b
  }
  const ui = new Map<string, { b: HTMLButtonElement; h: HTMLButtonElement }>()
  for (const p of data.components.filter((a) => a.hotspot)) {
    const row = el('div', '')
    const b = el('button', $t(p.label))
    b.append(el('small', p.id))
    b.onclick = () => stage?.act('select', p.id)
    const h = el('button', msgText('atlas.viewerHide'))
    h.onclick = () => stage?.act('mute', p.id)
    row.append(b, h)
    $('parts').append(row)
    ui.set(p.id, { b, h })
  }
  $('count').textContent =
    ui.size === 1 ? msgText('atlas.viewerSingle', ui.size) : msgText('atlas.viewerCount', ui.size)
  for (const f of data.specs) {
    const row = el('div', '')
    row.append(
      el('small', $t(f.field)),
      el('b', $t(f.value)),
      el(
        'span',
        (grades[f.level] || grades.unknown) + (f.scope === 'sample' ? msgText('atlas.viewerSample') : '') ||
          '',
      ),
    )
    $('facts').append(row)
  }
  $('scope').textContent = $t(data.notice)
  stage = mountStage($('display'), './model.glb', data, (s) => {
    const p = data.components.find((o) => o.id === s.target)
    selection = s.target
    $('now').hidden = !p
    if (p) {
      const title = $('now').querySelector('h2'),
        detail = $('now').querySelector('small'),
        description = $('now').querySelector('p')
      if (title) title.textContent = $t(p.label)
      if (detail) detail.textContent = p.size.join(' × ') + ' mm · ' + (grades[p.level] || grades.unknown)
      if (description) description.textContent = $t(p.description)
    }
    $('feedback').textContent =
      s.error ||
      (!s.loaded ? msgText('atlas.viewerLoading') : s.ibl === false ? msgText('atlas.viewerEnvironment') : '')
    $('feedback').hidden = !$('feedback').textContent
    for (const [id, { b, h }] of ui) {
      b.classList.toggle('current', id === s.target)
      h.textContent = s.muted.includes(id) ? msgText('atlas.viewerShow') : msgText('atlas.viewerHide')
    }
    for (const [id, b] of Object.entries(modeNodes)) b.classList.toggle('current', id === s.view)
    $('range').value = String(s.amount)
  })
}
run().catch(() => {
  $('feedback').textContent = msgText('atlas.viewerFailure')
})
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) stage?.close()
})
