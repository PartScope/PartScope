import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { msgText as t } from '@partscope/i18n'
import { ArrowLeft, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react'
import {
  administer,
  enabled,
  errorText,
  queue,
  refresh,
  repository,
  stages,
  thread,
  isStage,
  type Review,
  type Managed,
  type ReviewList,
} from './client.ts'
import { kindLabel, stageLabel, summaryOf, date } from './text.ts'
import { byId } from '../../platform/data.ts'
import './moderation.css'

type Act = (data: Record<string, unknown>) => Promise<void>
const external = { target: '_blank', rel: 'noreferrer noopener' }
function Publish({
  item,
  topic,
  act,
  busy,
  github,
}: {
  item?: Review
  topic?: Managed
  act: Act
  busy: boolean
  github: boolean
}) {
  const [title, name] = useState(topic?.title || '')
  const [summary, describe] = useState(topic ? summaryOf(topic) : '')
  const [stage, set] = useState(topic?.stage || 'wanted')
  const [model, link] = useState(topic?.model || '')
  const [issue, associate] = useState(topic?.issue ? String(topic.issue) : '')
  const [checked, confirmCheck] = useState(false)
  const [sync, ask] = useState(false)
  const product = byId(model.trim())
  const missing =
    !!model.trim() && (!product || product._bundle.scope !== 'public' || product.trial || product.draft)
  const unchanged =
    topic &&
    title === topic.title &&
    summary === summaryOf(topic) &&
    stage === topic.stage &&
    model === topic.model &&
    Number(issue) === topic.issue
  const unresolved = !!topic?.sync && !issue
  function save(e: FormEvent) {
    e.preventDefault()
    if (missing) return
    const data = { title, summary, stage, issue: Number(issue), model: model.trim() }
    if (topic) void act({ action: 'update', id: topic.id, updated: topic.updated, checked, ...data })
    else if (item) void act({ action: 'publish', id: item.id, ...data })
  }
  return (
    <>
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <legend>{t('community.publicCopy')}</legend>
          <p>{t('community.copyHint')}</p>
          <label>
            {t('community.publicTitle')}
            <input required maxLength={160} value={title} onChange={(e) => name(e.target.value)} />
          </label>
          <label>
            {t('community.publicText')}
            <textarea
              required
              rows={3}
              maxLength={650}
              value={summary}
              onChange={(e) => describe(e.target.value)}
            />
          </label>
          <label>
            {t('community.status')}
            <select
              value={stage}
              onChange={(e) => {
                if (isStage(e.target.value)) set(e.target.value)
              }}
            >
              {stages.map((x) => (
                <option key={x} value={x}>
                  {stageLabel(x)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('community.model')}
            <input value={model} placeholder="formd-t1-sandwich" onChange={(e) => link(e.target.value)} />
            {missing && <small role="alert">{t('community.unknownModel')}</small>}
          </label>
          <label>
            {t('community.issue')}
            <input
              type="number"
              min="1"
              max="2147483647"
              value={issue}
              onChange={(e) => associate(e.target.value)}
            />
          </label>
          {unresolved && (
            <label className="ccCheck">
              <input
                type="checkbox"
                required
                checked={checked}
                onChange={(e) => confirmCheck(e.target.checked)}
              />
              {t('community.reconcile')}
            </label>
          )}
          <button
            className="ccBtn primary"
            disabled={missing || (!checked && !!unchanged) || !title.trim() || !summary.trim()}
          >
            {topic ? t('community.save') : t('community.publish')}
          </button>
        </fieldset>
      </form>
      {topic && (
        <div className="ccSync">
          <a href={'#community/' + topic.id}>
            {t('community.openTopic')}
            <ExternalLink />
          </a>
          {topic.issue > 0 ? (
            <a {...external} href={thread(topic)}>
              GitHub #{topic.issue}
              <ExternalLink />
            </a>
          ) : topic.sync ? (
            <p>
              {t('community.checkSync')}{' '}
              <a {...external} href={'https://github.com/' + repository(topic.kind) + '/issues'}>
                {t('community.inspectRepo')}
              </a>
            </p>
          ) : github && topic.stage !== 'live' ? (
            sync && unchanged ? (
              <div>
                <p>{t('community.confirmSync', repository(topic.kind))}</p>
                <button type="button" className="ccBtn" disabled={busy} onClick={() => ask(false)}>
                  {t('community.cancel')}
                </button>
                <button
                  type="button"
                  className="ccBtn primary"
                  disabled={busy}
                  onClick={() => void act({ action: 'sync', id: topic.id, updated: topic.updated })}
                >
                  {t('community.createIssue')}
                </button>
              </div>
            ) : (
              <button className="ccBtn" disabled={busy || !unchanged} onClick={() => ask(true)}>
                {t('community.sync')}
              </button>
            )
          ) : null}
        </div>
      )}
    </>
  )
}
function IntakeReview({
  row,
  available,
  admin,
  act,
  busy,
  github,
}: {
  row: Review
  available: Managed[]
  admin: string
  act: Act
  busy: boolean
  github: boolean
}) {
  const [choice, select] = useState(row.target || row.match || '')
  const [photo, show] = useState('')
  const [loadError, setError] = useState('')
  const [confirm, ask] = useState(false)
  const details = row.details
  const fields = [
    [t('community.original'), details.description],
    [t('community.outcome'), details.outcome],
    [t('shell.references'), details.reference],
    [t('community.context'), details.context],
  ]
  async function inspect() {
    try {
      const data = await administer(admin, { action: 'photo', id: row.id })
      if (typeof data.photo === 'string' && data.photo.startsWith('data:image/jpeg;base64,')) show(data.photo)
      else setError(t('community.unavailable'))
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <div>
      <div className="ccRaw">
        <div className="ccInfo">
          {kindLabel(row.kind)} · {date(row.created, true)} · #{row.id.slice(0, 8).toUpperCase()}
        </div>
        <h2>{row.subject}</h2>
        {details.fullBuild && <p>{t('shell.completeBuild')}</p>}
        {fields.map(([name, value]) =>
          value ? (
            <div key={name}>
              <strong>{name}</strong>
              <p dir="auto">{value}</p>
            </div>
          ) : null,
        )}
        {details.link?.startsWith('https://partscope.madtom.us/#') && (
          <a href={details.link} {...external}>
            {t('community.reproduce')}
            <ExternalLink />
          </a>
        )}
        {!!row.photo &&
          (photo ? (
            <img alt={t('community.photo')} src={photo} />
          ) : (
            <button className="ccBtn" onClick={() => void inspect()}>
              {t('community.seePhoto')}
            </button>
          ))}
        {loadError && <p role="alert">{loadError}</p>}
        {!!row.similar && <p>{t('community.similarPending', row.similar)}</p>}
      </div>
      <div className="ccDecision">
        <label>
          {t('community.mergeInto')}
          <select value={choice} onChange={(e) => select(e.target.value)} disabled={!!row.target || busy}>
            {!row.target && <option value="">{t('community.createTopic')}</option>}
            {available
              .filter((x) => x.kind === row.kind || row.target === x.id)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
          </select>
        </label>
        {choice && (
          <>
            <p>{t('community.reviewNotice')}</p>
            <button
              className="ccBtn primary"
              disabled={busy}
              onClick={() => void act({ action: 'merge', id: row.id, target: choice })}
            >
              {t('community.merge')}
            </button>
          </>
        )}
      </div>
      {!choice && <Publish item={row} act={act} busy={busy} github={github} />}
      <div className="ccDecline">
        {confirm ? (
          <>
            <span>{t('community.confirmDecline')}</span>
            <button className="ccBtn" disabled={busy} onClick={() => ask(false)}>
              {t('community.cancel')}
            </button>
            <button
              className="ccBtn danger"
              disabled={busy}
              onClick={() => void act({ action: 'decline', id: row.id })}
            >
              {t('community.decline')}
            </button>
          </>
        ) : (
          <button className="ccBtn danger" disabled={busy} onClick={() => ask(true)}>
            {t('community.decline')}
          </button>
        )}
      </div>
    </div>
  )
}
export default function Moderation() {
  const [key, auth] = useState('')
  const [data, save] = useState<ReviewList>()
  const [error, fail] = useState('')
  const [info, tell] = useState('')
  const [busy, lock] = useState(false)
  const [active, choose] = useState('')
  const [pending, tab] = useState(true)
  const client = useQueryClient()
  async function load(action?: Record<string, unknown>) {
    if (busy || !key) return
    lock(true)
    fail('')
    tell('')
    try {
      if (action) {
        const saved = await administer(key, action)
        tell(t('community.done'))
        void refresh(client)
        if (action.action === 'publish' && typeof saved.id === 'string') {
          tab(false)
          choose(saved.id)
        }
      }
      save(await queue(key))
    } catch (e) {
      fail(errorText(e))
      if (e instanceof Error && e.message === 'auth') {
        save(undefined)
        auth('')
      } else if (action)
        try {
          save(await queue(key))
        } catch {
          save(undefined)
        }
    } finally {
      lock(false)
    }
  }
  const list = data ? (pending ? data.items : data.topics) : []
  const current = list.find((item) => item.id === active) || list[0]
  return (
    <section className="ccAdmin">
      <a href="#community" className="ccBack">
        <ArrowLeft />
        {t('community.board')}
      </a>
      <div className="ccIntro">
        <h1>{t('community.moderate')}</h1>
        {data && (
          <div className="ccCommands">
            <button className="ccBtn" onClick={() => void load()} disabled={busy}>
              <RefreshCw />
              {t('community.reload')}
            </button>
            <button
              className="ccBtn"
              onClick={() => {
                save(undefined)
                auth('')
                fail('')
                tell('')
              }}
              disabled={busy}
            >
              {t('community.logout')}
            </button>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="ccAlert">
          {error}
        </p>
      )}
      {info && <p role="status">{info}</p>}
      {!data ? (
        <form
          className="ccGate"
          onSubmit={(e) => {
            e.preventDefault()
            void load()
          }}
        >
          <label>
            {t('community.pass')}
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              required
              value={key}
              onChange={(e) => auth(e.target.value)}
              maxLength={256}
            />
          </label>
          <button className="ccBtn primary" disabled={!enabled || busy || !key}>
            <ShieldCheck />
            {t('community.enter')}
          </button>
        </form>
      ) : (
        <div className="ccDesk">
          <div>
            <div className="ccTabs">
              {[true, false].map((flag) => (
                <button
                  key={String(flag)}
                  aria-pressed={flag === pending}
                  disabled={busy}
                  onClick={() => {
                    tab(flag)
                    choose('')
                    tell('')
                    fail('')
                  }}
                >
                  {flag ? t('community.pending') : t('community.public')}
                  <span>{flag ? data.items.length : data.topics.length}</span>
                </button>
              ))}
            </div>
            {!list.length && <p>{t('community.caughtUp')}</p>}
            <div className="ccAdminList">
              {list.map((item) => (
                <button
                  key={item.id}
                  aria-pressed={current === item}
                  disabled={busy}
                  onClick={() => {
                    choose(item.id)
                    tell('')
                    fail('')
                  }}
                >
                  <small>
                    {kindLabel(item.kind)} · {date(item.updated)}
                  </small>
                  {'subject' in item ? item.subject : item.title}
                </button>
              ))}
            </div>
          </div>
          {current && (
            <div className="ccReview" key={current.id + '-' + current.updated}>
              {'subject' in current ? (
                <IntakeReview
                  row={current}
                  available={data.topics}
                  admin={key}
                  act={load}
                  busy={busy}
                  github={data.github}
                />
              ) : (
                <Publish topic={current} act={load} busy={busy} github={data.github} />
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
