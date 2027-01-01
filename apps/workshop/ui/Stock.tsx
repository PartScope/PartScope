import type { StageModel } from '@partscope/renderer/studio/types'
import type { StockPlacement, ProjectStock } from '../engine/project-types.ts'
import type { StockRecord } from '../engine/stock/registry.ts'
type Results = ReturnType<typeof import('../engine/stock/registry.ts').find>
type Row = Results['results'][number] | StockRecord
type Request = (entry: Row | { missing: true; footprint: string; key?: never }) => void
type Visit = (key: string) => void
type Bindings = Pick<ProjectStock, 'locks'> &
  Partial<Pick<ProjectStock, 'count' | 'digest'>> & { entries: StockPlacement[] }
interface Home {
  assets: StockRecord[]
  recent: { job: string; at: string | number }[]
  revision: string
  total: number
}
interface AgentForm {
  assembly?: boolean
  owner?: string
  online?: boolean
  extract?: boolean
  references?: boolean
  prompt: string
  permission: string
  job?: string
  started?: string
}
interface ToolEvent {
  name: string
  success: boolean
  at: string
  error?: string
  footprint?: string
  query?: string
  key?: string
  preview?: string
  code?: string
  found?: number
  size?: number[]
}
interface Job {
  job: string
  at?: string
  status: string
  message?: string
  error?: string
  log?: ToolEvent[]
}
type CatalogRow = Row & { key: string; size: [number, number, number] }
function stored(row: Row): row is CatalogRow {
  return !!row.key && !!row.size
}
import { $t, msgText, getLocale } from '@partscope/i18n'
import { Billing } from './Billing'
import React, { useEffect, useState, useRef } from 'react'
import {
  Bot,
  Boxes,
  Search,
  ZoomIn,
  Cpu,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Check,
  AlertTriangle,
  Link2,
  RefreshCcw,
  Send,
  RotateCcw,
  Download,
  ScanLine,
  LibraryBig,
} from 'lucide-react'
import { Button, IconBtn, DownloadBtn, Spinner, useDesk, SearchBox, Note } from './common'
import { errorMessage, get, post, nfmt, fmt, when, searchKey } from './api'
import { useVisible } from './visibility'
import { mountStage } from '../lib/stage'
const dims = (r: { size?: number[] }) => r?.size?.map((v) => fmt(v, 3)).join(' × ') + ' mm'
const names: Record<string, string> = {
  model_search: '检索',
  model_match: '候选匹配',
  model_preview: '预览',
  model_info: '查阅器件',
  model_add: '加入公共库',
  model_bind: '绑定到项目',
  model_generate: '参数化建模',
  model_download: '下载 STEP',
  model_extract: '提取本机模型',
  model_refresh_index: '刷新 KiCad 目录',
  model_staged: '查看候选',
}
const modeName: Record<string, string> = {
  finished: '已完成',
  running: '正在执行',
  failed: '失败',
  archived: '历史操作',
}
const asset = (r: { key: string }) => '/api/models/asset?key=' + encodeURIComponent(r.key)
const time = (t: string | number) => new Date(t).toLocaleTimeString(getLocale(), { hour12: false })
const nothing = () => (
  <div className="stkBlank">
    <Boxes size={36} />
    <b>{msgText('workshop.noComponentSelected')}</b>
  </div>
)
function Package({ row }: { row: CatalogRow }) {
  const visible = useVisible()
  const el = useRef<HTMLDivElement>(null),
    stage = useRef<ReturnType<typeof mountStage> | null>(null)
  const [image, picture] = useState(''),
    [mode, setMode] = useState('model'),
    [error, fail] = useState('')
  const { notify } = useDesk()
  useEffect(() => {
    if (!visible || mode !== 'model' || !row?.key || !el.current) return
    let active = true
    const [width, height, depth] = row.size
    const doc: StageModel = {
      id: 'stock-part',
      sku: row.key,
      dimensions: { width, height, depth },
      components: [
        {
          id: 'body',
          label: row.footprint,
          size: row.size,
          center: [width / 2, height / 2, 0],
          hotspot: false,
          explode: [0, 0, 0],
        },
      ],
    }
    try {
      stage.current = mountStage(el.current, asset(row), doc, (o) => {
        if (active && o.error) fail(o.error)
      })
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      fail(e.message)
    }
    return () => {
      active = false
      stage.current?.close()
      stage.current = null
    }
  }, [row?.key, visible, mode])
  useEffect(() => {
    if (mode === 'sheet' && !image)
      post<{ image: string }>('models/tool/model_preview', { key: row.key, view: 'sheet' })
        .then((r) => picture(r.image))
        .catch((e: unknown) => {
          notify(errorMessage(e), 'error')
          setMode('model')
        })
  }, [mode])
  return (
    <figure className="stkRender">
      <div className="stkScene" style={{ visibility: mode === 'model' ? 'visible' : 'hidden' }} ref={el} />
      {mode === 'sheet' ? (
        image ? (
          <img src={image} alt={msgText('workshop.inFourViews', row.footprint)} />
        ) : (
          <Spinner>{msgText('workshop.generatingFourView')}</Spinner>
        )
      ) : error ? (
        <p>{$t(error)}</p>
      ) : null}
      <div>
        <button aria-pressed={mode === 'model'} onClick={() => setMode('model')}>
          3D
        </button>
        <button aria-pressed={mode === 'sheet'} onClick={() => setMode('sheet')}>
          {msgText('workshop.fourViews')}
        </button>
      </div>
      {mode === 'model' && (
        <button
          className="stkReset"
          title={msgText('workshop.resetView2')}
          onClick={() => stage.current?.act('view', 'angle')}
        >
          <RotateCcw size={15} />
        </button>
      )}
    </figure>
  )
}
function Explainer({ row, request, refs }: { row?: Row | null; request: Request; refs: StockPlacement[] }) {
  const { go } = useDesk()
  if (!row) return nothing()
  return (
    <aside className="stkInfo">
      {stored(row) ? (
        <Package key={row.key} row={row} />
      ) : (
        <div className="stkPending">
          <Download size={29} />
          <strong>{msgText('workshop.kicadUpstreamCandidate')}</strong>
          <p>{msgText('workshop.afterTheAgentDownloadsTheStepFile')}</p>
        </div>
      )}
      <div className="stkMeta">
        <h3>{$t(row.title || row.footprint)}</h3>
        <code>{$t(row.key || row.footprint)}</code>
        <dl>
          <dt>{msgText('workshop.source')}</dt>
          <dd>
            {row.source === 'kicad' || ('candidate' in row && row.candidate)
              ? $t('KiCad')
              : msgText('workshop.studio2')}{' '}
            · {row.origin?.toUpperCase() || 'STEP'}
          </dd>
          {row.size && (
            <>
              <dt>{msgText('shell.dimensions')}</dt>
              <dd>{$t(dims(row))}</dd>
            </>
          )}
          {!!row.pins && (
            <>
              <dt>{msgText('atlas.contacts')}</dt>
              <dd>
                {$t(row.pins)} {msgText('builder.positions')}
                {row.pitch ? msgText('workshop.mmPitch2', row.pitch) : $t('')}
              </dd>
            </>
          )}
          {row.mount && (
            <>
              <dt>{msgText('shell.install')}</dt>
              <dd>{row.mount.toUpperCase()}</dd>
            </>
          )}
          {row.license && (
            <>
              <dt>{msgText('workshop.license')}</dt>
              <dd>{$t(row.license)}</dd>
            </>
          )}
          {!!refs?.length && (
            <>
              <dt>{msgText('workshop.thisProject')}</dt>
              <dd>
                {refs.length} {msgText('builder.locations')}
              </dd>
            </>
          )}
        </dl>
        <div className="actions wrap">
          <Button icon={Bot} kind="primary" onClick={() => request(row)}>
            {row.key
              ? msgText('workshop.pleaseAgentVerify')
              : msgText('workshop.submitToAgentForPreviewAndPublish')}
          </Button>
          {stored(row) && (
            <DownloadBtn name={row.key + '.glb'} url={asset(row)}>
              GLB
            </DownloadBtn>
          )}
        </div>
        {!!refs?.length && (
          <div className="stkRefs">
            {Array.from(new Set(refs.map((r) => r.owner))).map((id) => (
              <button
                key={id}
                onClick={() => go('model', id)}
                title={msgText('workshop.viewModelsInCheckIn')}
              >
                {id}
                <ArrowRight size={12} />
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  )
}
function Catalog({
  bindings,
  request,
  focus,
}: {
  bindings: Bindings
  request: Request
  focus: StockRecord | null
}) {
  const { notify } = useDesk()
  const [query, search] = useState(focus?.footprint || ''),
    [origin, source] = useState(focus ? 'library' : 'all'),
    [mount, filter] = useState(''),
    [page, paginate] = useState(1)
  const [data, results] = useState<Results | null>(null),
    [row, select] = useState<Row | null | undefined>(focus)
  const [busy, pending] = useState(false)
  const inspector = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let alive = true
    const timer = setTimeout(
      () => {
        pending(true)
        post<Results>('models/search', { q: query, origin, mount: mount || undefined, page, limit: 30 })
          .then((r) => {
            if (!alive) return
            results(r)
            select(
              (last) =>
                r.results.find(
                  (c) =>
                    last && (last.key || ('candidate' in last && last.candidate)) === (c.key || c.candidate),
                ) || r.results[0],
            )
          })
          .catch((e: unknown) => notify(errorMessage(e), 'error'))
          .finally(() => {
            if (alive) pending(false)
          })
      },
      query ? 215 : 0,
    )
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [query, page, origin, mount])
  return (
    <section className="stockPane stkBrowse">
      <div className="stkSearch">
        <div className="stkFilters">
          <SearchBox
            value={query}
            onChange={(v) => {
              search(v)
              paginate(1)
            }}
            placeholder={msgText('workshop.packageNamePartNumberDimensionsOrCategory')}
          />
          <select
            value={origin}
            onChange={(e) => {
              source(e.target.value)
              paginate(1)
            }}
            aria-label={msgText('workshop.range')}
          >
            <option value="all">{msgText('workshop.allSources')}</option>
            <option value="library">{msgText('workshop.published2')}</option>
            <option value="kicad">{msgText('workshop.kicadIndex')}</option>
            <option value="local">{msgText('workshop.selfBuiltModel')}</option>
          </select>
          <select
            value={mount}
            onChange={(e) => {
              filter(e.target.value)
              paginate(1)
            }}
            aria-label={msgText('workshop.installationMethod')}
          >
            <option value="">{msgText('workshop.installationMethod')}</option>
            <option value="smd">SMT</option>
            <option value="tht">{msgText('workshop.plugin')}</option>
          </select>
        </div>
        <div className="stkList" key={page + '-' + query} aria-busy={busy}>
          {data?.results.map((v) => (
            <button
              key={v.key || v.candidate}
              aria-pressed={row === v}
              onClick={() => {
                select(v)
                if (innerWidth < 850) inspector.current?.scrollIntoView({ block: 'nearest' })
              }}
            >
              <span className={'stkTag' + (v.key ? ' resident' : '')}>
                {v.key ? msgText('workshop.inLibrary') : $t('KiCad')}
              </span>
              <span>
                <b>{$t(v.footprint)}</b>
                <small>
                  {$t(v.key ? v.title : v.category)} {v.pins ? msgText('workshop.positions', v.pins) : $t('')}
                </small>
              </span>
              <ChevronRight size={15} />
            </button>
          ))}
          {data && !data.total && (
            <div className="stkBlank">
              <Search />
              <strong>{msgText('workshop.noMatchingResultsInTheLibrary')}</strong>
              <Button icon={Bot} onClick={() => request({ missing: true, footprint: query })}>
                {msgText('workshop.letAgentSearchOrModel')}
              </Button>
            </div>
          )}
        </div>
        <div className="stkPage">
          <span>
            {busy ? msgText('workshop.querying') : msgText('workshop.results', nfmt(data?.total || 0))}
          </span>
          <IconBtn
            icon={ChevronLeft}
            label={msgText('workshop.previousPage')}
            disabled={page === 1 || busy}
            onClick={() => paginate(page - 1)}
          />
          <b>{$t(page)}</b>
          <IconBtn
            icon={ChevronRight}
            label={msgText('workshop.nextPage')}
            disabled={!data?.hasMore || busy}
            onClick={() => paginate(page + 1)}
          />
        </div>
      </div>
      <div ref={inspector} className="stkFocus">
        <Explainer row={row} request={request} refs={bindings.entries.filter((o) => o.key === row?.key)} />
      </div>
    </section>
  )
}
function Locks({ bindings, visit }: { bindings: Bindings; visit: Visit }) {
  const { doc, go } = useDesk()
  const [pick, select] = useState(''),
    [q, find] = useState('')
  const rows = bindings.entries.filter(
    (r) =>
      (!pick || r.key === pick) && searchKey([r.owner, r.instance, r.key].join(' ')).includes(searchKey(q)),
  )
  if (!bindings.entries.length)
    return (
      <div className="stkBlank">
        <Link2 size={31} />
        <b>{msgText('workshop.thisProjectHasNotYetAssembledCommon')}</b>
        <Button onClick={() => go('bom')}>{msgText('workshop.viewPartList')}</Button>
      </div>
    )
  return (
    <section className="stockPane stkLocks">
      <div className="stkLockHead">
        <SearchBox
          value={q}
          onChange={find}
          placeholder={msgText('workshop.positionInstanceNumberModelVersion')}
        />
        <select
          value={pick}
          aria-label={msgText('workshop.filterByModelVersion')}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">
            {msgText('shell.all')} {bindings.locks.length} {msgText('workshop.thisVersion')}
          </option>
          {bindings.locks.map((m) => (
            <option key={m.key} value={m.key}>
              {$t(m.key)}
            </option>
          ))}
        </select>
        <span>
          {$t(nfmt(rows.length))} {msgText('workshop.placeMm')}
        </span>
      </div>
      <div className="stkTable">
        <table>
          <thead>
            <tr>
              <th>{msgText('workshop.belongsToComponent')}</th>
              <th>{msgText('workshop.instance')}</th>
              <th>{msgText('workshop.lockVersion')}</th>
              <th>{msgText('workshop.installationSurface')}</th>
              <th>X</th>
              <th>Y</th>
              <th>Z</th>
              <th>{msgText('workshop.angle2')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.instance} title={$t(x.note)}>
                <td>
                  <button onClick={() => go('bom', x.owner)}>{$t(x.owner)}</button>
                </td>
                <td>{$t(x.instance)}</td>
                <td>
                  <button onClick={() => visit(x.key)}>{$t(x.key)}</button>
                </td>
                <td>{x.side === 'back' ? msgText('atlas.rear2') : msgText('workshop.positive')}</td>
                {[x.x, x.y, x.z].map((a, i) => (
                  <td key={i}>{$t(fmt(a, 3))}</td>
                ))}
                <td>{$t(fmt(x.angle))}°</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="stkFoot">
        {doc.model?.stock && doc.model.stock.digest === bindings.digest ? (
          <>
            <Check size={15} />
            {msgText('workshop.alreadyConductedRandomSampleInspection')} {$t(nfmt(doc.model.stock.samples))}{' '}
            {msgText('workshop.oneVertexModelCheckedInAndVersion')}
          </>
        ) : (
          <>{msgText('workshop.assemblyListHasBeenUpdatedWaitingFor')}</>
        )}
      </div>
    </section>
  )
}
const samples: [string, string][] = [
  ['复用 0402', '查询已入库的 0402 电容，打开四视图，核对实体外形和本地版本。'],
  [
    '查找排针',
    '检索双排 2×6、间距 2.00 mm 的直立插件排针，使用无护框版本。先查公共库，缺少时下载 KiCad STEP，检查四视图和许可后再加库。',
  ],
  [
    '自建缺针件',
    '查找一排 7 位、2.54 mm 间距、缺 2 和 6 脚、白色、针宽 0.62 mm、板上高 8.46 mm、板下 3 mm 的直立排针。找不到时按这些参数建模，预览核对后加库。',
  ],
]
function Steps({ item, visit }: { item: Job | null; visit: Visit }) {
  const logs = item?.log || []
  if (!item)
    return (
      <div className="stkBlank">
        <ScanLine />
        <strong>{msgText('workshop.noExecutionRecords')}</strong>
        <p>{msgText('workshop.afterExecutionYouCanViewTheSearch')}</p>
      </div>
    )
  const hero = logs.findLast((a) => a.preview),
    added = logs.findLast((a) => a.success && a.name === 'model_add')
  return (
    <>
      {hero && (
        <a
          className="stkProof"
          href={'/api/models/proof/' + item.job + '?key=' + hero.preview}
          target="_blank"
          rel="noreferrer"
        >
          <img
            src={'/api/models/proof/' + item.job + '?key=' + hero.preview}
            alt={msgText('workshop.verifiedByTheAgent', hero.footprint || '')}
          />
          <ZoomIn size={15} />
        </a>
      )}
      {added?.key && (
        <button className="stkAdded" onClick={() => added.key && visit(added.key)}>
          <Check size={16} />
          <span>{$t(added.key)}</span>
          <ArrowRight size={15} />
        </button>
      )}
      <ol className="stkSteps">
        {logs.map((r, i) => (
          <li className={r.success ? '' : 'stkFail'} key={i}>
            {r.success ? <Check size={14} /> : <AlertTriangle size={14} />}
            <b>{$t(names[r.name] || r.name)}</b>
            <time>{$t(time(r.at))}</time>
            <span>
              {$t(r.error || r.footprint || r.query || r.key || r.code || '')}
              {r.found != null ? msgText('workshop.items3', r.found) : $t('')}
              {$t(r.size ? ' · ' + dims(r) : '')}
            </span>
          </li>
        ))}
      </ol>
      {item.status === 'running' && <Spinner>{msgText('workshop.agentIsExecuting')}</Spinner>}
      {item.error && <Note type="error">{$t(item.error)}</Note>}
      {item.message && (
        <div className="stkResult">
          {item.message.split('\n').map((s, i) => {
            if (/^\s*\|[\s:|-]+\|\s*$/.test(s) || !s.trim()) return null
            const clean = (t: string) =>
              t.replaceAll('**', '').replaceAll(String.fromCharCode(96), '').replace(/^#+ /, '')
            if (s.trim().startsWith('|'))
              return (
                <div className="stkKv" key={i}>
                  {s
                    .trim()
                    .slice(1, -1)
                    .split('|')
                    .map((v, j) => (
                      <span key={j}>{$t(clean(v.trim()))}</span>
                    ))}
                </div>
              )
            return s.startsWith('#') ? <h4 key={i}>{$t(clean(s))}</h4> : <p key={i}>{$t(clean(s))}</p>
          })}
        </div>
      )}
    </>
  )
}
function Agent({
  request,
  change,
  home,
  visit,
  refresh,
}: {
  request: AgentForm
  change: (patch: Partial<AgentForm>) => void
  home: Home
  visit: Visit
  refresh: () => void
}) {
  const { doc, base, notify, reload, snap } = useDesk()
  const assembling = request.assembly === true
  const visible = useVisible()
  const { job, owner = '', permission = 'add', online = true, extract = false, prompt = '' } = request
  const [status, show] = useState<Job | null>(null),
    [starting, setStarting] = useState(false)
  const running = starting || status?.status === 'running'
  const panel = useRef<HTMLElement>(null)
  const parts = doc.bom.parts.filter((q) => q.physical)
  const picked = parts.find((q) => q.id === owner)
  useEffect(() => {
    if (!job || !visible) return
    let disposed = false,
      timer: ReturnType<typeof setTimeout> | undefined,
      live = false
    const ctl = new AbortController()
    const watch = async () => {
      try {
        const state = await get<Job>('models/jobs/' + job, ctl.signal)
        if (disposed) return
        show(state)
        if (state.status === 'running') {
          live = true
          timer = setTimeout(watch, 1100)
        } else if (live || (state.status === 'finished' && request.started === job)) {
          if (
            state.log?.some(
              (s) =>
                s.success &&
                [
                  'model_bind',
                  'model_assembly_acquire',
                  'model_assembly_submit',
                  'model_assembly_rescan',
                  'model_assembly_lock',
                ].includes(s.name),
            )
          )
            reload()
          refresh()
        }
      } catch (caughtReason) {
        const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
        if (!disposed) notify(e.message, 'error')
      }
    }
    watch()
    return () => {
      disposed = true
      ctl.abort()
      clearTimeout(timer)
    }
  }, [job, visible])
  async function start(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!prompt.trim() || running || (permission === 'bind' && !picked)) return
    setStarting(true)
    try {
      const result = await post<Job>('models/agent', {
        prompt,
        project: owner || assembling ? doc.id : undefined,
        owner: owner || undefined,
        bind: permission === 'bind',
        online,
        assemble: assembling,
        recipeRev: assembling ? snap.rev : undefined,
        references: assembling && !!request.references,
        write: permission !== 'read',
        add: ['add', 'bind'].includes(permission),
        extract: !!(owner && extract && permission !== 'read'),
      })
      show(result)
      change({ job: result.job, started: result.job })
      refresh()
      if (innerWidth < 850) panel.current?.scrollIntoView({ block: 'nearest' })
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      notify(e.message, 'error')
    } finally {
      setStarting(false)
    }
  }
  const jobs = home.recent.filter((v) => v.job !== job)
  if (job) jobs.unshift(home.recent.find((v) => v.job === job) || { job, at: status?.at || Date.now() })
  return (
    <section className="stockPane stkAgent">
      <form onSubmit={start}>
        <header>
          <Bot size={21} />
          <h2>{assembling ? msgText('workshop.physicalAssemblyTask') : msgText('workshop.componentTask')}</h2>
          <span>{$t(base.requested)}</span>
        </header>
        <p>
          {assembling
            ? msgText('workshop.useOnlyTheCurrentProjectFirstCollect')
            : msgText('workshop.describeTheRequiredPackageAndStructureAgent')}
        </p>
        <Billing probe />
        <label>
          {msgText('workshop.appliedTo')}
          <select
            aria-label={msgText('workshop.taskComponents')}
            value={assembling ? '@assembly' : owner}
            onChange={(e) => {
              const a = e.target.value === '@assembly'
              change({
                owner: a ? '' : e.target.value,
                assembly: a,
                extract: false,
                references: false,
                ...(a || (!e.target.value && permission === 'bind') ? { permission: 'read' } : {}),
              })
            }}
          >
            <option value="">{msgText('workshop.crossProjectSharedLibrary')}</option>
            {!doc.sandbox && (
              <option value="@assembly">
                {msgText('workshop.physicalAssembly2')} {$t(doc.identity.name)} · r{$t(snap.rev)}
              </option>
            )}
            {parts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id}　{$t(p.name)}
              </option>
            ))}
          </select>
        </label>
        {picked && (
          <div className="stkPicked">
            <Cpu size={16} />
            <b>{$t(picked.name)}</b> {$t([picked.w, picked.h, picked.d].map((v) => fmt(v)).join(' × '))} mm
          </div>
        )}
        <label>
          {msgText('workshop.taskDescription')}
          <textarea
            value={prompt}
            maxLength={2200}
            required
            rows={5}
            placeholder={msgText('workshop.forExampleSearchFor26Vertical')}
            onChange={(e) => change({ prompt: e.target.value })}
          />
        </label>
        {assembling ? (
          <div className="stkChips">
            <button
              type="button"
              onClick={() =>
                change({
                  permission: 'read',
                  prompt:
                    '核对本修订的取证、装配锁、实物点位、触点数与保留偏差。请给出能由工具复现的检查结果。',
                })
              }
            >
              {msgText('workshop.reviewModelAndInterface')}
            </button>
            <button
              type="button"
              onClick={() =>
                change({
                  prompt:
                    '检查当前工单。缺件先检索并预览，再按授权范围处理。重新匹配后如只有一个精确解就锁定并生成实时装配预览，逐视图复核。',
                })
              }
            >
              {msgText('workshop.checkAndAssemble')}
            </button>
          </div>
        ) : (
          <div className="stkChips">
            {samples.map(([title, prompt], i) => (
              <button
                type="button"
                key={i}
                onClick={() => change({ prompt, permission: i ? 'add' : 'read', owner: '', extract: false })}
              >
                {$t(title)}
              </button>
            ))}
          </div>
        )}
        <label>
          {msgText('workshop.allowOperation')}
          <select
            aria-label={msgText('workshop.operationRange')}
            value={permission}
            onChange={(e) => change({ permission: e.target.value })}
          >
            <option value="read">{msgText('workshop.searchAndPreview')}</option>
            <option value="draft">
              {assembling
                ? msgText('workshop.allowSubmissionListLockAndPreview')
                : msgText('workshop.downloadModelingAndPreview')}
            </option>
            <option value="add">
              {assembling
                ? msgText('workshop.allowAssemblyAndReviewBeforePublishing')
                : msgText('workshop.verifyThenAllowPublish')}
            </option>
            {picked && (
              <option value="bind">
                {msgText('workshop.allowAddingToLibraryAndBindingTo')} {picked.id}
              </option>
            )}
          </select>
        </label>
        {assembling && (
          <label className="stkOption">
            <input
              type="checkbox"
              checked={!!request.references}
              onChange={(e) => change({ references: e.target.checked })}
            />
            {msgText('workshop.allowReadingThePubliclyAvailablePhysicalOriginal')}
          </label>
        )}
        {permission !== 'read' && (
          <label className="stkOption">
            <input type="checkbox" checked={online} onChange={(e) => change({ online: e.target.checked })} />
            {assembling
              ? msgText('workshop.allowAccessToPublicSchematicsOriginalParts')
              : msgText('workshop.allowObtainingStepFilesFromKicadOfficial')}
          </label>
        )}
        {permission !== 'read' && !!owner && doc.model && (
          <label className="stkOption">
            <input
              type="checkbox"
              checked={extract}
              onChange={(e) => change({ extract: e.target.checked })}
            />
            {msgText('workshop.allowExtractingSpecifiedComponentsFromCheckedIn')}
          </label>
        )}
        <footer>
          <small>{msgText('workshop.eachIndependentSessionTaskTextSelectedComponent')}</small>
          <Button icon={Send} kind="primary" type="submit" disabled={running || !prompt.trim()}>
            {running ? msgText('workshop.running') : msgText('workshop.executeTask')}
          </Button>
        </footer>
      </form>
      <aside ref={panel} className="stkActivity">
        <header>
          <h3>{msgText('workshop.toolLog')}</h3>
          {job && (
            <select
              value={job}
              aria-label={msgText('workshop.viewDeviceTask')}
              onChange={(e) => change({ job: e.target.value })}
            >
              {jobs.map((v) => (
                <option key={v.job} value={v.job}>
                  {$t(when(v.at))} · {$t(v.job.slice(-5))}
                </option>
              ))}
            </select>
          )}
          {status && <span className={'stkState ' + status.status}>{$t(modeName[status.status])}</span>}
        </header>
        <div className="stkLog" aria-live="polite">
          <Steps item={status} visit={visit} />
        </div>
      </aside>
    </section>
  )
}
export default function Stock() {
  const { doc, target, notify, go } = useDesk()
  const [tab, set] = useState('agent'),
    [focus, open] = useState<StockRecord | null>(null)
  const [task, save] = useState<AgentForm>(
    target === 'assembly'
      ? {
          assembly: true,
          permission: 'read',
          prompt: '复核装配版本与资料。对照实物点位、接口量规与锁定的公共件，标明证据缺口。',
        }
      : {
          owner: target,
          permission: target ? 'read' : 'add',
          prompt: target
            ? '为 ' + target + ' 查找安装方向、外形和尺寸匹配的公共件，核对当前库中的版本并预览。'
            : '',
        },
  )
  const change = (args: Partial<AgentForm>) => save((s) => ({ ...s, ...args }))
  const [home, read] = useState<Home>(),
    [bindings, update] = useState<Bindings>(),
    [err, error] = useState('')
  const refresh = () =>
    Promise.all([get<Home>('models/home'), get<Bindings>('models/bindings/' + doc.id)])
      .then(([r, b]) => {
        read(r)
        update(b)
        error('')
        const latest = r.recent[0]
        if (latest) save((s) => ({ ...s, job: s.job || latest.job }))
      })
      .catch((e: unknown) => error(errorMessage(e)))
  useEffect(() => {
    refresh()
  }, [doc.stock?.digest])
  const visit = async (key: string) => {
    let row = home?.assets.find((v) => v.key === key)
    if (!row)
      try {
        const m = await get<Home>('models/home')
        read(m)
        row = m.assets.find((v) => v.key === key)
      } catch (caughtReason) {
        const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
        notify(e.message, 'error')
      }
    if (!row) {
      notify('公共库暂未找到该版本', 'error')
      return
    }
    open(row)
    set('catalog')
  }
  const assign = (row: Parameters<Request>[0]) => {
    change({
      permission: row.key ? 'read' : 'add',
      prompt: row.key
        ? '核对 ' + row.key + ' 的型号适用范围、外形尺寸和安装方向，打开四视图。'
        : 'missing' in row
          ? '检索 ' + row.footprint + '，找不到时请报告所需的封装参数。'
          : '查找 ' +
            row.footprint +
            '。先检查公共库，再从 KiCad 获取 STEP，核实四视图、尺寸、针位和授权后加库。',
    })
    set('agent')
  }
  return (
    <section className="stock">
      <div className="stkTitle">
        <LibraryBig size={24} />
        <h1>{msgText('workshop.commonComponentLibrary')}</h1>
        {home && (
          <span title={$t('KiCad ' + home.revision)}>
            {msgText('workshop.published2')} {$t(nfmt(home.assets.length))}{' '}
            {msgText('workshop.itemKicadIndex')} {$t(nfmt(home.total))}
          </span>
        )}
        <button onClick={() => (target === 'assembly' ? go('model', 'proof') : go('bom', target))}>
          <ChevronLeft size={14} />
          {target === 'assembly'
            ? msgText('workshop.returnToPhysicalAssembly')
            : msgText('workshop.returnToParts')}
        </button>
      </div>
      <nav className="stockNav">
        {(
          [
            ['agent', msgText('workshop.componentAgent')],
            ['catalog', msgText('workshop.modelSearch')],
            ['locks', msgText('workshop.projectAssembly')],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            aria-pressed={tab === id}
            onClick={() => {
              open(null)
              set(id)
            }}
          >
            {$t(label)}
            {id === 'locks' && !!bindings?.count && <small>{$t(nfmt(bindings.count))}</small>}
          </button>
        ))}
        <IconBtn label={msgText('workshop.refreshComponentLibrary')} icon={RefreshCcw} onClick={refresh} />
      </nav>
      {err ? (
        <Note type="error">{$t(err)}</Note>
      ) : !home || !bindings ? (
        <Spinner />
      ) : tab === 'locks' ? (
        <Locks bindings={bindings} visit={visit} />
      ) : tab === 'catalog' ? (
        <Catalog bindings={bindings} request={assign} focus={focus} />
      ) : (
        <Agent request={task} change={change} home={home} refresh={refresh} visit={visit} />
      )}
    </section>
  )
}
