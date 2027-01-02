import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowUpRight,
  Box,
  Bug,
  Check,
  ChevronRight,
  Copy,
  Cuboid,
  Lightbulb,
  ListChecks,
  PencilLine,
  ImagePlus,
  UsersRound,
  Send,
  CircleCheck,
  ArrowRight,
  X,
} from 'lucide-react'
import { msgText as t } from '@partscope/i18n'
import { byId } from '../platform/data.ts'
import { asset } from '../platform/preview.ts'
import {
  compose,
  intakeFor,
  existingIssues,
  newDraft,
  type Draft,
  type EntryPoint,
  type FeedbackKind,
  type Subject,
} from './feedback-draft.ts'
import {
  enabled,
  normalized,
  outcomes,
  preparePhoto,
  refresh,
  savedDevice,
  submit,
  errorText,
  useTopics,
  type Posted,
} from '../features/community/client.ts'
import { decisionLabel } from '../features/community/text.ts'

const items = {
  request: { icon: Box, title: () => t('shell.requestPart'), hint: () => t('shell.requestMenu') },
  fix: { icon: PencilLine, title: () => t('shell.fixPart'), hint: () => t('shell.fixHint') },
  fit: { icon: ListChecks, title: () => t('shell.fitReport'), hint: () => t('shell.fitHint') },
  bug: { icon: Bug, title: () => t('shell.bugReport'), hint: () => t('shell.bugHint') },
  feature: { icon: Lightbulb, title: () => t('shell.suggestion'), hint: () => t('shell.featureHint') },
} as const
const kinds: FeedbackKind[] = ['request', 'fix', 'fit', 'bug', 'feature']
const external = { target: '_blank', rel: 'noopener noreferrer' }
const revision: unknown = import.meta.env.VITE_PARTSCOPE_REVISION
const release =
  typeof revision === 'string' && /^[a-f0-9]{40}$/.test(revision) ? ' · ' + revision.slice(0, 8) : ''

function feedbackLabel(kind: FeedbackKind) {
  switch (kind) {
    case 'request':
      return t('shell.requestDetails')
    case 'fix':
      return t('shell.fixDetails')
    case 'fit':
      return t('shell.fitDetails')
    case 'bug':
      return t('shell.bugDetails')
    case 'feature':
      return t('shell.featureDetails')
  }
}
function hint(kind: FeedbackKind, full: boolean) {
  switch (kind) {
    case 'request':
      return full ? t('shell.buildExample') : t('shell.partExample')
    case 'fix':
      return t('shell.fixExample')
    case 'fit':
      return t('shell.fitExample')
    case 'bug':
      return t('shell.bugExample')
    case 'feature':
      return t('shell.featureExample')
  }
}
function Menu({
  choose,
  subject,
  close,
}: {
  choose: (kind: FeedbackKind) => void
  subject?: Subject
  close: () => void
}) {
  const topics = useTopics()
  const published = (topics.data ?? outcomes)
    .flatMap((x) => {
      if (x.stage !== 'live' || !x.model || x.kind !== 'request') return []
      const part = byId(x.model)
      return part?._bundle.scope === 'public' && !part.draft && !part.trial
        ? [{ ...x, cover: asset(part) }]
        : []
    })
    .slice(0, 2)
  const order: FeedbackKind[] =
    subject?.type === 'build' ? ['fit', 'request', 'fix', 'bug', 'feature'] : kinds
  return (
    <>
      <div className="fbList">
        {order.map((k) => {
          const { icon: Icon, title, hint } = items[k]
          return (
            <button key={k} type="button" onClick={() => choose(k)}>
              <Icon aria-hidden="true" />
              <span>
                <b>{title()}</b>
                <small>{k === 'fix' && subject?.type === 'model' ? subject.name : hint()}</small>
              </span>
              <ChevronRight aria-hidden="true" />
            </button>
          )
        })}
      </div>
      {!!published.length && (
        <div className="fbExamples">
          <span>{t('shell.publishedFromFeedback')}</span>
          {published.map(({ title: name, id, cover }) => (
            <a
              key={id}
              href={'#community/' + id}
              onClick={close}
              title={t('community.see', name)}
              aria-label={t('community.see', name)}
            >
              <img src={cover} alt="" />
              {name}
              <ArrowUpRight aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
      <div className="fbRecent">
        <a href="#community" onClick={close}>
          <UsersRound />
          {t('community.board')}
        </a>
        {enabled && (
          <a href="#community/mine" onClick={close}>
            {t('community.mine')}
            <ArrowRight />
          </a>
        )}
      </div>
    </>
  )
}

function Composer({
  kind,
  subject,
  category,
  draft,
  update,
  evidence,
  finish,
  busy,
  lock,
  close,
}: {
  kind: FeedbackKind
  subject?: Subject
  category?: string
  draft: Draft
  update: (patch: Partial<Draft>) => void
  evidence?: EntryPoint['evidence']
  finish: (result: Posted) => void
  busy: boolean
  lock: (state: boolean) => void
  close: () => void
}) {
  const request = kind === 'request' && !evidence
  const client = useQueryClient()
  const topics = useTopics(request)
  const [processing, process] = useState(false)
  const [duplicate, pointTo] = useState('')
  const term = normalized(draft.hardware)
  const similar =
    request && !draft.fullBuild && term.length >= 2
      ? (topics.data || outcomes)
          .filter((x) => x.kind === 'request' && normalized(x.title).includes(term))
          .slice(0, 3)
      : []
  const match = similar.find((x) => normalized(x.title) === term)
  const model = kind === 'fix' && subject?.type === 'model' ? subject : undefined
  const build =
    subject?.type === 'build' && (kind === 'fit' || (request && draft.fullBuild)) ? subject : undefined
  const needName = request || (kind === 'fix' && !model)
  const page =
    subject?.type === 'build'
      ? t('shell.fromBuild')
      : subject?.type === 'model'
        ? t('shell.fromAtlas')
        : t('shell.fromSite')
  const environment = ['PartScope' + release, page, document.documentElement.lang].join(' · ')
  const issue = compose(kind, draft, subject, environment, category)
  const [copied, setCopied] = useState<'ok' | 'manual' | ''>('')
  const [error, setError] = useState('')
  const ready = useRef<HTMLTextAreaElement>(null)
  const change = (patch: Partial<Draft>) => {
    update(patch)
    pointTo('')
    setError('')
    setCopied('')
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        evidence ? [evidence.title, draft.description, draft.reference].join('\n') : issue.text,
      )
      setCopied('ok')
    } catch {
      setCopied('manual')
    }
  }
  useLayoutEffect(() => {
    if (copied === 'manual') {
      ready.current?.focus()
      ready.current?.select()
    }
  }, [copied])
  async function go(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || processing) return
    for (const field of e.currentTarget.elements) {
      if (
        (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
        field.required &&
        !field.value.trim()
      ) {
        setError(t('shell.requiredText'))
        field.focus()
        return
      }
    }
    const onGithub =
      e.nativeEvent instanceof SubmitEvent && e.nativeEvent.submitter?.getAttribute('value') === 'github'
    if (!enabled || onGithub) {
      if (!evidence) window.open(issue.href, '_blank', 'noopener,noreferrer')
      return
    }
    if (evidence && !draft.description.trim() && !draft.reference.trim() && !draft.photo) {
      setError(t('community.needEvidence'))
      return
    }
    lock(true)
    setError('')
    const trap = String(new FormData(e.currentTarget).get('contactUrl') || '')
    try {
      const sent = await submit(intakeFor(kind, draft, subject, environment, category, evidence), trap)
      if ('existing' in sent) {
        pointTo(sent.existing)
        setError(t('community.hasTopic'))
      } else {
        finish(sent)
        void refresh(client)
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      lock(false)
    }
  }
  async function choosePhoto(file: File) {
    process(true)
    setError('')
    try {
      change({ photo: await preparePhoto(file) })
    } catch {
      setError(t('community.large'))
    } finally {
      process(false)
    }
  }
  const name = draft.fullBuild ? t('shell.buildName') : t('shell.hardwareName')
  return (
    <form className="fbForm" onSubmit={go} aria-busy={busy}>
      <fieldset className="fbFields" disabled={busy}>
        {enabled && (
          <input name="contactUrl" aria-hidden="true" tabIndex={-1} autoComplete="off" className="fbTrap" />
        )}
        {evidence && (
          <div className="fbPart">
            <Cuboid />
            <span>
              <b>{evidence.title}</b>
              <small>{t('community.evidenceHint')}</small>
            </span>
          </div>
        )}
        {request && (
          <div className="fbScope" role="group" aria-label={t('shell.requestScope')}>
            {[false, true].map((full) => (
              <button
                type="button"
                key={String(full)}
                aria-pressed={draft.fullBuild === full}
                onClick={() => change({ fullBuild: full })}
              >
                {full ? t('shell.completeBuild') : t('shell.singlePart')}
              </button>
            ))}
          </div>
        )}
        {model && (
          <div className="fbPart">
            {model.cover ? <img src={model.cover} alt="" /> : <Cuboid />}
            <span>
              <b>{model.name}</b>
              <small>{[model.version, model.part].filter(Boolean).join(' · ')}</small>
            </span>
            <a href={model.url} {...external} aria-label={t('shell.openPart')} title={t('shell.openPart')}>
              <ArrowUpRight />
            </a>
          </div>
        )}
        {needName && (
          <label>
            <span>
              {name}
              {!draft.fullBuild && category && <small>{t('shell.requestOrigin', category)}</small>}
            </span>
            <input
              name="hardware"
              type="text"
              required
              maxLength={160}
              value={draft.hardware}
              placeholder={draft.fullBuild ? t('shell.buildPlaceholder') : t('shell.modelPlaceholder')}
              onChange={(e) => change({ hardware: e.target.value })}
            />
          </label>
        )}
        {!!similar.length && (
          <div className="fbMatches">
            <span>{match ? t('community.hasTopic') : t('community.similar')}</span>
            {similar.map((x) => (
              <a href={'#community/' + x.id} onClick={close} key={x.id}>
                {x.title}
                <b>
                  {x.stage === 'live' ? t('community.seeModel') : t('community.support')}
                  <ChevronRight />
                </b>
              </a>
            ))}
          </div>
        )}
        <label>
          <span>
            {evidence ? t('community.measure') : feedbackLabel(kind)}
            {(request || evidence) && <small>{t('shell.optionalField')}</small>}
          </span>
          <textarea
            name="description"
            required={!request && !evidence}
            rows={3}
            maxLength={1600}
            value={draft.description}
            placeholder={evidence ? t('community.measureHint') : hint(kind, draft.fullBuild)}
            onChange={(e) => change({ description: e.target.value })}
          />
        </label>
        {(kind === 'bug' || kind === 'feature' || kind === 'fit') && (
          <label>
            <span>
              {kind === 'bug'
                ? t('shell.bugOutcome')
                : kind === 'fit'
                  ? t('shell.steps')
                  : t('shell.featureOutcome')}
              {kind === 'fit' && <small>{t('shell.optionalField')}</small>}
            </span>
            <textarea
              name="outcome"
              required={kind !== 'fit'}
              rows={2}
              maxLength={1200}
              value={draft.outcome}
              onChange={(e) => change({ outcome: e.target.value })}
            />
          </label>
        )}
        {(request || kind === 'fix' || evidence) && (
          <label>
            <span>
              {t('shell.references')}
              <small>{t('shell.optionalField')}</small>
            </span>
            <input
              name="reference"
              type="text"
              value={draft.reference}
              maxLength={900}
              onChange={(e) => change({ reference: e.target.value })}
              placeholder={t('shell.linkHint')}
            />
          </label>
        )}
        {build && (
          <div className="fbAttach">
            <label>
              <input
                type="checkbox"
                checked={draft.withLink}
                onChange={(e) => change({ withLink: e.target.checked })}
              />
              <span>
                {t('shell.attachPublicBuild')}
                <small>{build.name}</small>
              </span>
            </label>
            <a href={build.url} {...external}>
              {t('shell.previewBuild')}
              <ArrowUpRight />
            </a>
          </div>
        )}
        {enabled ? (
          <div className="fbNative">
            <div className="fbPhoto">
              {draft.photo ? (
                <>
                  <img src={draft.photo} alt={t('community.photo')} />
                  <span>{t('community.photoPrivate')}</span>
                  <button
                    type="button"
                    aria-label={t('community.removePhoto')}
                    onClick={() => change({ photo: '' })}
                  >
                    <X />
                  </button>
                </>
              ) : (
                <label>
                  <ImagePlus />
                  {processing ? t('community.processing') : t('community.photo')}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={processing}
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) void choosePhoto(f)
                    }}
                  />
                </label>
              )}
            </div>
            <p>{t('community.privacy')}</p>
            {!evidence && <p>{t('community.githubHint')}</p>}
            {!evidence && issue.needsCopy && (
              <p className="fbWarning" role="status">
                {t('shell.copyLong')}
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="fbMeta">
              <span>{request || kind === 'fix' ? 'PartScope-Models' : 'PartScope'}</span>
              <a {...external} href={existingIssues(kind, model?.name || draft.hardware)}>
                {t('shell.similarFeedback')}
                <ArrowUpRight />
              </a>
            </div>
            <p className="fbNote">{t('shell.feedbackPrivacy')}</p>
            {issue.needsCopy && (
              <p className="fbWarning" role="status">
                {t('shell.copyLong')}
              </p>
            )}
          </>
        )}
        {(copied === 'manual' || (!evidence && issue.needsCopy)) && (
          <label>
            <span>{t('shell.yourDraft')}</span>
            <textarea
              readOnly
              ref={ready}
              rows={4}
              onFocus={(e) => e.target.select()}
              value={evidence ? [evidence.title, draft.description, draft.reference].join('\n') : issue.text}
            />
          </label>
        )}
        {error && (
          <p className="fbWarning" role="alert">
            {error}
            {duplicate && (
              <a href={'#community/' + duplicate} onClick={close}>
                {t('community.openTopic')}
                <ArrowRight />
              </a>
            )}
          </p>
        )}
      </fieldset>
      <footer>
        <button type="button" className="fbCopy" onClick={() => void copy()} aria-live="polite">
          {copied === 'ok' ? <Check /> : <Copy />}
          {copied === 'ok' ? t('shell.copiedText') : t('shell.copyDraft')}
        </button>
        <button type="submit" className="fbNext" disabled={busy || processing}>
          {enabled ? (busy ? t('community.sending') : t('community.submit')) : t('shell.continueGithub')}
          {enabled ? <Send /> : <ArrowUpRight />}
        </button>
        {enabled && !evidence && (
          <button type="submit" value="github" className="fbGithub" disabled={busy || processing}>
            {t('community.github')}
            <ArrowUpRight />
          </button>
        )}
      </footer>
    </form>
  )
}

export function FeedbackSheet({
  kind,
  query,
  category,
  subject,
  evidence,
  close,
}: EntryPoint & { subject?: Subject; close: () => void }) {
  const [active, choose] = useState<FeedbackKind | undefined>(evidence ? 'request' : kind)
  const [posted, finish] = useState<Posted>()
  const [busy, lock] = useState(false)
  const [drafts, setDrafts] = useState<Partial<Record<FeedbackKind, Draft>>>({})
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const d = dialog.current
    d?.showModal()
    return () => d?.close()
  }, [])
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    const d = dialog.current
    if (d) d.scrollTop = 0
  }, [active, posted])
  const draft = drafts[active || 'request'] || newDraft(active === 'request' ? query : '')
  return (
    <dialog
      className="fbSheet"
      aria-labelledby="fbTitle"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      onClick={(e) => {
        if (!busy && e.target === dialog.current) close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        {active && !posted && !evidence && (
          <button
            type="button"
            disabled={busy}
            aria-label={t('shell.back')}
            onClick={() => choose(undefined)}
          >
            <ArrowLeft />
          </button>
        )}
        <h2 ref={heading} tabIndex={-1} id="fbTitle">
          {posted
            ? t('community.receipt')
            : evidence
              ? t('community.evidence')
              : active
                ? items[active].title()
                : t('shell.feedbackMenu')}
        </h2>
        <button type="button" disabled={busy} aria-label={t('shell.close')} onClick={close}>
          <X />
        </button>
      </header>
      {posted ? (
        <div className="fbPosted" role="status">
          <CircleCheck />
          <h3>{posted.repeat ? t('community.repeated') : t('community.received')}</h3>
          <b>{posted.receipt.subject}</b>
          <span>
            #{posted.receipt.id.slice(0, 8).toUpperCase()} · {decisionLabel(posted.receipt.decision)}
          </span>
          <p>{savedDevice() ? t('community.track') : t('community.oneSession')}</p>
          <a href="#community/mine" onClick={close}>
            {t('community.viewMine')}
            <ArrowRight />
          </a>
        </div>
      ) : active ? (
        <Composer
          key={active}
          kind={active}
          subject={subject}
          evidence={evidence}
          finish={finish}
          busy={busy}
          lock={lock}
          close={close}
          category={active === 'request' ? category : undefined}
          draft={draft}
          update={(patch) => setDrafts((current) => ({ ...current, [active]: { ...draft, ...patch } }))}
        />
      ) : (
        <Menu choose={choose} subject={subject} close={close} />
      )}
    </dialog>
  )
}
