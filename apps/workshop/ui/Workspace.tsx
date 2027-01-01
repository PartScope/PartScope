import type {
  WorkshopBase,
  DeskState,
  Notification,
  ProjectEntry,
  ProjectSnapshot,
  HistoryEntry,
  ActionOptions,
} from './desk.ts'
import type { NewProject } from '../engine/project-types.ts'
import { $t, msgText } from '@partscope/i18n'
import { useLocale } from '@partscope/i18n/react'
import '@partscope/i18n/studio'
import '@partscope/i18n/style.css'
import { recipeFor } from '../rules/contract.ts'
import { WorkPhoto } from './covers'
import PagedRow from './PagedRow'
import { steps } from './crewWorkflow.ts'
import Crew, { crewLink } from './Crew'
import { Billing } from './Billing'
import React, { useState, useRef, useEffect, useLayoutEffect, lazy, Suspense, useCallback } from 'react'
import { Ellipsis, ListTodo } from 'lucide-react'
import { revealSelection, usePanelFocus } from './navigation'
import { useVisible } from './visibility'
import {
  Radio,
  Check,
  Plus,
  BookOpen,
  TriangleAlert,
  Boxes,
  FolderClosed,
  PanelRight,
  MonitorCog,
  History,
  HardDrive,
  ChevronRight,
  Menu,
  RotateCcw,
  X,
  FlaskConical,
  RefreshCcw,
  ShieldCheck,
  Database,
  Activity,
  LibraryBig,
  ClipboardList,
} from 'lucide-react'
import { errorMessage, get, post, when, byteLabel, searchKey } from './api'
import {
  Desk,
  useDesk,
  useWorkspace,
  IconBtn,
  Button,
  SearchBox,
  Spinner,
  Modal,
  Note,
  Pill,
  Input,
  Select,
  fields,
  Section,
  Ext,
  Issues,
} from './common'
import { Identity, Facts } from './Specs'
import { Sources } from './Sources'
import { Points } from './Points'
import { Align, Assembly } from './Layout'
import { Release } from './Delivery'
const Model = lazy(() => import('./Model'))
const Stock = lazy(() => import('./Stock'))
const registry: Record<string, React.ComponentType> = {
  identity: Identity,
  sources: Sources,
  board: Points,
  facts: Facts,
  align: Align,
  bom: Assembly,
  model: Model,
  review: Model,
  release: Release,
  stock: Stock,
}
const stages: Record<string, string> = {
  identity: '型号',
  sources: '资料',
  board: '点位图',
  facts: '规格',
  align: '配准',
  bom: '零件',
  model: '模型',
  review: '验收',
  release: '交付',
  stock: '公共器件库',
}
function route(app: WorkshopBase) {
  const t = location.hash.slice(1).split('/')
  if (t[0] === 'workshop') t.shift()
  if (t[0] === 'crew')
    return {
      id: '',
      tab: 'crew',
      target:
        /^(run|skill)-[a-f0-9]+$/.test(t[1] ?? '') || app.projects.some((p) => p.id === t[1])
          ? (t[1] ?? '')
          : '',
    }
  const candidate =
    app.projects.find((p) => p.id === t[0]) ||
    app.projects.find((p) => p.id === 'gpu' && p.board) ||
    app.projects.find((p) => p.sandbox) ||
    app.projects[0]
  const id = candidate?.id || ''
  const tab =
    id === t[0] && t[1] && Object.hasOwn(stages, t[1])
      ? t[1]
      : candidate?.sandbox
        ? 'model'
        : candidate?.board
          ? 'board'
          : candidate?.photos
            ? 'sources'
            : 'identity'
  let target = ''
  try {
    target = decodeURIComponent(t[2] || '')
  } catch {}
  return { id, tab, target }
}
const local = import.meta.env.MODE === 'studio'
const linkFor = (id: string, tab: string, target = '') =>
  (local ? '#workshop/' : '#') + id + '/' + tab + (target ? '/' + encodeURIComponent(target) : '')
function Rail({ q, setQ }: { q: string; setQ: (text: string) => void }) {
  const { doc, tab, base, projects, go, setModal, setDrawer, drawer } = useDesk()
  const list = useRef<HTMLDivElement>(null)
  const cats = ['board', 'cpu', 'gpu', 'ram', 'ssd', 'fan']
  const findSample = (p: ProjectEntry) =>
    base.samples?.find((s) => s.id === p.id && s.category === p.category)
  const all = projects.filter((p) => !p.sandbox)
  const items = all
    .filter((p) => {
      const s = findSample(p)
      const label = searchKey(
        [
          p.id,
          p.name,
          p.sku,
          p.manufacturer,
          p.variant,
          recipeFor(p.category, base.recipes).label,
          s?.batch,
          s?.form,
          s?.controller,
          s?.memory,
          s?.mediumMark,
          s?.controllerMark,
          s?.powerMark,
          s?.cacheMark,
          s?.extra?.controller,
        ].join(' '),
      )
      return q
        .trim()
        .split(/\s+/)
        .every((v) => label.includes(searchKey(v)))
    })
    .sort((a, b) => cats.indexOf(a.category) - cats.indexOf(b.category) || a.name.localeCompare(b.name))
  useLayoutEffect(() => {
    if (q && list.current) list.current.scrollTop = 0
    revealSelection(list.current)
  }, [doc.id, q, drawer, projects.length])
  function row(p: ProjectEntry) {
    const active = doc.id === p.id
    return (
      <a
        className={'proj' + (active ? ' selected' : '')}
        key={p.id}
        title={$t(p.name)}
        href={linkFor(
          p.id,
          active
            ? tab
            : p.sandbox || findSample(p)
              ? 'model'
              : p.board
                ? 'board'
                : p.photos
                  ? 'sources'
                  : 'identity',
        )}
        aria-current={active ? 'page' : undefined}
        onClick={() => setDrawer('')}
      >
        <span>
          <WorkPhoto project={p} fallback={p.sandbox ? <FlaskConical size={19} /> : <Boxes size={18} />} />
        </span>
        <div>
          <small>
            {p.sandbox
              ? msgText('workshop.toolDrill')
              : $t(p.manufacturer || recipeFor(p.category, base.recipes).label)}
          </small>
          <b>{$t(p.name)}</b>
        </div>
        {p.signed ? (
          <Check size={14} aria-label={msgText('workshop.alreadyVerified3')} />
        ) : p.board && !p.sandbox ? (
          <i
            title={msgText('workshop.withPointPositionFiles')}
            aria-label={msgText('workshop.withPointPositionFiles')}
          />
        ) : null}
      </a>
    )
  }
  return (
    <nav className="rail" aria-label={msgText('workshop.projectDirectory')}>
      <div className="brand">
        {!local && <img src="./mark.svg" alt="" />}
        <h2>{local ? msgText('workshop.projectDirectory') : $t('PartScope')}</h2>
        <Button
          icon={Plus}
          className="newProject"
          title={msgText('workshop.manuallyCreateNewProject')}
          onClick={() => setModal('new')}
        >
          {msgText('workshop.newProject')}
        </Button>
        <IconBtn icon={X} label={msgText('workshop.collapseDirectory')} onClick={() => setDrawer('')} />
      </div>
      <div className="railTools">
        <SearchBox
          value={q}
          onChange={setQ}
          placeholder={msgText('workshop.searchModelControllerOrParticle')}
        />
        <a className="railQueue" href={crewLink()}>
          <ListTodo size={16} />
          {msgText('shell.modelingQueue')}
          <ChevronRight size={14} />
        </a>
      </div>
      <div className="railHeading">
        <span>{msgText('workshop.projectLibrary')}</span>
        <span role="status">
          {items.length === all.length ? all.length : items.length + ' / ' + all.length}
        </span>
      </div>
      <div className="projList" ref={list}>
        {items.map(row)}
        {!items.length && (
          <div className="emptyProjects">
            <p>{q ? msgText('workshop.noMatchingModelFound') : msgText('workshop.noOfficialProjectYet')}</p>
            {q ? (
              <Button kind="plain" onClick={() => setQ('')}>
                {msgText('builder.clearSearch')}
              </Button>
            ) : (
              <Button kind="plain" onClick={() => setModal('new')}>
                {msgText('workshop.newProject')}
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="railFoot">
        {projects.filter((p) => p.sandbox).map(row)}
        <button type="button" aria-current={tab === 'stock' ? 'page' : undefined} onClick={() => go('stock')}>
          <LibraryBig size={16} />
          <span>{msgText('workshop.commonComponentLibrary')}</span>
          <ChevronRight size={14} />
        </button>
        <button type="button" onClick={() => setModal('tools')}>
          <Database size={16} />
          <span>{msgText('workshop.localDatabase')}</span>
          <ChevronRight size={14} />
        </button>
      </div>
    </nav>
  )
}
const pagesByStep: Record<string, string[]> = {
  collect: ['identity', 'sources', 'board', 'facts'],
  layout: ['align', 'bom'],
  build: ['model'],
  deliver: ['review', 'release'],
}
function WorkshopSteps() {
  const { go, doc, tab } = useDesk()
  const current = steps.find((t) => pagesByStep[t.role]?.includes(tab))
  const tools = current && pagesByStep[current.role]
  const open = (page: string) => ({
    href: linkFor(doc.id, page),
    onClick: (e: React.MouseEvent) => {
      if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
        e.preventDefault()
        go(page)
      }
    },
  })
  return (
    <PagedRow name={msgText('workshop.studioSteps')} className="stepTabs" current={tab}>
      {steps.map((s, i) => (
        <a
          key={s.role}
          {...open(s.page)}
          aria-current={s === current ? 'step' : undefined}
          title={$t(s.name)}
        >
          <span>0{i + 1}</span>
          <b className="toolStep">{$t(s.name)}</b>
          <b className="toolShort">{$t(s.short)}</b>
        </a>
      ))}
      {current && tools && tools.length > 1 && (
        <div className="stepTools" role="group" aria-label={msgText('workshop.tools2', current.name)}>
          {tools.map((id) => (
            <a key={id} {...open(id)} aria-current={id === tab ? 'page' : undefined}>
              {$t(stages[id])}
            </a>
          ))}
        </div>
      )}
    </PagedRow>
  )
}
function Header() {
  const { doc, tab, go, snap, base, setDrawer, setModal, busy } = useDesk()
  const i = doc.identity
  const four = snap.workshop?.workflow === 4 || doc.model?.workflow === 4
  return (
    <header className="header">
      <div className="pageBar">
        <IconBtn
          icon={Menu}
          label={msgText('workshop.openDirectory')}
          className="showMenu"
          onClick={() => setDrawer('left')}
        />
        <div className="breadcrumb">
          <span>{$t(recipeFor(doc.category, base.recipes).label)}</span>
          <ChevronRight size={14} />
          <b>{$t(i.name)}</b>
          {doc.sandbox && <Pill type="sand">{msgText('workshop.drill')}</Pill>}
        </div>
        <button
          className="revision"
          onClick={() => setModal('history')}
          title={msgText('workshop.revisionAndRecovery')}
          aria-label={msgText('workshop.viewProjectRevisionR2', snap.rev)}
        >
          <History size={14} />r{$t(String(snap.rev).padStart(2, '0'))}
        </button>
        <span className="flex" />
        {busy && <Spinner>{$t(busy)}</Spinner>}
        {snap.workshop?.key && (
          <a
            className="toWorker"
            href={crewLink(snap.workshop.key)}
            title={msgText('workshop.openCurrentModelSWorkOrderDialog')}
            aria-label={msgText('workshop.taskChat')}
          >
            <Activity size={15} />
            <span>{msgText('workshop.taskChat')}</span>
          </a>
        )}
        {local && (
          <Button
            kind="ghost"
            icon={Radio}
            title={msgText('workshop.followTheRealTimeModelOfThis')}
            aria-label={msgText('shell.livePreview')}
            onClick={() => (location.hash = '#live/' + doc.id)}
          >
            <span className="live-link">{msgText('shell.livePreview')}</span>
          </Button>
        )}
        <IconBtn
          className="guideBtn"
          label={msgText('workshop.workStandardsAndHelp')}
          icon={BookOpen}
          onClick={() => setModal('guide')}
        />
        <IconBtn
          className="projectMore"
          label={msgText('workshop.moreProjectOperations')}
          icon={Ellipsis}
          onClick={() => setModal('more')}
        />
        <Button
          kind="ghost gateBtn"
          icon={snap.audit.ready ? ShieldCheck : ClipboardList}
          onClick={() => setModal('checks')}
          aria-label={msgText('workshop.viewAllReviews')}
        >
          <span>
            {snap.audit.ready
              ? msgText('workshop.alreadyVerified3')
              : four
                ? msgText('workshop.manualInspection')
                : snap.doc.model
                  ? msgText('workshop.notVerified2')
                  : msgText('builder.checks')}
          </span>
          {!four && snap.audit.issues.length > 0 && <small>{snap.audit.issues.length}</small>}
        </Button>
        {tab !== 'stock' && (
          <IconBtn
            label={msgText('workshop.openInspector')}
            className="showInspector"
            icon={PanelRight}
            onClick={() => setDrawer('right')}
          />
        )}
      </div>
      {four ? (
        <WorkshopSteps />
      ) : (
        <PagedRow name={msgText('workshop.studioSteps')} className="stepTabs" current={tab}>
          {snap.audit.stages.map((s, i) => (
            <a
              key={s.id}
              title={$t(s.help)}
              aria-current={tab === s.id ? 'step' : undefined}
              href={linkFor(doc.id, s.id)}
              onClick={(e) => {
                e.preventDefault()
                go(s.id)
              }}
            >
              <span className={!s.count ? 'done' : ''}>
                {$t(!s.count ? <Check size={12} strokeWidth={2.5} /> : String(i + 1).padStart(2, '0'))}
              </span>
              {$t(stages[s.id])}
            </a>
          ))}
        </PagedRow>
      )}
    </header>
  )
}
function ProjectTools({ close }: { close: () => void }) {
  const { snap, setModal } = useDesk()
  return (
    <Modal title={msgText('workshop.projectOperations')} onClose={close} narrow>
      <div className="stack">
        {snap.workshop?.key && (
          <a className="btn" href={crewLink(snap.workshop.key)}>
            <Activity size={16} />
            {msgText('workshop.taskChat')}
          </a>
        )}
        <Button icon={History} onClick={() => setModal('history')}>
          {msgText('workshop.revisionAndRecoveryR')}
          {$t(String(snap.rev).padStart(2, '0'))}
        </Button>
        <Button icon={BookOpen} onClick={() => setModal('guide')}>
          {msgText('workshop.workStandardsAndHelp')}
        </Button>
      </div>
    </Modal>
  )
}
function NewItem({ close }: { close: () => void }) {
  const { base, create, busy } = useWorkspace()
  const [u, set] = useState({ category: 'board', name: '', manufacturer: '', sku: '', variant: '' })
  const bind = fields(u, set)
  return (
    <Modal title={msgText('workshop.createNewProject')} onClose={close} narrow>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!busy && u.name.trim()) await create({ category: u.category, identity: u })
        }}
      >
        <Select
          label={msgText('workshop.productType')}
          options={Object.entries(base.recipes)
            .filter(([k]) => k !== 'fixture')
            .map(([k, v]) => [k, v.label])}
          {...bind('category')}
        />
        <Input
          label={msgText('workshop.completeModelNumber')}
          autoFocus
          placeholder={msgText('workshop.forExampleRogStrixX870eEGaming')}
          required
          {...bind('name')}
        />
        <div className="fields">
          <Input label={msgText('workshop.manufacturer')} {...bind('manufacturer')} />
          <Input label="SKU" {...bind('sku')} />
        </div>
        <Input
          label={msgText('workshop.versionRange')}
          placeholder={msgText('workshop.capacityOcCapabilityCoolerVersionEtc')}
          {...bind('variant')}
        />
        <Note>{$t(recipeFor(u.category, base.recipes).inspect)}</Note>
        <Button type="submit" kind="primary" disabled={!!busy || !u.name.trim()}>
          {$t(busy || msgText('workshop.createProject'))}
        </Button>
      </form>
    </Modal>
  )
}
function HistoryModal({ close }: { close: () => void }) {
  const { doc, snap, run, notify } = useDesk(),
    [rows, setRows] = useState<HistoryEntry[]>([]),
    [armed, arm] = useState<number | null>(null)
  useEffect(() => {
    get<HistoryEntry[]>('projects/' + doc.id + '/history')
      .then(setRows)
      .catch((e: unknown) => notify(errorMessage(e), 'error'))
  }, [])
  return (
    <Modal title={msgText('workshop.projectRevision')} onClose={close}>
      <Note>{msgText('workshop.restoringTheOperationWillCreateANew')}</Note>
      <div className="historyList">
        {rows.map((x) => (
          <div key={x.rev}>
            <b className="mono">r{$t(x.rev)}</b>
            <div>
              <strong>{$t(x.note)}</strong>
              <small>
                {$t(when(x.at))}　{$t(x.digest.slice(0, 12))}
              </small>
            </div>
            {x.rev === snap.rev ? (
              <Pill type="ok">{msgText('workshop.current')}</Pill>
            ) : armed === x.rev ? (
              <Button
                kind="danger"
                onClick={async () => {
                  if (await run('restore', { from: x.rev })) close()
                }}
              >
                {msgText('workshop.confirmRestore')}
              </Button>
            ) : (
              <Button kind="plain" icon={RotateCcw} onClick={() => arm(x.rev)}>
                {msgText('builder.restore')}
              </Button>
            )}
          </div>
        ))}
      </div>
    </Modal>
  )
}
function Checks({ close }: { close: () => void }) {
  const { snap, go } = useDesk()
  return (
    <Modal title={msgText('workshop.deliveryInspection')} onClose={close} className="wide">
      <div className="checksList">
        {snap.audit.stages.map((s, i) => (
          <section key={s.id}>
            <button type="button" onClick={() => go(s.id)}>
              <span>{$t(String(i + 1).padStart(2, '0'))}</span>
              <b>{$t(s.label)}</b>
              {s.count ? (
                <Pill type="sand">
                  {$t(s.count)} {msgText('workshop.itemsPendingProcessing')}
                </Pill>
              ) : (
                <Pill type="ok">{msgText('workshop.through')}</Pill>
              )}
              <ChevronRight size={15} />
            </button>
            {s.count > 0 && <Issues stage={s.id} max={3} />}
            {snap.audit.warnings
              .filter((m) => m.stage === s.id)
              .slice(0, 4)
              .map((m, j) => (
                <p key={j}>{$t(m.message)}</p>
              ))}
          </section>
        ))}
      </div>
    </Modal>
  )
}
type ToolResult = {
  path?: string
  objects?: number
  bytes?: number
  changes?: number
  billing?: string
  available?: boolean
  requested?: string
  image?: boolean
  error?: string
}
function Tools({ close }: { close: () => void }) {
  const { base, projects } = useWorkspace()
  const [result, setResult] = useState<{ key?: string; r?: ToolResult; error?: string } | null>(null),
    [busy, setBusy] = useState('')
  async function run(key: string) {
    setResult(null)
    setBusy(key)
    try {
      setResult({ key, r: await post<ToolResult>(key) })
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      setResult({ error: e.message })
    } finally {
      setBusy('')
    }
  }
  const r = result?.r
  return (
    <Modal title={msgText('workshop.localDatabase')} onClose={close}>
      <div className="stack">
        <div className="infoRow">
          <Database />
          <div>
            <b>
              {projects.length} {msgText('workshop.aProjectSqlite')}
            </b>
            <p>{msgText('workshop.theDataIsLocalTheWorkspaceProvides')}</p>
          </div>
        </div>
        <Note>{msgText('workshop.backupsWillCreateAnIndependentDirectoryBeside')}</Note>
        <div className="actions wrap">
          <Button kind="primary" icon={HardDrive} disabled={!!busy} onClick={() => run('backup')}>
            {msgText('workshop.backupToLocalMachine')}
          </Button>
          <Button icon={Check} disabled={!!busy} onClick={() => run('check')}>
            {msgText('workshop.verifyIntegrity')}
          </Button>
          <Button icon={MonitorCog} disabled={!!busy} onClick={() => run('probe')}>
            {msgText('workshop.detectAiConnection')}
          </Button>
        </div>
        {busy && <Spinner>{msgText('workshop.processingPleaseWait')}</Spinner>}
        {r && result.key === 'probe' && <Billing result={r} />}
        {r &&
          (result.key === 'probe' ? (
            <Note type={r.available ? 'ok' : 'warn'}>
              {$t(r.requested)}{' '}
              {r.available
                ? msgText('workshop.connectedTo', r.image ? ' ' + msgText('workshop.supportImages') : $t(''))
                : msgText('workshop.unavailableRetainManualVerification')}
            </Note>
          ) : (
            <Note type="ok">
              {r.path ? msgText('workshop.alreadyBackedUp') : msgText('workshop.verificationPassed')} ·{' '}
              {$t(r.objects)} {msgText('workshop.itemData')}
              {$t(r.changes)} {msgText('workshop.oneRevision')}
              {$t(byteLabel(r.bytes))}
              {r.path && <p className="mono selectable">{r.path}</p>}
            </Note>
          ))}
        {result?.error && <Note type="warn">{$t(result.error)}</Note>}
        <Section title={msgText('workshop.restoreAndMigration')}>
          <p className="dim">{msgText('workshop.theRestoreCommandWritesOnlyToThe')}</p>
          <code className="code">{msgText('workshop.nodePsMjsRestoreLibraryBackupPath')}</code>
        </Section>
        <div className="subtle">
          PartScope Workshop {base.version}　·　{base.policy.version}
        </div>
      </div>
    </Modal>
  )
}
function Guide({ close }: { close: () => void }) {
  const { policy, go } = useWorkspace()
  return (
    <Modal title={msgText('workshop.assemblyProcedure')} onClose={close} className="wide">
      <div className="guideGrid">
        {policy.stages.map(([id, label, text], i) => (
          <button key={id} onClick={() => go(id)}>
            <b>
              <span>0{i + 1}</span>　{$t(label)}
            </b>
            <small>{$t(text)}</small>
          </button>
        ))}
      </div>
      <div className="actions wrap">
        {['操作手册', '建模与交付规范', '点位来源', 'Blender制作', '交付接口'].map((v) => (
          <Ext key={v} url={'/manual/' + v + '.md'}>
            {$t(v)}
          </Ext>
        ))}
      </div>
    </Modal>
  )
}
export function Workshop({
  base,
  queueProject,
}: {
  base: WorkshopBase
  queueProject?: React.RefObject<string>
}) {
  useLocale()
  const [projects, setProjects] = useState(base.projects)
  const [query, search] = useState('')
  const appRef = useRef<HTMLDivElement>(null),
    active = useVisible()
  const directory = useRef(base.projects)
  directory.current = projects
  const [where, setWhere] = useState(() => route(base))
  const { id, tab, target } = where
  const [snap, setSnap] = useState<ProjectSnapshot>(),
    [loadError, setError] = useState(''),
    [busy, setBusy] = useState(''),
    [toast, setToast] = useState<Notification | null>(null)
  const [modal, setModal] = useState(''),
    [drawer, setDrawer] = useState(''),
    [reload, refresh] = useState(0)
  const closeDrawer = useCallback(() => setDrawer(''), [])
  usePanelFocus(appRef, !!drawer && active, drawer === 'left' ? '.rail' : '.inspector', closeDrawer)
  useEffect(() => {
    if (!drawer) return
    const media = matchMedia(drawer === 'left' ? '(max-width:1140px)' : '(max-width:1010px)')
    media.addEventListener('change', closeDrawer)
    return () => media.removeEventListener('change', closeDrawer)
  }, [drawer, closeDrawer])
  const state = useRef({ id: '', rev: 0 }),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    pending = useRef(false)
  const notify = useCallback((text: string, type = 'ok') => {
    clearTimeout(timer.current)
    setToast({ text, type })
    timer.current = setTimeout(() => setToast(null), type === 'error' ? 8600 : 3300)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  const close = () => setModal('')
  const go = useCallback(
    (next: string, key = '', projectId = id) => {
      if (!Object.hasOwn(stages, next)) return
      setDrawer('')
      setModal('')
      location.hash = linkFor(projectId, next, key)
      setWhere({ id: projectId, tab: next, target: key })
    },
    [id],
  )
  useEffect(() => {
    const changed = () => {
      if (local && location.hash !== '#workshop' && !location.hash.startsWith('#workshop/')) return
      const a = route({ ...base, projects: directory.current })
      setWhere((old) => (old.id === a.id && old.tab === a.tab && old.target === a.target ? old : a))
      setModal('')
      setDrawer('')
    }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [base])
  useEffect(() => {
    if (!id) return
    const ctl = new AbortController()
    state.current.id = id
    setError('')
    get<ProjectSnapshot>('projects/' + id, ctl.signal)
      .then((r) => {
        if (ctl.signal.aborted) return
        state.current.rev = r.rev
        setSnap(r)
        document.title = r.doc.identity.name + ' · PartScope ' + msgText('shell.workshop')
      })
      .catch((e: unknown) => {
        if (!ctl.signal.aborted) setError(errorMessage(e))
      })
    return () => ctl.abort()
  }, [id, reload])
  // Pull the worker's newest verified revision while browsing. Leave open
  // editors and unsaved inputs intact until they are closed.
  useEffect(() => {
    if (!local || !active || !id || modal || drawer || busy) return
    const ctl = new AbortController()
    let next = 0,
      reading = false,
      t: ReturnType<typeof setTimeout> | undefined
    function sync() {
      if (ctl.signal.aborted || reading || state.current.id !== id || !next || next <= state.current.rev)
        return
      const root = appRef.current?.getRootNode()
      if (
        !location.hash.startsWith('#workshop/' + id + '/') ||
        document.hidden ||
        pending.current ||
        (root instanceof ShadowRoot ? root : document).querySelector(
          'dialog[open],input:focus,select:focus,textarea:focus,[contenteditable=true]:focus',
        )
      ) {
        t = setTimeout(sync, 1400)
        return
      }
      reading = true
      Promise.all([
        get<ProjectSnapshot>('projects/' + id, ctl.signal),
        get<ProjectEntry[]>('projects', ctl.signal),
      ])
        .then(([data, updated]) => {
          if (
            !ctl.signal.aborted &&
            state.current.id === id &&
            !pending.current &&
            data.rev > state.current.rev
          ) {
            state.current.rev = data.rev
            directory.current = updated
            setProjects(updated)
            setSnap(data)
          }
        })
        .catch(() => {})
        .finally(() => {
          reading = false
          if (!ctl.signal.aborted && next > state.current.rev) t = setTimeout(sync, 1000)
        })
    }
    const s = new EventSource('/api/live/' + encodeURIComponent(id) + '/events')
    s.onmessage = (e) => {
      if (ctl.signal.aborted) return
      const row: unknown = JSON.parse(e.data)
      if (!row || typeof row !== 'object' || !('id' in row) || !('rev' in row) || typeof row.rev !== 'number')
        return
      if (row.id === id && row.rev > (state.current.rev || 0)) {
        next = row.rev
        clearTimeout(t)
        t = setTimeout(sync, 420)
      }
    }
    return () => {
      ctl.abort()
      s.close()
      clearTimeout(t)
    }
  }, [id, modal, drawer, busy, tab, active])
  async function create(params: NewProject) {
    setBusy('正在建档')
    try {
      const r = await post<ProjectSnapshot>('projects', params)
      const updated = await get<ProjectEntry[]>('projects')
      directory.current = updated
      setProjects(updated)
      search('')
      go('identity', '', r.doc.id)
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      notify(e.message, 'error')
    } finally {
      setBusy('')
    }
  }
  async function run(op: string, params: object = {}, data: Blob | null = null, options: ActionOptions = {}) {
    if (pending.current) {
      notify('上一步还在保存，请稍候', 'error')
      return null
    }
    if (id !== state.current.id) {
      notify('已切换项目，请重新选择', 'error')
      return null
    }
    setBusy(
      options.label ||
        {
          ai: '提取中',
          page: '处理 PDF',
          publish: '生成中',
          fetch: '采集中',
          source: '归档中',
          model: '校验中',
        }[op] ||
        '保存中',
    )
    pending.current = true
    try {
      const response = await post<ProjectSnapshot>(
        (options.factory ? 'factory/' : options.sample ? 'samples/' : 'projects/') + id + '/' + op,
        { ...params, rev: state.current.rev },
        data,
      )
      if (options.factory && op === 'check') return response
      if ((options.sample || options.factory) && op === 'preview') {
        if (id === state.current.id) notify('预览已生成，保留原检入版')
        return response
      }
      const r = options.sample || options.factory ? await get<ProjectSnapshot>('projects/' + id) : response
      if (id === state.current.id) {
        state.current.rev = r.rev
        setSnap(r)
        const doc = r.doc
        setProjects((pr) =>
          pr.map((p) =>
            p.id !== id
              ? p
              : {
                  ...p,
                  ...doc.identity,
                  rev: r.rev,
                  at: r.at,
                  photos: doc.sources.length,
                  parts: doc.bom.parts.length,
                  board: doc.sources.find((s) => s.board)?.board?.counts?.references,
                  signed: r.audit.ready,
                  hasModel: !!doc.model,
                },
          ),
        )
        if (!options.quiet) notify(r.message || '已保存')
      }
      return r
    } catch (e) {
      if ((e != null && typeof e === 'object' && 'code' in e ? e.code : undefined) === 'STALE')
        notify(e instanceof Error ? e.message : String(e), 'stale')
      else if (!options.quiet) notify(e instanceof Error ? e.message : String(e), 'error')
      if (options.propagate) throw e
      return null
    } finally {
      pending.current = false
      setBusy('')
    }
  }
  const ctx: DeskState = {
    reload: () => refresh((t) => t + 1),
    base,
    policy: base.policy,
    snap,
    doc: snap?.doc,
    projects,
    where,
    tab,
    target,
    go,
    run,
    create,
    notify,
    setModal,
    modal,
    setDrawer,
    drawer,
    busy,
  }
  const syncDirectory = (pid?: string) => {
    if (queueProject) queueProject.current = pid || ''
    if (!pid) return
    if (directory.current.some((p) => p.id === pid)) return
    get<ProjectEntry[]>('projects')
      .then((updated) => {
        directory.current = updated
        setProjects(updated)
      })
      .catch(() => {})
  }
  const returnProject = () => {
    const dest =
      state.current.id ||
      projects.find((o) => o.id === queueProject?.current)?.id ||
      projects.find((o) => !o.sandbox)?.id
    if (dest) {
      location.hash = linkFor(dest, 'identity')
      return
    }
    setModal('new')
  }
  const Page = registry[tab] ?? Identity
  const dialogs: Record<string, React.ComponentType<{ close: () => void }>> = {
    new: NewItem,
    history: HistoryModal,
    tools: Tools,
    checks: Checks,
    guide: Guide,
    more: ProjectTools,
  }
  const ModalPage = dialogs[modal]
  return (
    <Desk.Provider value={ctx}>
      {tab === 'crew' ? (
        <Crew selected={target} notifyProjects={syncDirectory} back={returnProject} />
      ) : !id || loadError ? (
        <div className="fatal">
          {!id ? (
            <>
              <FolderClosed />
              <h2>{msgText('workshop.createTheFirstProject')}</h2>
              <p>{msgText('workshop.submitAnAutomatedModelingWorkOrderOr')}</p>
              <Button kind="primary" icon={ListTodo} onClick={() => (location.hash = crewLink())}>
                {msgText('shell.modelingQueue')}
              </Button>
              <Button icon={Plus} onClick={() => setModal('new')}>
                {msgText('workshop.manuallyCreateNewProject')}
              </Button>
            </>
          ) : (
            <>
              <TriangleAlert />
              <h2>{msgText('workshop.projectLoadFailed')}</h2>
              <p role="alert">{$t(loadError)}</p>
              <Button kind="primary" icon={RefreshCcw} onClick={() => refresh((v) => v + 1)}>
                {msgText('workshop.reload2')}
              </Button>
              <a className="link" href={crewLink()}>
                {msgText('workshop.viewAutomaticModelingQueue')}
              </a>
            </>
          )}
        </div>
      ) : !snap || snap.doc.id !== id ? (
        <div className="fatal">
          <Spinner>{msgText('workshop.openingProject')}</Spinner>
        </div>
      ) : (
        <div ref={appRef} className={'application ' + (drawer ? 'drawer-' + drawer : '')}>
          <Rail q={query} setQ={search} />
          <Header />
          <main className="work" key={id + '/' + tab}>
            <Suspense
              fallback={
                <div className="fatal">
                  <Spinner>{msgText('workshop.prepare3dInspection')}</Spinner>
                </div>
              }
            >
              <Page />
            </Suspense>
          </main>
          {drawer && <div className="drawerCurtain" onClick={() => setDrawer('')} />}
        </div>
      )}
      {ModalPage && <ModalPage close={close} />}
      {toast && (
        <Toast
          toast={toast}
          reload={() => {
            setToast(null)
            refresh((v) => v + 1)
          }}
          close={() => setToast(null)}
        />
      )}
    </Desk.Provider>
  )
}
function Toast({ toast, reload, close }: { toast: Notification; reload: () => void; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ref.current?.showPopover && !ref.current.matches(':popover-open')) ref.current.showPopover()
  }, [toast])
  return (
    <div popover="manual" ref={ref} role="status" className={'toast ' + toast.type}>
      {toast.type === 'ok' ? <Check size={18} /> : <TriangleAlert size={17} />}
      <span>{$t(toast.text)}</span>
      {toast.type === 'stale' && <Button onClick={reload}>{msgText('workshop.refresh')}</Button>}
      <IconBtn icon={X} label={msgText('workshop.disableNotifications')} onClick={close} />
    </div>
  )
}
export class Failure extends React.Component<React.PropsWithChildren, { err: Error | null }> {
  state: { err: Error | null } = { err: null }
  static getDerivedStateFromError(err: unknown) {
    return { err: err instanceof Error ? err : new Error(String(err)) }
  }
  render() {
    return !this.state.err ? (
      this.props.children
    ) : (
      <section className="fatal">
        <h2>{msgText('workshop.workspaceFailedToLoad')}</h2>
        <p>{$t(this.state.err.message)}</p>
        <Button onClick={() => location.reload()}>{msgText('workshop.refresh')}</Button>
      </section>
    )
  }
}
