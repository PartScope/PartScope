import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useEffect,
  type ReactNode,
} from 'react'
import { Box, Plus, MessageSquarePlus, UsersRound } from 'lucide-react'
import { msgText } from '@partscope/i18n'
import { outcomes, useTopics } from '../features/community/client.ts'
import { FeedbackSheet } from './FeedbackSheet.tsx'
import type { EntryPoint, Subject } from './feedback-draft.ts'
import './feedback.css'

type ReadSubject = () => Subject | undefined
type Session = EntryPoint & { subject?: Subject }
const Context = createContext<{
  open: (seed: EntryPoint) => void
  register: (read: ReadSubject) => () => void
} | null>(null)

export function FeedbackScope({ children }: { children: ReactNode }) {
  const target = useRef<ReadSubject | null>(null)
  const [session, setSession] = useState<Session>()
  useEffect(() => {
    const close = () => setSession(undefined)
    window.addEventListener('hashchange', close)
    return () => window.removeEventListener('hashchange', close)
  }, [])
  const value = useMemo(
    () => ({
      register(read: ReadSubject) {
        target.current = read
        return () => {
          if (target.current === read) target.current = null
        }
      },
      open(seed: EntryPoint) {
        setSession({ ...seed, subject: target.current?.() })
      },
    }),
    [],
  )
  return (
    <Context.Provider value={value}>
      {children}
      {session && <FeedbackSheet {...session} close={() => setSession(undefined)} />}
    </Context.Provider>
  )
}
// Read only the active public view, at the moment the user asks for it.
// No DOM scraping, browser history, private workshop data or saved lists.
export function useFeedbackTarget(read: ReadSubject | null) {
  const scope = useContext(Context)
  useLayoutEffect(() => {
    if (scope && read && import.meta.env.MODE !== 'studio') return scope.register(read)
  }, [scope, read])
}
// Reuse the board cache. Browsing the atlas shouldn't fetch the whole community feed.
function CreditLink({ id }: { id: string }) {
  const topics = useTopics(false)
  const record = (topics.data ?? outcomes).find(
    (x) => x.stage === 'live' && x.kind === 'request' && x.model === id,
  )
  return record ? (
    <a
      className="fbCredit"
      href={'#community/' + record.id}
      aria-label={msgText('community.see', record.title)}
    >
      <UsersRound aria-hidden="true" />
      {msgText('community.byRequest')}
    </a>
  ) : null
}
export function CommunityCredit({ id }: { id: string }) {
  return useContext(Context) ? <CreditLink id={id} /> : null
}
export function FeedbackButton({
  entry = {},
  className,
  children,
}: {
  entry?: EntryPoint
  className?: string
  children?: ReactNode
}) {
  const scope = useContext(Context)
  if (!scope) return null
  return (
    <button
      type="button"
      className={className}
      aria-haspopup="dialog"
      onClick={() => scope.open(entry)}
      aria-label={children ? undefined : msgText('shell.navFeedback')}
      title={children ? undefined : msgText('shell.navFeedback')}
    >
      {children || (
        <>
          <MessageSquarePlus aria-hidden="true" />
          <span className="fbWide">{msgText('shell.navFeedback')}</span>
          <span className="fbShort">{msgText('shell.feedback')}</span>
        </>
      )}
    </button>
  )
}

export function AskForModel({
  query,
  category,
  compact = false,
}: {
  query: string
  category?: string
  compact?: boolean
}) {
  const term = query.trim()
  if (!term) return null
  return (
    <div className={'psMissing' + (compact ? ' compact' : '')}>
      {!compact && (
        <>
          <Box aria-hidden="true" />
          <b>{msgText('shell.missingPart', term.slice(0, 56))}</b>
          <span>{msgText('shell.requestHint')}</span>
        </>
      )}
      <FeedbackButton className="askForModel" entry={{ kind: 'request', query: term, category }}>
        <Plus aria-hidden="true" />
        {msgText('shell.requestPart')}
      </FeedbackButton>
    </div>
  )
}
