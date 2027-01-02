import { lazy, useEffect, useState, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  BellRing,
  Box,
  Bug,
  Camera,
  Check,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Cuboid,
  FileSearch,
  Hand,
  Heart,
  Inbox,
  Lightbulb,
  Link2,
  ListChecks,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Share2,
  UsersRound,
  X,
} from 'lucide-react'
import { msgText as t } from '@partscope/i18n'
import { byId } from '../../platform/data.ts'
import { asset } from '../../platform/preview.ts'
import { FeedbackButton } from '../../shared/Feedback.tsx'
import {
  enabled,
  errorText,
  normalized,
  outcomes,
  stages,
  thread,
  useTopics,
  useMine,
  useHistory,
  react,
  refresh,
  type Activity,
  type Reaction,
  type Topic,
  type Stage,
  type Personal,
} from './client.ts'
import { stageLabel, kindLabel, summaryOf, date, decisionLabel } from './text.ts'
import './board.css'

const Moderation = lazy(() => import('./Moderation.tsx'))
function linked(topic: Topic) {
  const item = topic.model ? byId(topic.model) : undefined
  return item?._bundle.scope === 'public' && !item.draft && !item.trial ? item : undefined
}
function Art({ topic }: { topic: Topic }) {
  const part = linked(topic)
  const Icon = { request: Cuboid, fix: PencilLine, feature: Lightbulb, bug: Bug, fit: ListChecks }[topic.kind]
  return (
    <span className="ccArt" aria-hidden="true">
      {part ? <img src={asset(part)} alt="" /> : <Icon />}
    </span>
  )
}
function Status({ stage }: { stage: Stage }) {
  return (
    <span className={'ccStatus ' + stage}>
      <i />
      {stageLabel(stage)}
    </span>
  )
}
function ModelLink({ topic }: { topic: Topic }) {
  const model = linked(topic)
  return model ? (
    <a className="ccBtn primary" href={'#' + model.id}>
      <Box />
      {t('community.seeModel')}
    </a>
  ) : null
}
function TopicActions({
  topic,
  activity,
  detail = false,
}: {
  topic: Topic
  activity?: Activity
  detail?: boolean
}) {
  const client = useQueryClient()
  const [pending, setPending] = useState<Reaction>()
  const [error, setError] = useState('')
  const supported = !!activity?.supported
  const following = !!activity?.following
  async function toggle(field: Reaction) {
    if (pending) return
    setError('')
    setPending(field)
    try {
      await react(topic.id, field, !activity?.[field])
      await refresh(client)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setPending(undefined)
    }
  }
  return (
    <div className="ccActions">
      {topic.stage === 'live' ? (
        <ModelLink topic={topic} />
      ) : (
        enabled && (
          <button
            className={'ccBtn' + (detail ? ' primary' : '')}
            type="button"
            disabled={!!pending}
            aria-pressed={supported}
            onClick={() => void toggle('supported')}
          >
            {supported ? <Check /> : <Hand />}
            {supported
              ? t('community.supported')
              : topic.kind === 'request' || topic.kind === 'feature'
                ? t('community.support')
                : t('community.also')}
            {!!topic.support && <span>{topic.support}</span>}
          </button>
        )
      )}
      {enabled && detail && (
        <button
          className="ccBtn"
          type="button"
          disabled={!!pending}
          aria-pressed={following}
          onClick={() => void toggle('following')}
        >
          {following ? <BellRing /> : <Bell />}
          {following ? t('community.following') : t('community.follow')}
        </button>
      )}
      {enabled && (
        <FeedbackButton className="ccBtn evidence" entry={{ evidence: { id: topic.id, title: topic.title } }}>
          <Camera />
          {t('community.evidence')}
        </FeedbackButton>
      )}
      {error && (
        <small className="ccAlert" role="alert">
          {error}
        </small>
      )}
    </div>
  )
}
function Listing({ topic, activity }: { topic: Topic; activity?: Activity }) {
  return (
    <article className="ccListing">
      <a className="ccSubject" href={'#community/' + topic.id}>
        <Art topic={topic} />
        <span className="ccDescription">
          <span className="ccInfo">
            <Status stage={topic.stage} />
            <span>{kindLabel(topic.kind)}</span>
          </span>
          <strong>{topic.title}</strong>
          <span className="ccExcerpt">{summaryOf(topic)}</span>
          <span className="ccMeta">
            {date(topic.updated, true)}
            {!!topic.evidence && <span>{t('community.sources', topic.evidence)}</span>}
            {activity?.following === 1 && (
              <span>
                <BellRing />
                {t('community.following')}
              </span>
            )}
            <span className="ccMore">
              {t('community.progress')}
              <ChevronRight />
            </span>
          </span>
        </span>
      </a>
      <TopicActions topic={topic} activity={activity} />
    </article>
  )
}
function Process() {
  const steps = [
    { Icon: Inbox, label: t('community.first'), text: t('community.firstText') },
    { Icon: UsersRound, label: t('community.second'), text: t('community.secondText') },
    { Icon: FileSearch, label: t('community.third'), text: t('community.thirdText') },
    { Icon: CircleCheck, label: t('community.last'), text: t('community.lastText') },
  ]
  return (
    <aside className="ccProcess">
      <h2>{t('community.process')}</h2>
      <ol>
        {steps.map(({ Icon, label, text }) => (
          <li key={label}>
            <Icon aria-hidden="true" />
            <div>
              <strong>{label}</strong>
              <p>{text}</p>
            </div>
          </li>
        ))}
      </ol>
      <FeedbackButton className="ccTextAction">
        {t('community.allFeedback')}
        <ArrowRight />
      </FeedbackButton>
    </aside>
  )
}
function Empty({ label, query = '', reset }: { label: string; query?: string; reset?: () => void }) {
  return (
    <div className="ccEmpty">
      <Inbox />
      <h3>{label}</h3>
      <div>
        {reset && (
          <button className="ccBtn" onClick={reset}>
            {t('community.clear')}
          </button>
        )}
        <FeedbackButton className="ccBtn primary" entry={{ kind: 'request', query }}>
          <Plus />
          {t('community.propose')}
        </FeedbackButton>
      </div>
    </div>
  )
}
function Tracking({ personal, topics }: { personal?: Personal; topics: Topic[] }) {
  const client = useQueryClient()
  const receipts = personal?.receipts || []
  return (
    <section className="ccTracking">
      <header>
        <h2>
          <ClipboardCheck />
          {t('community.receipts')}
        </h2>
        <button onClick={() => void refresh(client)}>
          <RefreshCw />
          {t('community.reload')}
        </button>
      </header>
      <p>{t('community.deviceNote')}</p>
      {receipts.length > 0 ? (
        <ul>
          {receipts.map((r) => {
            const topic = r.decision === 'declined' ? undefined : topics.find((x) => x.id === r.target)
            const status =
              r.decision === 'pending'
                ? t('community.pending')
                : decisionLabel(r.decision) + (topic ? ' · ' + stageLabel(topic.stage) : '')
            return (
              <li key={r.id}>
                <div>
                  <small>
                    #{r.id.slice(0, 8).toUpperCase()} · {kindLabel(r.kind)} · {date(r.created, true)}
                  </small>
                  <strong>{r.subject}</strong>
                </div>
                {topic && r.decision !== 'declined' ? (
                  <a href={'#community/' + topic.id}>
                    {status}
                    <ChevronRight />
                  </a>
                ) : (
                  <span>{status}</span>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="ccNoReceipt">{t('community.noReceipt')}</p>
      )}
    </section>
  )
}
function Detail({ topic, activity, back }: { topic: Topic; activity?: Activity; back: string }) {
  const [copied, copy] = useState(false)
  const [manual, show] = useState(false)
  const history = useHistory(topic)
  const items = history.data || []
  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      copy(true)
    } catch {
      show(true)
    }
  }
  return (
    <>
      <div className="ccTrail">
        <a href={back}>
          <ArrowLeft />
          {back.endsWith('/mine') ? t('community.mine') : t('community.board')}
        </a>
        <button onClick={() => void share()}>
          {copied ? <Check /> : <Share2 />}
          {copied ? t('shell.copiedText') : t('community.share')}
        </button>
      </div>
      {manual && (
        <input
          className="ccUrl"
          readOnly
          value={location.href}
          aria-label={t('community.share')}
          onFocus={(e) => e.target.select()}
        />
      )}
      <div className="ccLayout">
        <article className="ccDetail">
          <div className="ccInfo">
            <Status stage={topic.stage} />
            {kindLabel(topic.kind)}
          </div>
          <h1>{topic.title}</h1>
          <p>{summaryOf(topic)}</p>
          {linked(topic) && (
            <a href={'#' + topic.model} className="ccHero" aria-label={t('community.seeModel')}>
              <Art topic={topic} />
            </a>
          )}
          <TopicActions topic={topic} activity={activity} detail />
          {enabled && (
            <p className="ccHelp">
              {topic.kind === 'feature' || topic.kind === 'bug'
                ? t('community.softwareHelp')
                : t('community.help')}
            </p>
          )}
          {!!topic.evidence && <p>{t('community.sources', topic.evidence)}</p>}
        </article>
        <aside className="ccTimeline">
          <h2>{t('community.progress')}</h2>
          <ol>
            <li>
              <strong>{t('community.submitted')}</strong>
              <span>{date(topic.created, true)}</span>
            </li>
            {items.length ? (
              [...items].reverse().map((x, i) => (
                <li key={i}>
                  <strong>{stageLabel(x.stage)}</strong>
                  <span>{date(x.changed, true)}</span>
                </li>
              ))
            ) : (
              <li>
                <strong>{stageLabel(topic.stage)}</strong>
                <span>{date(topic.updated, true)}</span>
              </li>
            )}
          </ol>
          {!!topic.issue && (
            <a href={thread(topic)} rel="noreferrer noopener" target="_blank">
              <Link2 />
              GitHub #{topic.issue}
              <ArrowUpRight />
            </a>
          )}
        </aside>
      </div>
    </>
  )
}
const filters = ['all', ...stages] as const
export default function Board({ path }: { path: string }) {
  const admin = path === 'manage' && enabled
  const mine = path === 'mine' && enabled
  const list = useTopics(!admin)
  const personal = useMine(!admin)
  const client = useQueryClient()
  const [query, search] = useState('')
  const [filter, select] = useState<(typeof filters)[number]>('all')
  const [hot, sort] = useState(false)
  const [amount, more] = useState(12)
  const [origin, setOrigin] = useState('#community')
  const holder = useRef<HTMLElement>(null)
  const topics = list.data ?? (list.isLoading ? [] : outcomes)
  const selected = topics.find((x) => x.id === path)
  const activities = new Map((personal.data?.activity || []).map((a) => [a.topic, a]))
  const participating = new Set([
    ...(personal.data?.receipts || []).filter((r) => r.decision !== 'declined').map((r) => r.target),
    ...activities.keys(),
  ])
  const section = mine ? topics.filter((row) => participating.has(row.id)) : topics
  const term = normalized(query)
  const visible = section.filter(
    (row) =>
      (filter === 'all' || filter === row.stage) &&
      (!term ||
        normalized([row.title, summaryOf(row), kindLabel(row.kind), row.issue || ''].join(' ')).includes(
          term,
        )),
  )
  if (hot) visible.sort((a, b) => b.support - a.support || b.updated - a.updated)
  useEffect(() => {
    if (!path || mine) setOrigin(mine ? '#community/mine' : '#community')
    holder.current?.scrollTo(0, 0)
    holder.current?.focus({ preventScroll: true })
  }, [path, mine])
  useEffect(() => more(12), [filter, query, mine, hot])
  function clear() {
    search('')
    select('all')
  }
  return (
    <main className="ccPage" ref={holder} tabIndex={-1} aria-label={t('community.board')}>
      <div className="ccWrap">
        {admin ? (
          <Moderation />
        ) : (
          <>
            {(list.error || personal.error) && (
              <div className="ccError" role="alert">
                {list.error ? t('community.cached') : t('community.mineError')}
                <button className="ccBtn" onClick={() => void refresh(client)}>
                  <RefreshCw />
                  {t('shell.retry')}
                </button>
              </div>
            )}
            {selected ? (
              <Detail
                key={selected.id}
                topic={selected}
                activity={activities.get(selected.id)}
                back={origin}
              />
            ) : path && !mine && !list.isLoading ? (
              <>
                <a className="ccBack" href="#community">
                  <ArrowLeft />
                  {t('community.board')}
                </a>
                <Empty label={t('community.missing')} />
              </>
            ) : (
              <>
                <div className="ccIntro">
                  <div>
                    <h1>{mine ? t('community.mine') : t('community.board')}</h1>
                    <p>
                      {mine
                        ? t('community.mineHint')
                        : enabled
                          ? t('community.lead')
                          : t('community.readonly')}
                    </p>
                  </div>
                  <div className="ccCommands">
                    {enabled && (
                      <a
                        className="ccBtn"
                        onClick={() => {
                          clear()
                          void refresh(client)
                        }}
                        href={mine ? '#community' : '#community/mine'}
                      >
                        {mine ? <UsersRound /> : <Heart />}
                        {mine ? t('community.board') : t('community.mine')}
                      </a>
                    )}
                    <FeedbackButton entry={{ kind: 'request', query }} className="ccBtn primary">
                      <Plus />
                      {t('community.propose')}
                    </FeedbackButton>
                  </div>
                </div>
                <div className={'ccLayout' + (mine ? ' mine' : '')}>
                  <div className="ccFeed">
                    {mine && !personal.isLoading && <Tracking personal={personal.data} topics={topics} />}
                    <div className="ccFilters">
                      <label className="ccSearch">
                        <Search />
                        <input
                          type="search"
                          aria-label={t('community.search')}
                          placeholder={t('community.search')}
                          value={query}
                          onChange={(e) => search(e.target.value)}
                        />
                        {!!query && (
                          <button
                            type="button"
                            aria-label={t('community.clearSearch')}
                            onClick={() => search('')}
                          >
                            <X />
                          </button>
                        )}
                      </label>
                      <select
                        value={hot ? 'votes' : 'latest'}
                        onChange={(e) => sort(e.target.value === 'votes')}
                        aria-label={t('community.sort')}
                      >
                        <option value="latest">{t('community.latest')}</option>
                        <option value="votes">{t('community.popular')}</option>
                      </select>
                    </div>
                    <div className="ccTabs" role="group" aria-label={t('community.status')}>
                      {filters.map((stage) => (
                        <button key={stage} aria-pressed={stage === filter} onClick={() => select(stage)}>
                          {stage === 'all' ? t('community.all') : stageLabel(stage)}
                          {stage === 'all' && <span>{section.length}</span>}
                        </button>
                      ))}
                    </div>
                    {list.isLoading || (mine && personal.isLoading) ? (
                      <p className="ccWaiting" role="status">
                        {t('community.loading')}
                      </p>
                    ) : visible.length ? (
                      <>
                        {visible.slice(0, amount).map((row) => (
                          <Listing key={row.id} topic={row} activity={activities.get(row.id)} />
                        ))}
                        {visible.length > amount && (
                          <button className="ccBtn ccLoad" onClick={() => more(amount + 12)}>
                            {t('community.loadMore')}
                          </button>
                        )}
                      </>
                    ) : (
                      <Empty
                        label={
                          term
                            ? t('community.notFound')
                            : mine
                              ? t('community.noParticipation')
                              : t('community.empty')
                        }
                        query={query}
                        reset={term || filter !== 'all' ? clear : undefined}
                      />
                    )}
                  </div>
                  {!mine &&
                    (enabled ? (
                      <Process />
                    ) : (
                      <aside className="ccProcess">
                        <FeedbackButton className="ccTextAction">
                          {t('community.allFeedback')}
                          <ArrowRight />
                        </FeedbackButton>
                      </aside>
                    ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </main>
  )
}
