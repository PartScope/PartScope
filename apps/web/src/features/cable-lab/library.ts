// SPDX-License-Identifier: AGPL-3.0-only
import type { LabContext, LabScene, LabWire, LabLine, Bank, Side } from './types.ts'
import { $ } from './dom.ts'
import { config } from './wiring.ts'
import frames from './frames.json'
import { formatMessage, getLocale, msgText } from '@partscope/i18n'

// Every network read is a versioned static image or an immutable JSON scene.
// A user selection stays in memory; worker code is part of the local build.
const media = import.meta.glob<string>('./media/*', { query: '?url', import: 'default', eager: true })
function url(file: string) {
  const value = media['./media/' + file]
  if (!value) throw Error('Missing scene file ' + file)
  return value
}
export const library = Object.fromEntries(frames.map(({ id }) => [id, { thumb: url(id + '-thumb.webp') }]))
const bufToHex = (b: ArrayBuffer) =>
  Array.from(new Uint8Array(b), (c) => c.toString(16).padStart(2, '0')).join('')
const loaded = new Map<string, LabContext>()
const pending = new Map<string, Promise<LabContext>>()
type SceneFile = {
  base: Omit<LabScene, 'sol'> & {
    sol: (Omit<LabWire, 'line'> & { line: Omit<LabLine, 'length'> & { length?: number } })[]
  }
  bank?: Bank | null
}
function decodeScene(text: string, id: string, links: number) {
  // Only scenes matching the bundled source digest reach this reader.
  const input: SceneFile = JSON.parse(text)
  const { base, bank } = input
  if (
    base.name !== id ||
    !Array.isArray(base.sol) ||
    base.sol.length !== links ||
    !Array.isArray(base.world.obstacles) ||
    !base.world.bounds ||
    !base.world.tray
  )
    throw Error('Incomplete scene')
  const sol = base.sol.map(({ line, ...wire }): LabWire => {
    if (
      !line.id ||
      !line.family ||
      !wire.tracks?.length ||
      !wire.report.ok ||
      (line.length == null && line.lengthMode !== 'free')
    )
      throw Error('Incomplete cable')
    // Free wires have no fixed length. Match the solver's unbounded length convention.
    return { ...wire, line: { ...line, length: line.length ?? Infinity } }
  })
  return { base: { ...base, sol }, bank }
}
async function unpack(id: string) {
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
  const { base, bank } = decodeScene(source, id, f.links)
  const imageFor = (side: Side) => {
    const stem = id + '-' + side
    return { meta: f.images[side], image: url(stem + '.webp'), z: url(stem + '-z.png') }
  }
  const images = { f: imageFor('f'), r: imageFor('r') }
  const old = f.compare ? { f: url(id + '-f-old.webp'), r: url(id + '-r-old.webp') } : null
  const record: LabContext = {
    thumb: url(id + '-thumb.webp'),
    base,
    bank,
    old,
    images,
    live: base,
    applied: config(),
    prefs: config(),
    focus: '',
    sel: '',
  }
  loaded.set(id, record)
  return record
}
export async function getCase(id: string) {
  const cached = loaded.get(id) || pending.get(id)
  if (cached) return cached
  const loading = unpack(id).finally(() => pending.delete(id))
  pending.set(id, loading)
  return loading
}

export function bootLocale() {
  const locale = getLocale()
  const rev: unknown = import.meta.env.VITE_PARTSCOPE_REVISION
  const source = $('#source')
  if (typeof rev === 'string' && /^[a-f0-9]{40}$/.test(rev)) source.href += '/tree/' + rev
  document.documentElement.lang = locale
  $('#builder').href = './?lang=' + locale + '#build/wiring'
  const switcher = $('#language')
  const target = locale === 'en' ? 'zh-CN' : 'en'
  switcher.textContent = target === 'en' ? 'EN' : formatMessage(target, 'shell.languageName')
  switcher.href = '?lang=' + target
  switcher.onclick = () => {
    switcher.hash = location.hash
  }

  document.title = msgText('cable.routing') + ' · PartScope'
  $('h1').textContent = msgText('cable.routing')
  $('#headline').textContent = msgText('cable.routing')
  $('#builder').textContent = msgText('cable.wireBuild')
  $('#source').textContent = msgText('cable.source')
  $('#info').textContent = msgText('cable.sources')
  $('[data-side="f"]').textContent = msgText('cable.front')
  $('[data-side="r"]').textContent = msgText('cable.back')
  $('[data-mode="color"] span').textContent = msgText('cable.color')
  $('[data-mode="plain"]').textContent = msgText('cable.black')
  $('[data-mode="xray"]').textContent = msgText('cable.xray')
  $('#compare').textContent = msgText('cable.before')
  $('#opening').textContent = msgText('cable.loading')
  $('[data-tab="fans"]').textContent = msgText('cable.fanWiring')
  $('[data-tab="gates"]').textContent = msgText('cable.openings')
  $('[data-tab="list"]').textContent = msgText('cable.cables')
  $('#reset').textContent = msgText('cable.reset')
  $('#apply').textContent = msgText('cable.apply')
  $('#help h2').textContent = msgText('cable.guide')
  $('#cases').setAttribute('aria-label', msgText('cable.chooseBuild'))
  $('#viewer').setAttribute('aria-label', msgText('cable.viewLabel'))
  $('#sides').setAttribute('aria-label', msgText('cable.view'))
  $('#modes').setAttribute('aria-label', msgText('cable.display'))
  $('#compare').setAttribute('title', msgText('cable.compareHint'))
  $('#plate').setAttribute('alt', msgText('cable.caseInterior'))
  $('#cables').setAttribute('aria-label', msgText('cable.canvasLabel'))
  $('#before').setAttribute('alt', msgText('cable.beforeAlt'))
  $('#minus').setAttribute('aria-label', msgText('cable.zoomOut'))
  $('#pct').setAttribute('title', msgText('cable.fitToView'))
  $('#plus').setAttribute('aria-label', msgText('cable.zoomIn'))
  $('#legend').setAttribute('aria-label', msgText('cable.highlightType'))
  $('[data-ico="close"]').setAttribute('aria-label', msgText('cable.closeGuide'))

  $('#guide-preview-checks').textContent = msgText('cable.previewChecks')
  $('#guide-inspect-help').textContent = msgText('cable.inspectHelp')
  $('#guide-apply-help').textContent = msgText('cable.applyHelp')
  $('#guide-scope').textContent = msgText('cable.scope')
  $('#guide-scope-help').textContent = msgText('cable.scopeHelp')
  $('#guide-limits-help').textContent = msgText('cable.limitsHelp')
  $('#guide-flux-help').textContent = msgText('cable.fluxHelp')
  $('#guide-case-manual').textContent = msgText('cable.caseManual')
  $('#guide-real-rear').textContent = msgText('cable.realRear')
  $('#guide-hub-guide').textContent = msgText('cable.hubGuide')
  $('#guide-splitter-guide').textContent = msgText('cable.splitterGuide')
  $('#guide-gene-headers').textContent = msgText('cable.geneHeaders')
  $('#guide-seasonic-length').textContent = msgText('cable.seasonicLength')
  $('#guide-mf-help').textContent = msgText('cable.mfHelp')
  $('#guide-mf-specs').textContent = msgText('cable.mfSpecs')
  $('#guide-layout').textContent = msgText('cable.layout')
  $('#guide-real-build').textContent = msgText('cable.realBuild')
  $('#guide-g360-specs').textContent = msgText('cable.g360Specs')
  $('#guide-z890-headers').textContent = msgText('cable.z890Headers')
  $('#guide-sources-help').textContent = msgText('cable.sourcesHelp')
}
