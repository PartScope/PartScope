import type { Stream } from './types.ts'
import type { IndexedProduct } from '../../platform/products.ts'
import type { ProfilePart } from '@partscope/fit/types'
import { $t, msgText } from '@partscope/i18n'
import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  Search,
  MessageSquareText,
  Boxes,
  PanelRight,
  Check,
  X,
  RefreshCw,
  AlertCircle,
} from 'lucide-react'
import products from '../../platform/data.ts'
import { registeredCase } from '@partscope/fit/riser'
const TrialBuild = React.lazy(() => import('../builder/Builder.tsx'))
import { atlasProfile } from '../atlas/case-profile.ts'
import { CaseProfileNote } from '../atlas/CaseProfile.tsx'
import { Stage } from '../atlas/Stage.tsx'
import './trial.css'
const DieLens = React.lazy(() => import('../atlas/DieLens.tsx'))
const names: Record<string, string> = {
  verified: '规格核实',
  observed: '实物可见',
  corroborated: '多源核实',
  inferred: '结构推定',
  unknown: '待核实',
}
const normal = (v: string) =>
  String(v || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[_.\s·-]/g, '')
function Tray({
  mobile,
  close,
  children,
}: {
  mobile: boolean
  close: () => void
  children: React.ReactNode
}) {
  const modal = React.useRef<HTMLDialogElement>(null)
  React.useLayoutEffect(() => {
    if (!mobile) return
    const dialog = modal.current,
      button = document.activeElement
    if (!dialog) return
    dialog.showModal()
    return () => {
      dialog.close()
      if (button instanceof HTMLElement && button.isConnected) button.focus({ preventScroll: true })
    }
  }, [mobile])
  const body = (
    <aside className="trial-parts" aria-label={msgText('workshop.componentDirectory')}>
      {children}
    </aside>
  )
  return mobile ? (
    <dialog
      ref={modal}
      className="trial-panel"
      aria-label={msgText('workshop.componentDirectory')}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      {$t(body)}
    </dialog>
  ) : (
    body
  )
}
export default function Trial({
  stream,
  seq,
  published,
}: {
  stream: Stream
  seq: number
  published: boolean
}) {
  const [build, simulate] = useState(false)
  const [p, load] = useState<IndexedProduct | null>(null),
    [error, warn] = useState('')
  const [selected, select] = useState(-1),
    [full, setFull] = useState(false),
    [panel, expand] = useState(() => window.innerWidth > 990)
  const [search, type] = useState(''),
    [lens, open] = useState<string | null>(null)
  const { id, name } = stream
  const list = React.useRef<HTMLDivElement>(null),
    find = React.useRef<HTMLInputElement>(null)
  const [count, more] = useState(48),
    [reload, refresh] = useState(0)
  const [mobile, setMobile] = useState(() => matchMedia('(max-width:990px)').matches)
  useEffect(() => {
    const screen = matchMedia('(max-width:990px)')
    function adjust() {
      setMobile(screen.matches)
      expand(!screen.matches)
    }
    screen.addEventListener('change', adjust)
    return () => screen.removeEventListener('change', adjust)
  }, [])
  useEffect(() => {
    warn('')
    load(null)
    const ctl = new AbortController()
    let wait: ReturnType<typeof setTimeout> | undefined
    // A new live mesh may arrive a few seconds before its interaction data.
    // Retry only this same sequence. Never mix a newer product with this frame.
    const request = (attempt: number) =>
      fetch('/api/crew/' + id + '/trial?seq=' + seq, { signal: ctl.signal, cache: 'no-store' })
        .then(async (r) => {
          if (r.status === 404 && attempt < 3 && !ctl.signal.aborted) {
            wait = setTimeout(() => request(attempt + 1), 800 * 2 ** attempt)
            return
          }
          if (!r.ok) throw Error('这帧还没有配套交互资料。可回到实时预览继续检查实体。')
          const d: IndexedProduct = await r.json()
          if (d.id !== id || d.data?.hash !== stream.model?.hash)
            throw Error('工位已切换版本，请返回实时预览查看新帧。')
          if (!ctl.signal.aborted) load(d)
        })
        .catch((e: unknown) => {
          if (!ctl.signal.aborted)
            warn(
              e instanceof TypeError || e instanceof SyntaxError
                ? '无法读取本帧的交互资料，请检查连接后重试。'
                : e instanceof Error
                  ? e.message
                  : String(e),
            )
        })
    request(0)
    return () => {
      clearTimeout(wait)
      ctl.abort()
    }
  }, [id, seq, stream.model?.hash, reload])
  const [choice, setChoice] = useState<{
    product: IndexedProduct
    id?: string
    edition?: string
    insert?: string
    finish?: string
  } | null>(null)
  const sample = choice?.product === p ? choice : undefined
  const caseLayout = React.useMemo(
    () => (p ? atlasProfile(p, sample?.id, sample?.edition) : null),
    [p, sample?.id, sample?.edition],
  )
  // Keep cosmetic choices while the single-product stage is unmounted.
  // The mechanical build always uses its original insert.
  const pickedInsert = sample?.insert
  const changeInsert =
    p && caseLayout?.inserts ? (insert: string) => setChoice({ ...sample, product: p, insert }) : undefined
  const pickedFinish = caseLayout?.edition?.finish ?? sample?.finish
  const changeFinish =
    p && caseLayout ? (finish: string) => setChoice({ ...sample, product: p, finish }) : undefined
  const finishSuffix =
    pickedFinish && pickedFinish !== p?.rig?.finishes?.default ? '/finish/' + pickedFinish : ''
  const chooseEdition = (edition: string) => {
    if (!p) return
    const next = atlasProfile(p, sample?.id, edition)
    if (!next?.edition || next.edition.id !== edition) return
    if (next.blocked(selected)) select(-1)
    setChoice({ ...sample, product: p, edition })
  }
  const chooseProfile = (id: string) => {
    if (!p) return
    const next = atlasProfile(p, id, sample?.edition)
    if (!next || next.active.id === caseLayout?.active.id) return
    if (next.blocked(selected)) select(-1)
    setChoice({ ...sample, product: p, id: next.active.id })
  }
  const sandbox = React.useMemo(
    () =>
      p && registeredCase(p.chassis)
        ? {
            products: [
              ...products.filter((x) => x.id !== p.id),
              { ...p, rig: p.rig || products.find((x) => x.id === p.id)?.rig },
            ],
            route: {
              area: 'build' as const,
              id: 'case',
              tab: p.id,
              caseProfile: caseLayout?.active.id,
              caseEdition: caseLayout?.edition?.id,
              finish: pickedFinish,
            },
          }
        : null,
    [p, caseLayout, pickedFinish],
  )
  const parts: (ProfilePart & { level?: string })[] = p?.profile?.parts || p?.detail || [],
    query = normal(search)
  const inferred = parts.filter(
    (c, i) => !caseLayout?.blocked(i) && (c.grade === 'inferred' || c.level === 'inferred'),
  ).length
  const matches = parts
    .map((item, i) => ({ item, i }))
    .filter(
      ({ item, i }) =>
        !caseLayout?.blocked(i) &&
        (!query || normal([item.label, item.id, item.description, item.title].join(' ')).includes(query)),
    )
  const choose = (index: number) => {
    if (caseLayout?.blocked(index)) return
    select(index)
    if (mobile) expand(false)
  }
  const active = parts[selected]
  const focus = p?.profile?.targets || {}
  const anchors = p?.profile
    ? [
        ['CPU', focus.cpu],
        ['芯片组', focus.pch],
        ['M.2', focus.m2all],
        ['内存', focus.ram],
        ['后置 I/O', focus.io],
      ]
    : [
        ...new Set([
          ...(p?.data?.skill?.focus || []),
          ...(p?.data?.skill?.packages?.map((q) => q.parts[0]) || []),
        ]),
      ]
        .slice(0, 5)
        .map((k) => [parts.find((q) => q.id === k)?.label, k])
  return (
    <section
      className={'ps-trial' + (panel && !build ? ' tray-open' : '')}
      aria-label={msgText('workshop.interactiveTrialAssembly')}
      data-frame={seq}
    >
      <header>
        <a
          href={'#live/' + id}
          aria-label={msgText('shell.backToLivePreview')}
          title={msgText('shell.backToLivePreview')}
        >
          <ArrowLeft />
          {msgText('shell.livePreview')}
        </a>
        <b title={$t(p?.name || name)}>{$t(p?.name || name)}</b>
        <span>
          {msgText('workshop.trialAssemblyNo')} {$t(seq)} {msgText('workshop.frame')}
        </span>
        {published && (
          <a
            href={'#' + id + (caseLayout?.suffix || '') + finishSuffix}
            aria-label={msgText('workshop.officialAtlas')}
            title={msgText('workshop.openThisProductInTheOfficialAtlas')}
          >
            <Boxes />
            {msgText('workshop.officialAtlas')}
          </a>
        )}
        <a
          href={'#workshop/crew/' + id}
          aria-label={msgText('workshop.workspaceChat')}
          title={msgText('workshop.communicateWithThisWorkspace')}
        >
          <MessageSquareText />
          {msgText('workshop.workspaceChat')}
        </a>
        {sandbox && (
          <button
            aria-label={build ? msgText('workshop.viewCase') : msgText('workshop.fullSystemAssemblyTest')}
            aria-pressed={build}
            onClick={() => simulate(!build)}
          >
            <Boxes />
            {build ? msgText('workshop.viewCase') : msgText('workshop.fullSystemAssemblyTest')}
          </button>
        )}
        {!build && (
          <button
            disabled={!p}
            aria-pressed={panel}
            aria-expanded={!!p && panel}
            aria-label={msgText('workshop.switchPartDirectory')}
            onClick={() => expand(!panel)}
          >
            <PanelRight />
            {msgText('workshop.componentDirectory')}
          </button>
        )}
      </header>
      {error ? (
        <div role="alert" className="trial-load">
          <AlertCircle />
          <strong>{msgText('workshop.interactiveFittingIsTemporarilyUnavailable')}</strong>
          <p>{$t(error)}</p>
          <button onClick={() => refresh((v) => v + 1)}>
            <RefreshCw size={16} />
            {msgText('atlas.reload')}
          </button>
        </div>
      ) : !p ? (
        <p className="trial-load" role="status">
          {msgText('workshop.loadingThisFrameSComponentAndInteraction')}
        </p>
      ) : build && sandbox ? (
        <React.Suspense fallback={<p>{msgText('workshop.loadingCurrentFrame')}</p>}>
          <TrialBuild key={seq} {...sandbox} revision={seq} trial />
        </React.Suspense>
      ) : (
        <>
          <Stage
            key={p.id}
            {...{
              p,
              selected,
              full,
              setFull,
              caseLayout,
              chooseProfile,
              chooseEdition,
              pickedInsert,
              changeInsert,
              pickedFinish,
              changeFinish,
            }}
            setSelected={choose}
            onLens={open}
          />
          {panel && (
            <Tray mobile={mobile} close={() => expand(false)}>
              <h2>
                <Boxes />
                {msgText('workshop.componentDirectory')}
                <small role="status">
                  {search ? matches.length + ' / ' : ''}
                  {caseLayout?.count ?? parts.length}
                </small>
                {mobile && (
                  <button
                    aria-label={msgText('workshop.closeComponentDirectory')}
                    className="trial-dismiss"
                    onClick={() => expand(false)}
                  >
                    <X />
                  </button>
                )}
              </h2>
              <label>
                <Search />
                <input
                  ref={find}
                  type="search"
                  placeholder={msgText('workshop.searchComponentModelOrPositionNumber')}
                  aria-label={msgText('workshop.searchTrialAssemblyComponents')}
                  value={search}
                  onChange={(e) => {
                    type(e.target.value)
                    more(48)
                    if (list.current) list.current.scrollTop = 0
                  }}
                />
              </label>
              <CaseProfileNote profile={caseLayout} />
              <div className="trial-shortcuts">
                {anchors.map(([label, k]) => {
                  const i = parts.findIndex((q) => q.id === k)
                  return i >= 0 && !caseLayout?.blocked(i) ? (
                    <button key={k} aria-pressed={i === selected} title={$t(label)} onClick={() => choose(i)}>
                      {$t(label)}
                    </button>
                  ) : null
                })}
              </div>
              {active && (
                <button className="trial-on" onClick={() => choose(-1)} title={msgText('workshop.deselect')}>
                  <Check />
                  {$t(active.label)}
                  <span>{msgText('workshop.cancel')}</span>
                </button>
              )}
              <div className="trial-list" ref={list}>
                {matches.slice(0, count).map(({ i, item }) => (
                  <button
                    key={item.id}
                    data-trial={item.id}
                    aria-pressed={selected === i}
                    onClick={() => choose(i)}
                  >
                    <span>
                      {$t(item.label)}
                      <small>
                        {item.id}
                        {$t(item.grade && names[item.grade] ? ' · ' + names[item.grade] : '')}
                      </small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
                {!matches.length && (
                  <div className="trial-empty" role="status">
                    <p>
                      {query
                        ? msgText('workshop.noMatchingComponents')
                        : msgText('workshop.noComponentRecordsForThisFrame')}
                    </p>
                    {query && (
                      <button
                        onClick={() => {
                          type('')
                          more(48)
                          find.current?.focus()
                        }}
                      >
                        {msgText('shell.clearSearch')}
                      </button>
                    )}
                  </div>
                )}
                {matches.length > count && (
                  <button onClick={() => more((n) => n + 48)}>
                    {msgText('workshop.viewMoreComponents')}
                  </button>
                )}
              </div>
              <details>
                <summary>
                  {msgText('workshop.physicalEvidenceAndPresumedScope')}
                  {inferred > 0 && (
                    <strong>
                      {' '}
                      · {$t(inferred)} {msgText('workshop.itemPresumed')}
                    </strong>
                  )}
                </summary>
                <p>{$t(p.note)}</p>
                {!!p.url && (
                  <a href={p.url} target="_blank" rel="noreferrer">
                    {msgText('workshop.productDocumentation')}
                  </a>
                )}
                {p.evidence?.slice(0, 8).map(([label, url]) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer">
                    {$t(label)} ↗
                  </a>
                ))}
              </details>
            </Tray>
          )}
          {lens && (
            <React.Suspense fallback={null}>
              <DieLens p={p} dieId={lens} onDie={open} close={() => open(null)} />
            </React.Suspense>
          )}
        </>
      )}
    </section>
  )
}
