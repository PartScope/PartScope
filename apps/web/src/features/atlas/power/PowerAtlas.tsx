import type { Diagram } from './routes.ts'
import type { IndexedProduct } from '../../../platform/products.ts'
import { $t, msgText } from '@partscope/i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Box, ChevronLeft, ChevronRight, ExternalLink, Network, Route, X } from 'lucide-react'
import { diagrams, families, reading } from './library.ts'
import { PowerModels, usePowerModels } from './PowerModels.tsx'
import { unitDiagram, examplesFor, phoneLayout } from './routes.ts'
import { PowerCircuit } from './PowerCircuit.tsx'
import './power-atlas.css'

const evidence: Record<string, string> = { verified: '规格核实', observed: '拆解可见', inferred: '结构推定' }
const linksFor = (g: Diagram, key: string) => g.links.filter((l) => l.from === key || l.to === key)
function sourceLinks(p: IndexedProduct) {
  const links = p.evidence?.map(([label, url]): [string, string] => [label, url]) || []
  const ranked = [...links].sort(
    ([a], [b]) =>
      Number(/拆解|规格|BOM|评测|数据表|Cybenetics/i.test(b)) -
      Number(/拆解|规格|BOM|评测|数据表|Cybenetics/i.test(a)),
  )
  const result: [string, string][] = p.url ? [[p.brand + ' · 产品资料', p.url], ...ranked] : ranked
  return result.filter(([, url], i) => url && result.findIndex((v) => v[1] === url) === i).slice(0, 5)
}
function References({ sources }: { sources: [string, string][] }) {
  return (
    <div className="powerReading">
      {sources.map(([name, url]) => (
        <a key={url} href={url} target="_blank" rel="noreferrer">
          {$t(name)}
          <ExternalLink />
        </a>
      ))}
    </div>
  )
}
function useNarrow() {
  const [narrow, set] = useState(() => matchMedia('(max-width: 760px)').matches)
  useEffect(() => {
    const query = matchMedia('(max-width: 760px)')
    const notify = () => set(query.matches)
    query.addEventListener('change', notify)
    return () => query.removeEventListener('change', notify)
  }, [])
  return narrow
}
export default function PowerAtlas({
  p,
  initial,
  close,
  locate,
  pick,
}: {
  p: IndexedProduct
  initial?: string
  close: () => void
  locate?: (id: string, whole: boolean) => void
  pick: (i: number) => void
}) {
  const ref = useRef<HTMLDialogElement>(null),
    pane = useRef<HTMLElement>(null)
  const [peer, setPeer] = useState('')
  const models = usePowerModels(p, !!peer)
  const active = models.options.find((row) => row.id === peer && row.power) || p
  const local = active.id === p.id
  const unit = useMemo(() => unitDiagram(active.power), [active.power])
  const [reference, show] = useState(unit ? null : diagrams[0])
  const [part, select] = useState(initial || '')
  const [demo, focus] = useState('')
  const graph: Diagram = reference || unit || { id: 'unit', name: '', nodes: [], links: [] }
  const key = reference ? demo : part
  const chosen = graph.nodes.find((n) => n.id === key)
  const compact = useNarrow()
  const compare = (entry: (typeof diagrams)[number] | undefined) => {
    if (!entry) return
    show(entry)
    focus('')
  }
  const changeModel = (id: string, node: string, compareUnits = true) => {
    const target = models.options.find((row) => row.id === id)
    if (!target?.power) return
    show(null)
    setPeer(compareUnits ? id : '')
    select(target.power.nodes.some((n) => n.id === node) ? node : '')
  }
  const see = (id: string) => (reference ? focus(id === key ? '' : id) : select(id))
  const index = chosen ? graph.nodes.indexOf(chosen) : -1
  const step = (offset: number) =>
    see(graph.nodes[(Math.max(index, 0) + offset + graph.nodes.length) % graph.nodes.length]?.id ?? '')
  const direct = chosen ? linksFor(graph, key) : []
  const related = examplesFor(unit?.nodes || [], part)
  const example =
    diagrams.find((d) => d.id === (related[0] || examplesFor(unit?.nodes || [], 'llc')[0])) || diagrams[0]
  const series = graph.nodes.filter((n) => ['pfc', 'llc', 'sync', 'low'].includes(n.id))
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    if (pane.current) pane.current.scrollTop = 0
  }, [key, graph])
  useEffect(() => {
    const body = ref.current?.querySelector('.powerBody')
    if (!body) return
    body.scrollTop = 0
    const canvas = body.querySelector('.powerCanvas')
    if (canvas) canvas.scrollTop = 0
  }, [!!reference, !!peer])
  const parts = local
    ? chosen?.parts?.map((id) => p.detail?.findIndex((c) => c.id === id) ?? -1).filter((i) => i >= 0) || []
    : []
  return (
    <dialog
      ref={ref}
      className="powerAtlas"
      aria-label={msgText('atlas.powerArchitecture')}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="powerSheet">
        <header>
          <div className="powerBrand">
            <Network />
            <div>
              <h2>{msgText('atlas.powerArchitecture')}</h2>
              <p>{$t(p.name)}</p>
            </div>
          </div>
          <div className="powerToggle">
            {unit && (
              <button aria-pressed={!reference && !peer} onClick={() => changeModel(p.id, part, false)}>
                {msgText('atlas.thisDesign')}
              </button>
            )}
            {unit && models.options.length > 1 && (
              <button aria-pressed={!!peer && !reference} onClick={() => changeModel(active.id, part)}>
                {msgText('atlas.compareModels')}
              </button>
            )}
            <button aria-pressed={!!reference} onClick={() => compare(example)}>
              {msgText('atlas.compareArchitectures')} <b>{diagrams.length}</b>
            </button>
          </div>
          <button
            className="powerDismiss"
            aria-label={msgText('atlas.closeDiagram')}
            title={msgText('atlas.closeEsc')}
            onClick={close}
          >
            <X />
          </button>
        </header>
        <div className="powerBody">
          <section className="powerCanvas">
            {!reference && peer && (
              <PowerModels
                models={models}
                active={active.id}
                current={p}
                part={part}
                onChange={changeModel}
              />
            )}
            {reference ? (
              <div className="architectureSelect">
                <nav aria-label={msgText('atlas.browseByCircuitFunction')}>
                  {families.map((name, i) => (
                    <button
                      aria-pressed={reference.section === i}
                      key={name}
                      onClick={() => compare(diagrams.find((d) => d.section === i))}
                    >
                      {$t(name)}
                    </button>
                  ))}
                </nav>
                <div>
                  {diagrams
                    .filter((d) => d.section === reference.section)
                    .map((d) => (
                      <button
                        key={d.id}
                        data-design={d.id}
                        aria-pressed={d.id === reference.id}
                        onClick={() => compare(d)}
                      >
                        {$t(d.name)}
                      </button>
                    ))}
                </div>
              </div>
            ) : (
              <div className="unitIntro">
                {!peer && (
                  <strong>
                    {series.length ? series.map((n) => $t(n.label)).join('  /  ') : $t(active.name)}
                  </strong>
                )}
                <nav>
                  {[
                    ['', msgText('atlas.overview')],
                    ['bus', '+12 V'],
                    ['low', '+5 V / +3.3 V'],
                    ['sb', msgText('atlas.standby')],
                    ['control', msgText('atlas.control')],
                  ]
                    .filter(([k]) => !k || graph.nodes.some((n) => n.id === k))
                    .map(([k, t]) => (
                      <button key={k} aria-pressed={key === k} onClick={() => select(k ?? '')}>
                        {$t(t)}
                      </button>
                    ))}
                </nav>
              </div>
            )}
            <div className="powerGrid">
              <PowerCircuit
                graph={compact ? phoneLayout(graph) : graph}
                focus={see}
                selected={key}
                compact={compact}
              />
            </div>
            {compact && (
              <label className="powerMobile">
                {msgText('atlas.selectNode')}
                <select
                  aria-label={msgText('atlas.diagramNodes')}
                  value={key}
                  onChange={(e) => see(e.target.value)}
                >
                  <option value="">{msgText('atlas.overview2')}</option>
                  {graph.nodes.map((n, i) => (
                    <option key={n.id} value={n.id}>
                      {i + 1} · {$t(n.label)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <footer>
              <div className="powerKey">
                {[
                  [0, msgText('atlas.inputAndConversion')],
                  [1, msgText('atlas.secondaryOutputs')],
                  [2, msgText('atlas.standby')],
                  [3, msgText('atlas.controlSignals')],
                ].map(([k, name]) => (
                  <span key={name}>
                    <i data-legend={k} />
                    {$t(name)}
                  </span>
                ))}
              </div>
              <p>
                {reference
                  ? msgText('atlas.functionalOverviewActualWiringVaries')
                  : msgText('atlas.selectANodeToInspectItsSources')}
              </p>
            </footer>
          </section>
          <aside ref={pane} aria-label={msgText('atlas.conversionStage')}>
            {!reference && peer && (
              <div className="powerModelTitle">
                <small>{$t(active.brand)}</small>
                <h3>{$t(active.name)}</h3>
                {!local && (
                  <a href={'#' + active.id} onClick={close}>
                    {msgText('atlas.openThisModelIn3d')} <ArrowRight />
                  </a>
                )}
              </div>
            )}
            {reference ? (
              <div className="powerArticle">
                <span className="powerGrade reference">
                  {msgText('atlas.architectureComparison')} {$t(families[reference.section])}
                </span>
                <h3>{$t(reference.name)}</h3>
                <p>{$t(reference.summary)}</p>
                {!chosen && <p className="powerNote">{msgText('atlas.selectAComponentToSeeItsRole')}</p>}
                {reference.notes && <p>{$t(reference.notes)}</p>}
              </div>
            ) : !chosen ? (
              <div className="powerArticle">
                <span className="powerGrade">
                  {local ? msgText('atlas.thisModel') : msgText('atlas.referenceModel')} ·{' '}
                  {graph.nodes.length} {msgText('atlas.functionalRegions2')}
                </span>
                <h3>{msgText('atlas.fromInputToOutput')}</h3>
                <p>
                  {peer
                    ? msgText('atlas.selectTheSameColumnInDifferentModels')
                    : msgText('atlas.followTheArrowsToTracePowerThrough')}
                </p>
                {series.map((n) => (
                  <button className="powerMilestone" key={n.id} onClick={() => select(n.id)}>
                    {$t(n.label)}
                    <ArrowRight />
                  </button>
                ))}
                <p className="powerNote">{$t(active.power?.note)}</p>
              </div>
            ) : null}
            {chosen && (
              <div className="powerArticle" aria-live="polite">
                <div className="powerPager">
                  <button aria-label={msgText('atlas.previousNode')} onClick={() => step(-1)}>
                    <ChevronLeft />
                  </button>
                  <small>
                    {$t(String(index + 1).padStart(2, '0'))} / {graph.nodes.length}
                  </small>
                  <button aria-label={msgText('atlas.nextNode')} onClick={() => step(1)}>
                    <ChevronRight />
                  </button>
                </div>
                <h3>{$t(chosen.label)}</h3>
                {!reference && (
                  <span className={'powerGrade ' + chosen.grade}>
                    {$t(evidence[chosen.grade ?? ''] || msgText('builder.toVerify'))} ·{' '}
                    {local ? parts.length : chosen.parts?.length || 0} {msgText('atlas.parts')}
                  </span>
                )}
                <p>{$t(chosen.description)}</p>
                {!reference && locate && !!parts.length && (
                  <>
                    <button className="powerLocate" onClick={() => locate(key, false)}>
                      <Box />
                      {msgText('atlas.locateIn3d')}
                    </button>
                    <button className="powerLocate alt" onClick={() => locate(key, true)}>
                      <Route />
                      {msgText('atlas.traceUpstreamPath')}
                    </button>
                    <details>
                      <summary>
                        {msgText('atlas.partDetail')} {parts.length}
                      </summary>
                      {parts.map((i) => (
                        <button className="powerMilestone" key={i} onClick={() => pick(i)}>
                          {$t(p.detail?.[i]?.label)}
                          <ArrowRight />
                        </button>
                      ))}
                    </details>
                  </>
                )}
                {direct.length > 0 && <h4>{msgText('atlas.adjacentNodes')}</h4>}
                {direct.map((l, i) => {
                  const incoming = l.to === key
                  const node = graph.nodes.find((n) => n.id === (incoming ? l.from : l.to))
                  return (
                    node && (
                      <button className="powerEdge" key={i} onClick={() => see(node.id)}>
                        <span>
                          {l.kind === 'control'
                            ? msgText('atlas.signal2')
                            : incoming
                              ? msgText('atlas.from')
                              : msgText('atlas.to2')}
                        </span>
                        {$t(node.label)}
                        <ArrowRight />
                      </button>
                    )
                  )
                })}
                {!reference && related.length > 0 && (
                  <>
                    <h4>{msgText('atlas.compareThisStage')}</h4>
                    <div className="powerTags">
                      {related.map((id) => {
                        const d = diagrams.find((v) => v.id === id)
                        return (
                          d && (
                            <button key={id} onClick={() => compare(d)}>
                              {$t(d.name)}
                            </button>
                          )
                        )
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
            <h4>{msgText('atlas.references2')}</h4>
            <References
              sources={
                reference
                  ? reference.refs.map((k) => reading[k]).filter((v) => v !== undefined)
                  : sourceLinks(active)
              }
            />
            <p className="powerNote">{msgText('atlas.functionalOverviewOnlyDoNotUseAs')}</p>
          </aside>
        </div>
      </div>
    </dialog>
  )
}
