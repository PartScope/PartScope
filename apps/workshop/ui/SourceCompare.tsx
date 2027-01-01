import type { ComparePayload, EvidenceImage } from './SourceCompareData.ts'
type CompareState = ReturnType<typeof useCompareSources>
interface ComparePacket {
  id: string
  payload?: ComparePayload
  error?: string
}
import { $t, msgText } from '@partscope/i18n'
import { useEffect, useMemo, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileImage,
  Info,
  LockKeyhole,
  RefreshCw,
  ScanSearch,
  X,
} from 'lucide-react'
import {
  Button,
  IconBtn,
  Empty,
  Ext,
  Inspector,
  KeyVal,
  Note,
  Pill,
  Section,
  Spinner,
  useDesk,
} from './common'
import { docImage, get, when } from './api'
import { Plane, useBitmap } from './Canvas'
import { useVisible } from './visibility'
import { compareIndex, externalURL, isCompareTarget, resolveCompare } from './SourceCompareData'
import css from './SourceCompare.css?inline'

export function useCompareSources(id: string, rev: number, target: string) {
  const visible = useVisible(),
    [packet, set] = useState<ComparePacket | null>(null),
    [n, retry] = useState(0)
  useEffect(() => {
    if (!visible || !id) return
    let timer: ReturnType<typeof setTimeout> | undefined,
      loading = false
    const ctl = new AbortController()
    async function read() {
      if (loading || document.hidden || ctl.signal.aborted) return
      loading = true
      clearTimeout(timer)
      try {
        const payload = await get<ComparePayload>(
          'crew/compare?project=' + encodeURIComponent(id),
          ctl.signal,
        )
        if (payload?.id !== id || !Array.isArray(payload.items)) throw Error('补充参考不属于该项目')
        if (!ctl.signal.aborted) set({ id, payload })
      } catch (caughtReason) {
        const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

        if (!ctl.signal.aborted) set({ id, error: e.message })
      } finally {
        loading = false
        if (!ctl.signal.aborted) timer = setTimeout(read, 30000)
      }
    }
    read()
    document.addEventListener('visibilitychange', read)
    return () => {
      ctl.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', read)
    }
  }, [id, rev, n, visible])
  const payload = packet?.id === id ? packet : null
  const index = useMemo(() => compareIndex(id, payload?.payload), [id, payload])
  const current = resolveCompare(index, target),
    count = index.items.length
  const enabled = !!isCompareTarget(target) && (!!count || !payload || !!payload.error)
  return {
    current,
    items: index.items,
    count,
    enabled,
    error: payload?.error,
    pending: !payload,
    refresh: () => {
      set(null)
      retry((v) => v + 1)
    },
  }
}
export const CompareStyle = () => <style>{css}</style>

function Panel({
  url,
  name,
  side,
  reference,
  station,
}: {
  url: string
  name: string
  side: string
  reference?: boolean
  station?: boolean
}) {
  const { img, pending, error } = useBitmap(url)
  return (
    <section
      className="cmpPanel"
      data-side={side}
      data-reference={!!reference}
      aria-label={$t(side + ' ' + name)}
    >
      {img ? (
        <Plane
          label={msgText('workshop.panAndZoomTitle', name)}
          resetKey={url}
          rect={{ w: img.naturalWidth, h: img.naturalHeight }}
          pad={24}
          draw={(c) => {
            c.imageSmoothingQuality = 'high'
            c.drawImage(img, 0, 0)
          }}
        />
      ) : pending ? (
        <Spinner>{msgText('workshop.readingImage')}</Spinner>
      ) : (
        <Empty icon={FileImage} title={msgText('workshop.thisImageIsCurrentlyUnavailable')} desc={error} />
      )}
      <div className="cmpStamp">
        <b>{$t(side)}</b>
        {station
          ? msgText('workshop.workspaceOriginalFilm')
          : reference
            ? msgText('workshop.nonIdenticalVersionReference')
            : msgText('workshop.thisTicketHasBeenArchived')}
      </div>
    </section>
  )
}

function Evidence({ item, name }: { item: EvidenceImage; name: string }) {
  return (
    <>
      <Section title={$t(item.caption || name)}>
        <h3>{$t(item.title)}</h3>
        {(item.page || item.url) && (
          <p className="dim">
            {$t(new URL(item.page || item.url).hostname)}
            {item.at && Number.isFinite(Date.parse(item.at))
              ? msgText('workshop.recordedAt', when(item.at))
              : $t('')}
          </p>
        )}
        {(item.page || item.url) && (
          <Ext url={item.page || item.url}>
            {item.page ? msgText('workshop.readOriginalReview') : msgText('workshop.openOriginalSource')}
          </Ext>
        )}
        {!!item.page && !!item.url && item.url !== item.page && (
          <Ext url={item.url}>{msgText('workshop.originalImageLink')}</Ext>
        )}
      </Section>
      <Section title={msgText('workshop.applicableRange')}>
        <p>{$t(item.limit || msgText('workshop.forExternalReferenceOnlyCannotBeUsed'))}</p>
      </Section>
      <Section title={msgText('workshop.observationRecord')}>
        <p>{$t(item.finding || msgText('workshop.noObservationRecordsAvailable'))}</p>
      </Section>
      <Section>
        {item.size && (
          <KeyVal k={msgText('workshop.originalImageSize')} mono>
            {$t(item.size.join(' × '))} px
          </KeyVal>
        )}
        <details className="details">
          <summary>{msgText('workshop.imageFingerprint')}</summary>
          <code>{item.hash}</code>
        </details>
      </Section>
    </>
  )
}
export function CompareInspector({ compare }: { compare: CompareState }) {
  return (
    <Inspector
      className="cmpMeta"
      title={msgText('workshop.addReference')}
      tag={
        <Pill type="sand">
          <LockKeyhole size={12} />
          {msgText('workshop.readOnly')}
        </Pill>
      }
    >
      <Note type="warn">
        {compare.current?.station
          ? msgText('workshop.originalPhotosCapturedDuringReconstructionSampleModel')
          : msgText('workshop.theseMaterialsComeFromOtherVersionsFor')}
      </Note>
      {compare.current && (
        <Evidence item={compare.current} name={msgText('workshop.currentReferenceImage')} />
      )}
    </Inspector>
  )
}
export function CompareButtons() {
  const { setDrawer } = useDesk()
  return (
    <Button icon={Info} className="cmpDrawer" onClick={() => setDrawer('right')}>
      {msgText('workshop.viewApplicableScope')}
    </Button>
  )
}
export function CompareSources({ compare }: { compare: CompareState }) {
  const { doc, go } = useDesk()
  const { current: a, items, count } = compare
  const [paired, split] = useState(false),
    [second, select] = useState(''),
    [mobile, show] = useState('A')
  const archived = useMemo(
    () => doc.sources.filter((s) => s.format === 'image' && !s.quarantine),
    [doc.sources],
  )
  const others = items.filter((s) => s.hash !== a?.hash)
  const alt = archived.find((s) => 's-' + s.id === second),
    ref = others.find((i) => i.hash === second)
  const companion = a?.page ? others.find((i) => i.page === a.page) : undefined
  const saved = alt || (!ref && !companion ? archived[0] : undefined),
    extra = saved ? undefined : ref || companion || others[0]
  const b = saved || extra,
    dual = paired && !!b
  const navigate = (hash: string) => {
    show('A')
    go('sources', hash ? 'compare~' + hash : 'compare')
  }
  if (compare.pending) return <Spinner>{msgText('workshop.readSupplementaryReferences')}</Spinner>
  if (compare.error)
    return (
      <Empty title={msgText('workshop.temporaryUnableToReadSupplementaryReference')} desc={compare.error}>
        <Button icon={RefreshCw} onClick={compare.refresh}>
          {msgText('workshop.reload')}
        </Button>
      </Empty>
    )
  if (!a)
    return (
      <Empty
        title={msgText('workshop.thisReferenceHasBeenUpdated')}
        desc={msgText('workshop.noImageFoundForTheLink')}
      >
        <Button onClick={() => navigate('')}>{msgText('workshop.viewExistingReferences')}</Button>
      </Empty>
    )
  const link = a.page || a.url
  return (
    <section className="cmpDesk" aria-label={msgText('workshop.supplementReferenceComparison')}>
      <div className="cmpTools">
        <div className="cmpStep">
          <IconBtn
            label={msgText('workshop.previousImageWithReferenceSupplement')}
            icon={ChevronLeft}
            disabled={a.rank === 0}
            onClick={() => navigate(items[a.rank - 1]?.hash ?? a.hash)}
          />
          <span aria-live="polite">
            {$t(a.rank + 1)} / {$t(count)}
          </span>
          <IconBtn
            label={msgText('workshop.nextSupplementReference')}
            icon={ChevronRight}
            disabled={a.rank + 1 === count}
            onClick={() => navigate(items[a.rank + 1]?.hash ?? a.hash)}
          />
        </div>
        <select
          aria-label={msgText('workshop.selectAdditionalReference')}
          value={a.hash}
          title={$t(a.title)}
          onChange={(e) => navigate(e.target.value)}
        >
          {items.map((s) => (
            <option key={s.hash} value={s.hash}>
              {$t(s.caption)}
            </option>
          ))}
        </select>
        {!!b && (
          <Button
            className="cmpMode"
            icon={dual ? X : Columns2}
            aria-pressed={dual}
            onClick={() => {
              show('B')
              split(!dual)
            }}
          >
            {dual ? msgText('workshop.endComparison') : msgText('workshop.sideBySideComparison')}
          </Button>
        )}
      </div>
      <div className="cmpFinding">
        <ScanSearch size={16} />
        <div>
          <span>
            {a.station ? msgText('workshop.workspaceOriginalFilm') : msgText('workshop.forComparisonOnly')}
          </span>
          {$t(a.limit || msgText('workshop.datasFromDifferentVersionsCannotBeUsed'))}
        </div>
        {link && (
          <Ext url={link}>
            {a.page ? msgText('workshop.originalReview') : msgText('workshop.originalSource')}
          </Ext>
        )}
      </div>
      {dual && (
        <div className="cmpPartner">
          <label htmlFor="cmpSecond">{msgText('workshop.compareWithFigureB')}</label>
          <select
            id="cmpSecond"
            aria-label={msgText('workshop.selectReferenceImageB')}
            value={saved ? 's-' + saved.id : b.hash}
            title={$t('title' in b ? b.title : b.label)}
            onChange={(e) => {
              show('B')
              select(e.target.value)
            }}
          >
            {archived.length > 0 && (
              <optgroup label={msgText('workshop.thisTicketHasArchivedImages')}>
                {archived.map((s) => (
                  <option value={'s-' + s.id} key={s.id}>
                    {$t(s.label)}
                  </option>
                ))}
              </optgroup>
            )}
            {others.length > 0 && (
              <optgroup
                label={
                  others.some((t) => t.station)
                    ? msgText('workshop.addReference')
                    : msgText('workshop.otherVersionReferences')
                }
              >
                {others.map((s) => (
                  <option value={s.hash} key={s.hash}>
                    {$t(s.caption)}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {extra ? (
            <button
              className="link"
              onClick={() => {
                select(a.hash)
                navigate(extra.hash)
              }}
            >
              {msgText('workshop.swapReference')}
            </button>
          ) : (
            <button className="link" onClick={() => go('sources', saved?.id)}>
              {msgText('workshop.viewArchive')}
            </button>
          )}
        </div>
      )}
      {dual && (
        <div className="cmpMobile" role="group" aria-label={msgText('workshop.referenceView')}>
          {(
            [
              ['A', msgText('workshop.referenceA')],
              ['B', msgText('workshop.compareWithFigureB')],
              ['both', msgText('workshop.dualImages')],
            ] as const
          ).map(([id, label]) => (
            <button type="button" key={id} aria-pressed={id === mobile} onClick={() => show(id)}>
              {$t(label)}
            </button>
          ))}
        </div>
      )}
      <div className={'cmpGallery' + (dual ? ' split' : '')} data-pane={mobile}>
        <Panel side="A" url={a.image} name={a.caption} reference station={a.station} />
        {dual && (
          <Panel
            side="B"
            url={'image' in b ? b.image : docImage(doc.id, b)}
            name={'caption' in b ? b.caption : b.label}
            reference={!saved}
            station={extra?.station}
          />
        )}
      </div>
      <div className="cmpBelow" data-pane={dual ? mobile : 'A'}>
        {a.finding && (
          <p className="cmpA">
            <b>A</b>
            {$t(a.finding)}
          </p>
        )}
        {dual && extra && (
          <p className="cmpB">
            <b>B</b>
            {$t([extra.finding, extra.limit].filter(Boolean).join('　'))}
            {extra.page && <Ext url={extra.page}>{msgText('workshop.originalReview')}</Ext>}
          </p>
        )}
        {dual && saved && externalURL(saved.url) && (
          <Ext url={externalURL(saved.url)}>{msgText('workshop.archiveSourceOfFigureB')}</Ext>
        )}
      </div>
    </section>
  )
}
