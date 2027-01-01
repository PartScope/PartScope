import type { WorkshopBase } from './desk.ts'
import type { StageCommand } from '@partscope/renderer/studio/types'
type SampleRow = NonNullable<WorkshopBase['samples']>[number]
type SampleInfo = ReturnType<typeof import('../engine/samples/api.ts').sampleRecipe> & {
  state: ReturnType<typeof import('../engine/samples/api.ts').installed>
}
type StageAction = (...args: StageCommand) => void
import type { Project, BomPart } from '../engine/project-types.ts'
import { $t, msgText } from '@partscope/i18n'
import { WorkPhoto } from './covers'
import { useEffect, useState } from 'react'
import { Boxes, Focus, Radio, FileCheck2, ArrowUpRight, ChevronRight, Box } from 'lucide-react'
import { useDesk, Button, Section, Modal, KeyVal, Note, Pill, Spinner } from './common'
import { errorMessage, get, nfmt } from './api'
const local = import.meta.env.MODE === 'studio'
const chips = (p: BomPart) =>
  p.physical &&
  ['ic', 'power'].includes(p.kind) &&
  (p.marking ||
    /^(?:controller|optane|nand|dram|rear-|gddr|processor|power|pmic|spd|dies|cache|led|rgb-control|it8915)/.test(
      p.role || '',
    ))
function partRows(doc: Project) {
  const rows = new Map<string, [BomPart, ...BomPart[]]>()
  for (const p of doc.bom.parts.filter(chips)) {
    const key = [p.role, p.marking, p.side].join(':')
    const group = rows.get(key)
    if (group) group.push(p)
    else rows.set(key, [p])
  }
  return [...rows.values()]
}
function Sheet({ row, act, close }: { row: SampleRow; act?: StageAction; close: () => void }) {
  const { doc, snap, run, busy } = useDesk()
  const [info, set] = useState<SampleInfo>(),
    [err, error] = useState('')
  useEffect(() => {
    const ctl = new AbortController()
    get<SampleInfo>('samples/' + row.id, ctl.signal)
      .then(set)
      .catch((e: unknown) => {
        if (!ctl.signal.aborted) error(errorMessage(e))
      })
    return () => ctl.abort()
  }, [row.id])
  const state = info?.state,
    fit = state && 'fit' in state ? state.fit : undefined,
    packs = partRows(doc)
  async function generate(commit: boolean) {
    if (busy || !info) return
    error('')
    if (!commit && local) {
      close()
      location.hash = '#live/' + doc.id
    }
    try {
      const ok = await run(commit ? 'checkin' : 'preview', {}, null, {
        sample: true,
        propagate: true,
        label: commit ? '校验装配' : '生成草稿',
      })
      if (ok) close()
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      error(e.message)
    }
  }
  const disabled = !!busy || !info || !state || state.rev !== snap.rev
  return (
    <Modal
      title={msgText('workshop.assemblyRecipe')}
      className="psRecipe"
      onClose={close}
      footer={
        <>
          <Button icon={local ? Radio : Box} disabled={disabled} onClick={() => generate(false)}>
            {local ? msgText('workshop.generateRealTimePreview') : msgText('workshop.buildDraft')}
          </Button>
          {state?.writable && (
            <Button
              kind="primary"
              disabled={disabled || state.current}
              icon={FileCheck2}
              onClick={() => generate(true)}
            >
              {msgText('workshop.checkInStudio')}
            </Button>
          )}
        </>
      }
    >
      <div className="recipeName">
        <div>
          <span>
            {$t(row.manufacturer)}　/　{$t(row.form || row.category.toUpperCase())}
          </span>
          <h2>{$t(row.name)}</h2>
          <small>{$t([row.sku, row.batch].filter(Boolean).join('　·　'))}</small>
        </div>
        <WorkPhoto project={doc} />
      </div>
      {err && <Note type="warn">{$t(err)}</Note>}
      {!info && !err && <Spinner>{msgText('workshop.verifyRevisionsAndAssemblyRecords')}</Spinner>}
      {info && state && (
        <>
          <div className="recipeStates">
            <Pill>{$t(info.grade)}</Pill>
            <span>r{$t(state.rev)}</span>
            <code title={$t(info.revision)}>{$t(info.revision.slice(0, 10))}</code>
            {state.current && <Pill type="ok">{msgText('workshop.consistentWithRecipe')}</Pill>}
          </div>
          <div className="recipeColumns">
            {(
              [
                [
                  row.category === 'gpu' ? msgText('workshop.core') : msgText('atlas.controller2'),
                  [row.controller, row.controllerMark].filter(Boolean).join(' · '),
                ],
                [
                  row.category === 'ssd'
                    ? msgText('atlas.storageMedia')
                    : row.category === 'gpu'
                      ? msgText('atlas.vram')
                      : msgText('atlas.ics2'),
                  row.memory,
                ],
                [msgText('atlas.icMarking'), row.mediumMark],
                [msgText('atlas.cache'), [row.cache, row.cacheMark].filter(Boolean).join(' · ')],
                [msgText('atlas.powerManagement'), [row.power, row.powerMark].filter(Boolean).join(' · ')],
                [
                  msgText('atlas.packageCount'),
                  row.packages && msgText('workshop.packageCountValue', row.packages),
                ],
                ['Rank', row.rank],
                [msgText('workshop.secondMainController'), row.extra?.controller],
                [
                  msgText('workshop.secondMedium'),
                  row.extra && row.extra.medium + ' · ' + row.extra.capacity,
                ],
                [msgText('shell.bearing'), row.bearing],
                [msgText('workshop.blade'), row.blades],
                [
                  msgText('workshop.externalDimensions'),
                  row.dimensions?.length && row.dimensions.join(' × ') + ' mm',
                ],
                [msgText('workshop.checkInEntity'), state.parts && nfmt(state.parts)],
                [msgText('workshop.geometricInstance'), fit?.instances != null && nfmt(fit.instances)],
                [
                  msgText('workshop.holePositionGauge'),
                  fit?.holes &&
                    msgText(
                      'workshop.boreCountStatus',
                      fit.holes,
                      fit.inserts
                        ? msgText('workshop.coaxialCount', fit.inserts)
                        : msgText('workshop.laneClear'),
                    ),
                ],
                [
                  msgText('workshop.staticIntersectionReview'),
                  fit && msgText('workshop.unresolvedPairCount', nfmt(fit.candidates), fit.unresolved),
                ],
              ] as const
            ).map(([k, v]) =>
              v ? (
                <KeyVal k={k} key={k}>
                  {$t(String(v))}
                </KeyVal>
              ) : null,
            )}
          </div>
          {packs.length > 0 && act && (
            <div className="chipLists">
              <h3>{msgText('workshop.byPackagePlacement')}</h3>
              {packs.map((parts) => {
                const p = parts[0]
                return (
                  <div key={p.id}>
                    <div>
                      <strong>{$t(p.name.replace(/( · | )\d+$/, ''))}</strong>
                      <small>
                        {$t(p.marking || msgText('workshop.smdNotConfirmed'))} ·{' '}
                        {p.side === 'back'
                          ? msgText('builder.back')
                          : p.side === 'front'
                            ? msgText('atlas.front')
                            : msgText('fit.doubleSided')}
                      </small>
                    </div>
                    <div>
                      {parts.map((item, i) => (
                        <button
                          type="button"
                          key={item.id}
                          title={$t(item.name + ' · ' + item.id)}
                          aria-label={msgText('phrases.locate', item.id)}
                          onClick={() => {
                            close()
                            act('focus', item.id)
                          }}
                        >
                          {parts.length === 1 ? <Focus size={15} /> : i + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
          {local && info.related?.length > 0 && (
            <details className="recipeRefs">
              <summary>
                {msgText('shell.compareComponents')}　{info.related.length} {msgText('builder.groups')}
              </summary>
              {info.related.map((q) => (
                <a key={q.link} href={q.link} onClick={close}>
                  {$t(q.matches.map((m) => m.label).join(' · '))}　{$t(q.matches[0]?.value)}
                  <ArrowUpRight size={13} />
                  <small>{$t(q.summary)}</small>
                </a>
              ))}
            </details>
          )}
          <p>{$t(info.note || info.basis)}</p>
          <details className="recipeRefs">
            <summary>
              {msgText('workshop.evidenceBasis')}　{info.sources.length}
            </summary>
            {info.sources.map((s) => (
              <a href={s.url} target="_blank" rel="noreferrer" key={s.url}>
                {$t(s.title)}
                <ArrowUpRight size={13} />
                {s.note && <small>{$t(s.note)}</small>}
              </a>
            ))}
          </details>
          {state.reason && <Note type="warn">{$t(state.reason)}</Note>}
          {snap.rev !== state.rev && (
            <Note type="warn">{msgText('workshop.theProjectHasBeenUpdatedInAnother')}</Note>
          )}
          <p className="dim">{msgText('workshop.historicalRecipesAreForReferenceOnlyAnd')}</p>
        </>
      )}
    </Modal>
  )
}
export function SampleBuild({ act, empty = false }: { act?: StageAction; empty?: boolean }) {
  const { doc, base } = useDesk()
  const [show, toggle] = useState(false)
  const row = base.samples?.find((p) => p.id === doc.id && p.category === doc.category)
  if (!row) return null
  const modal = show && <Sheet row={row} act={act} close={() => toggle(false)} />
  if (empty)
    return (
      <>
        <Button kind="primary" icon={Boxes} onClick={() => toggle(true)}>
          {msgText('workshop.viewHistoricalRecipes')}
        </Button>
        {$t(modal)}
      </>
    )
  return (
    <Section
      title={msgText('workshop.historicalRecipes')}
      action={
        <button className="link" type="button" onClick={() => toggle(true)}>
          {msgText('workshop.compareDraft')} <ChevronRight size={14} />
        </button>
      }
    >
      <button className="recipeLine" type="button" onClick={() => toggle(true)}>
        <span>{$t([row.controller, row.memory].filter(Boolean).join('　/　') || row.name)}</span>
        <small>
          {$t(
            [row.mediumMark || row.powerMark, row.grade || row.batch || row.sku]
              .filter(Boolean)
              .join('　·　'),
          )}
        </small>
      </button>
      {$t(modal)}
    </Section>
  )
}
