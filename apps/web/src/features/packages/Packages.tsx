import { $t } from '@partscope/i18n'
import { LanguageSwitch, useLocale } from '@partscope/i18n/react'
import '@partscope/i18n/studio'
import { useState, useEffect, useLayoutEffect, useRef, useDeferredValue } from 'react'
import { useParams } from 'react-router'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  PackageOpen,
  Upload,
  Search,
  Download,
  Power,
  Trash2,
  RotateCcw,
  Check,
  ChevronDown,
  ArrowUpRight,
  Box,
  Lock,
  History,
  X,
  Files,
  HardDrive,
  LoaderCircle,
  ChevronRight,
  AlertCircle,
  ImageOff,
} from 'lucide-react'
import { categories, labels, packageBase } from '@partscope/contract/client'
import type { Package, Action, Manifest } from '@partscope/contract'
import { catalogKey, inventoryKey, inventory, act, metadata, install } from '../../platform/http.ts'
import './packages.css'

function reason(message: string) {
  if (/failed to fetch|networkerror|load failed/i.test(message)) return '无法连接本机服务，请检查连接后重试。'
  if (/HTTP \d+/.test(message)) return '本机服务暂时没有返回数据，请稍后重试。'
  return message
}
function Cover({ src, title = '' }: { src: string; title?: string }) {
  const [failed, fail] = useState<string>()
  if (!src || failed === src)
    return (
      <span className="mp-no-cover" role="img" aria-label={$t('暂无封面')}>
        <ImageOff size={20} />
      </span>
    )
  return <img src={src} alt={$t(title)} loading={title ? 'eager' : 'lazy'} onError={() => fail(src)} />
}
const kinds = { workbench: '工坊 GLB', recipe: '参数化模型', assembly: '装配样品', glb: '分件 GLB' }
const stateName = { enabled: '已启用', disabled: '已停用', removed: '已卸载' }
const byCategory = (category: Package['category']) => labels[categories.indexOf(category)]
const size = (n: number) =>
  n < 1024
    ? n + ' B'
    : n < 1048576
      ? (n / 1024).toFixed(1) + ' KB'
      : n < 1073741824
        ? (n / 1048576).toFixed(1) + ' MB'
        : (n / 1073741824).toFixed(2) + ' GB'
const formatDate = (iso: string) =>
  new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
const names: Record<Action, string> = {
  enable: '启用',
  disable: '停用',
  remove: '卸载',
  restore: '恢复',
  switch: '切换版本',
}
const normal = (q: string) =>
  q
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s.\-_/]/g, '')
type Task = { action: Action; item: Package; version?: string } | { file: File }
const describe: Record<string, string> = {
  cover: '封面',
  geometry: '主模型',
  fit: '装机模型',
  viewer: '分件与交互',
  catalog: '图鉴资料',
  sources: '依据',
  assembly: '装配参数',
  study: '显微资料',
}
function Contents({ info }: { info: Manifest }) {
  const registry = new Map(Object.entries(info.entries).map(([key, value]) => [value, describe[key]]))
  return (
    <details className="mp-files">
      <summary>
        <Files size={16} />
        {$t('包内文件')} <span>{info.files.length}</span>
        <ChevronDown size={15} />
      </summary>
      <div>
        {info.files.map((f) => (
          <div key={f.path} title={f.path}>
            <span>{$t(registry.get(f.path) || (f.path.startsWith('private/') ? '本机资料' : '资源'))}</span>
            <code>{f.path}</code>
            <small>{$t(size(f.bytes))}</small>
          </div>
        ))}
      </div>
    </details>
  )
}
function Modal({
  task,
  execute,
  cancel,
  busy,
  problem,
}: {
  task: Task
  execute: (stage?: boolean) => void
  cancel: () => void
  busy: boolean
  problem?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    const active = document.activeElement
    d.showModal()
    return () => {
      d.close()
      if (active instanceof HTMLElement && active.isConnected) active.focus({ preventScroll: true })
    }
  }, [])
  const file = 'file' in task
  return (
    <dialog
      ref={ref}
      aria-labelledby="mp-title"
      aria-describedby="mp-description"
      aria-busy={busy}
      className="mp-modal"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) cancel()
      }}
    >
      <button className="mp-close" disabled={busy} onClick={cancel} aria-label={$t('关闭')}>
        <X size={18} />
      </button>
      <PackageOpen size={28} />
      <h2 id="mp-title">{$t(file ? '安装模型包' : names[task.action])}</h2>
      <strong>{$t(file ? task.file.name : task.item.name)}</strong>
      <p id="mp-description">
        {$t(
          file
            ? size(task.file.size) + '。安装前会检查格式和资源，保留旧版本。选择“仅安装”可保留当前启用版本。'
            : task.action === 'remove'
              ? '从图鉴和装机台移除，卸载后可在「已卸载」中恢复。所有版本仍保留在本机，工坊记录不受影响。'
              : '将当前版本 v' +
                task.item.version +
                ' 切换到 v' +
                task.version +
                '。图鉴与装机台会同步更新。',
        )}
      </p>
      {problem && <p role="alert">{$t(reason(problem))}</p>}
      <footer>
        <button disabled={busy} onClick={cancel}>
          {$t('取消')}
        </button>
        {file && (
          <button disabled={busy} onClick={() => execute(true)}>
            {$t('仅安装')}
          </button>
        )}
        <button
          disabled={busy}
          className={!file && task.action === 'remove' ? 'danger' : 'primary'}
          onClick={() => execute(false)}
        >
          {$t(
            busy ? (
              <>
                <LoaderCircle className="mp-spin" size={16} />
                {$t('处理中')}
              </>
            ) : file ? (
              '安装并启用'
            ) : (
              names[task.action]
            ),
          )}
        </button>
      </footer>
    </dialog>
  )
}
function Inspector({
  item,
  ask,
  busy,
  fresh,
}: {
  item: Package
  fresh?: string
  ask: (x: Task) => void
  busy: boolean
}) {
  const [selected, choose] = useState(fresh || item.version)
  const release = item.releases.find((v) => v.version === selected) ?? item.releases[0]!
  const on = item.state === 'enabled',
    removed = item.state === 'removed',
    local = item.scope === 'local'
  const details = useQuery({
    queryKey: ['manifest', item.id, release.version],
    queryFn: ({ signal }) => metadata(item.id, release.version, signal),
  })
  const active = release.version === item.version
  const cover = details.data ? packageBase(item.id, release.version) + details.data.entries.cover : item.cover
  return (
    <aside className="mp-detail" aria-label={$t('模型包详情')}>
      <div className="mp-hero">
        <span>{$t(byCategory(item.category))}</span>
        <Cover src={cover} title={$t(item.name)} />
        {on && active && (
          <a href={'#' + item.id}>
            {$t('打开图鉴')} <ArrowUpRight size={14} />
          </a>
        )}
      </div>
      <div className="mp-info">
        <div className="mp-identity">
          <small>{$t(details.data?.brand || item.brand)}</small>
          <span data-state={item.state}>{$t(stateName[item.state])}</span>
        </div>
        <h2>{$t(details.data?.name || item.name)}</h2>
        <code>{item.id}</code>
        {!active && (
          <p className="mp-preview-version" role="status">
            {$t('正在查看 v')}
            {release.version}，{$t(removed ? '恢复时将启用' : '当前版本仍为')} v{item.version}。
          </p>
        )}
        <div className="mp-actions">
          {removed ? (
            <button className="primary" disabled={busy} onClick={() => ask({ item, action: 'restore' })}>
              <RotateCcw size={15} />
              {$t('恢复并启用')}
            </button>
          ) : (
            <button disabled={busy} onClick={() => ask({ item, action: on ? 'disable' : 'enable' })}>
              <Power size={15} />
              {$t(on ? '停用' : '启用')}
            </button>
          )}
          {!local && (
            <a href={'./api/v1/packages/' + item.id + '/' + release.version + '/download'} download>
              <Download size={15} />
              {$t('导出 v')}
              {release.version}
            </a>
          )}
          {!removed && (
            <button
              className="mp-remove"
              aria-label={$t('卸载')}
              title={$t('卸载')}
              disabled={busy}
              onClick={() => ask({ item, action: 'remove' })}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
        <div className="mp-label">
          <History size={16} />
          {$t('版本记录')}
          <small>{item.releases.length}</small>
        </div>
        <div className="mp-versions">
          {item.releases.map((v) => (
            <button
              key={v.version}
              aria-pressed={v.version === release.version}
              disabled={busy}
              onClick={() => choose(v.version)}
            >
              <b>v{v.version}</b>
              {item.version === v.version && <em>{$t('当前')}</em>}
              <span>{$t(size(v.size))}</span>
              {v.version === release.version ? <Check size={15} /> : <i />}
            </button>
          ))}
        </div>
        {!active && !removed && (
          <button
            className="mp-swap"
            disabled={busy}
            onClick={() => ask({ item, action: 'switch', version: release.version })}
          >
            {$t('切换到 v')}
            {release.version}
          </button>
        )}
        <dl>
          {[
            ['模型类型', kinds[release.adapter]],
            ['交付协议', 'PartScope / 1'],
            ['分发范围', local ? '仅限本机' : '公开版可用'],
            ['安装时间', formatDate(release.installed)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{$t(label)}</dt>
              <dd>{$t(value)}</dd>
            </div>
          ))}
        </dl>
        {details.data ? (
          <Contents key={release.version} info={details.data} />
        ) : details.error ? (
          <div className="mp-manifest-state" role="alert">
            <span>
              {$t('无法读取 v')}
              {release.version} {$t('的文件清单。')}
              {$t(reason(details.error.message))}
            </span>
            <button onClick={() => void details.refetch()} disabled={details.isFetching}>
              {$t('重试')}
            </button>
          </div>
        ) : (
          <p className="mp-manifest-state" role="status">
            <LoaderCircle size={16} className="mp-spin" />
            {$t('正在读取文件清单…')}
          </p>
        )}
        {(local || details.data?.files.some((f) => f.path.startsWith('private/'))) && (
          <p className="mp-note">
            <Lock size={14} />
            {$t(local ? '样品含本机资料，未开放公开下载。' : '导出时自动排除本机显微原片和受限素材。')}
          </p>
        )}
      </div>
    </aside>
  )
}

export default function Packages() {
  const locale = useLocale()
  const { selected } = useParams()
  const client = useQueryClient()
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: inventoryKey,
    queryFn: ({ signal }) => inventory(signal),
    staleTime: 0,
  })
  const [q, search] = useState(''),
    [type, category] = useState(''),
    [state, filter] = useState('all'),
    [message, say] = useState('')
  const searchBox = useRef<HTMLInputElement>(null)
  const listBox = useRef<HTMLDivElement>(null)
  const side = useRef<HTMLDivElement>(null)
  const lastRow = useRef<HTMLButtonElement | null>(null)
  const fileInput = useRef<HTMLInputElement>(null),
    [drag, dragging] = useState(false),
    [detail, show] = useState(!!selected)
  const [task, prompt] = useState<Task>()
  const [fresh, setFresh] = useState<{ id: string; version: string }>()
  const items = data?.items || [],
    needle = normal(useDeferredValue(q))
  const views = ['all', 'enabled', 'disabled', 'removed'] as const
  const stats = views.map((name) => ({
    key: name,
    label: name === 'all' ? '已安装' : stateName[name],
    count: items.filter((p) => (name === 'all' ? p.state !== 'removed' : p.state === name)).length,
  }))
  const total = items.reduce((n, p) => n + p.releases.reduce((bytes, v) => bytes + v.size, 0), 0)
  const list = items.filter(
    (p) =>
      (state === 'all' ? p.state !== 'removed' : p.state === state) &&
      (!type || p.category === type) &&
      (!needle || normal(p.brand + p.name + p.id + byCategory(p.category)).includes(needle)),
  )
  const current = list.find((v) => v.id === selected) || list[0]
  const mobileDetail = !!current && current.id === selected && detail
  function clearSearch() {
    search('')
    searchBox.current?.focus()
  }
  function reset() {
    category('')
    filter('all')
    clearSearch()
  }
  function returnToList() {
    show(false)
    requestAnimationFrame(() => {
      const row = lastRow.current?.isConnected
        ? lastRow.current
        : listBox.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')
      row?.focus({ preventScroll: true })
      row?.scrollIntoView({ block: 'nearest' })
    })
  }
  const pick = (id: string) => {
    location.hash = '#packages/' + id
    show(true)
  }
  const op = useMutation({
    mutationFn: async ({ job, stage }: { job: Task; stage?: boolean }) => {
      const revision = data!.revision
      return 'file' in job
        ? install(job.file, revision, !!stage)
        : act(job.item.id, { action: job.action, revision, version: job.version })
    },
    onSuccess: async (res, { job }) => {
      prompt(undefined)
      const summary =
        'file' in job
          ? res.installed
            ? '已安装 v' + res.installed + '，当前仍为 v' + res.version
            : '已安装 v' + res.version
          : '已' + names[job.action]
      setFresh(res.installed ? { id: res.id, version: res.installed } : undefined)
      say(summary + ' · ' + res.id)
      if ('file' in job) {
        category('')
        search('')
      }
      filter(res.state === 'removed' ? 'removed' : 'all')
      await Promise.all([
        client.invalidateQueries({ queryKey: inventoryKey }),
        client.invalidateQueries({ queryKey: catalogKey }),
        client.invalidateQueries({ queryKey: ['revision'] }),
      ])
      location.hash = '#packages/' + res.id
    },
    onError: async (err) => {
      say(reason(err.message))
      await refetch()
    },
  })
  const ask = (job: Task) => {
    op.reset()
    if ('file' in job || job.action === 'remove' || job.action === 'switch') prompt(job)
    else op.mutate({ job })
  }
  function selectFile(file?: File) {
    if (!file || task || op.isPending || !data) return
    if (!file.size) return say('这个文件是空的，请选择完整的模型包。')
    if (!/\.(psmodel|zip)$/i.test(file.name)) return say('请选择 .psmodel 或 ZIP 模型包')
    ask({ file })
  }
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => say(''), 4300)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    document.title = $t('模型包管理') + ' · PartScope'
  }, [locale])
  useEffect(() => {
    if (!selected) show(false)
  }, [selected])
  useLayoutEffect(() => {
    if (side.current) side.current.scrollTop = 0
    if (mobileDetail && matchMedia('(max-width: 840px)').matches)
      side.current?.querySelector<HTMLButtonElement>('.mp-less')?.focus({ preventScroll: true })
  }, [current?.id, mobileDetail])
  useEffect(() => {
    listBox.current?.querySelector('.mp-row[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected, data?.revision, current?.id])
  let from = '#'
  try {
    from = sessionStorage.getItem('ps:return') || '#'
  } catch {
    /* Browser storage disabled */
  }
  const back =
    items.some((p) => p.state === 'enabled' && p.id === from.slice(1).split('/')[0]) ||
    /^#(build|workshop|live)(\/|$)/.test(from)
      ? from
      : '#'
  return (
    <div
      className="mp"
      data-detail={mobileDetail}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || task || e.defaultPrevented) return
        if (mobileDetail && matchMedia('(max-width: 840px)').matches) returnToList()
        else if (e.target === searchBox.current && q) clearSearch()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        if (!task && data && !op.isPending && e.dataTransfer.types.includes('Files')) dragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        dragging(false)
        if (e.dataTransfer.files.length > 1) return say('请一次拖入一个模型包。')
        selectFile(e.dataTransfer.files[0])
      }}
    >
      <header>
        <a href={back} className="mp-back" aria-label={$t('返回 PartScope')} title={$t('返回 PartScope')}>
          <ArrowLeft size={18} />
          <img src="./mark.svg" alt="" />
          <span>PartScope</span>
        </a>
        <i />
        <h1>{$t('模型包管理')}</h1>
        <LanguageSwitch />
        <div>
          <HardDrive size={16} />
          {$t(data ? size(total) : '—')}
          <span>{$t('本机占用')}</span>
        </div>
        <input
          type="file"
          hidden
          accept=".psmodel,.zip"
          ref={fileInput}
          onChange={(e) => {
            selectFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <button
          className="primary"
          disabled={!data || op.isPending}
          onClick={() => fileInput.current?.click()}
        >
          <Upload size={16} />
          {$t('安装模型包')}
        </button>
      </header>
      <main data-empty={!current || !!error}>
        <section className="mp-table" aria-label={$t('模型包列表')}>
          <div className="mp-toolbar">
            <nav aria-label={$t('安装状态')}>
              {stats.map((t) => (
                <button key={t.key} aria-pressed={t.key === state} onClick={() => filter(t.key)}>
                  {$t(t.label)}
                  <small>{$t(data ? t.count : '—')}</small>
                </button>
              ))}
            </nav>
            <div>
              <div className="mp-search">
                <Search size={16} aria-hidden />
                <input
                  ref={searchBox}
                  value={q}
                  aria-label={$t('搜索模型包')}
                  placeholder={$t('搜索型号、品牌或编号')}
                  onChange={(e) => search(e.target.value)}
                />
                {q && (
                  <button aria-label={$t('清空搜索')} onClick={clearSearch}>
                    <X size={16} />
                  </button>
                )}
              </div>
              <select aria-label={$t('硬件品类')} value={type} onChange={(e) => category(e.target.value)}>
                <option value="">{$t('全部品类')}</option>
                {categories.map((t, i) => (
                  <option key={t} value={t}>
                    {$t(labels[i])}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mp-head">
            <span>
              {$t('硬件型号')}{' '}
              <small aria-live="polite">{$t(data && !error && '共 ' + list.length + ' 项')}</small>
            </span>
            <span>{$t('品类')}</span>
            <span>{$t('当前版本')}</span>
            <span>{$t('大小')}</span>
            <span>{$t('状态')}</span>
          </div>
          <div className="mp-list" ref={listBox} aria-busy={isFetching}>
            {error ? (
              <div className="mp-empty" role="alert">
                <AlertCircle />
                <strong>{$t('暂时无法读取模型包')}</strong>
                <p>{$t(reason(error.message))}</p>
                <button onClick={() => void refetch()} disabled={isFetching}>
                  {$t(isFetching ? '正在重试…' : '重试')}
                </button>
              </div>
            ) : (
              list.map((item) => {
                const rel = item.releases.find((r) => r.version === item.version)!
                return (
                  <button
                    className="mp-row"
                    data-id={item.id}
                    key={item.id}
                    aria-current={item.id === current?.id}
                    onClick={(e) => {
                      lastRow.current = e.currentTarget
                      pick(item.id)
                    }}
                  >
                    <span>
                      <Cover src={item.cover} />
                      <span>
                        <small>
                          {$t(item.brand)}
                          {item.scope === 'local' && <Lock size={12} aria-label={$t('仅本机')} />}
                        </small>
                        <strong>{$t(item.name)}</strong>
                        <span className="mp-mobile-version">
                          v{item.version} <span>{$t(size(rel.size))}</span>
                        </span>
                      </span>
                    </span>
                    <span>{$t(byCategory(item.category))}</span>
                    <span>v{item.version}</span>
                    <span>{$t(size(rel.size))}</span>
                    <span data-state={item.state}>
                      {$t(stateName[item.state])}
                      <ChevronRight size={16} />
                    </span>
                  </button>
                )
              })
            )}
            {!error && !list.length && (
              <div className="mp-empty" role="status">
                {!data ? (
                  <>
                    <LoaderCircle className="mp-spin" />
                    {$t('正在读取模型包…')}
                  </>
                ) : q || type ? (
                  <>
                    <Search />
                    <strong>{$t('没有符合条件的模型包')}</strong>
                    <p>{$t('试试其他型号、品牌或品类。')}</p>
                    <button onClick={reset}>{$t('清除筛选')}</button>
                  </>
                ) : state === 'all' ? (
                  <>
                    <PackageOpen />
                    <strong>{$t('还没有安装模型包')}</strong>
                    <p>{$t('拖入 .psmodel 或 ZIP 文件，或选择本机文件。')}</p>
                    <button onClick={() => fileInput.current?.click()} disabled={op.isPending}>
                      {$t('选择文件')}
                    </button>
                  </>
                ) : (
                  <>
                    <Box />
                    <strong>
                      {$t('暂无')}
                      {$t(stateName[state as keyof typeof stateName])}
                      {$t('的模型包')}
                    </strong>
                    <button onClick={reset}>{$t('查看已安装')}</button>
                  </>
                )}
              </div>
            )}
          </div>
        </section>
        {current && !error && (
          <div className="mp-side" ref={side}>
            <button className="mp-less" onClick={returnToList}>
              <ArrowLeft size={15} />
              {$t('返回列表')}
            </button>
            <Inspector
              key={current.id + ':' + current.version + ':' + current.releases.length}
              fresh={fresh?.id === current.id ? fresh.version : undefined}
              item={current}
              ask={ask}
              busy={op.isPending}
            />
          </div>
        )}
      </main>
      {drag && (
        <div className="mp-drop">
          <PackageOpen size={40} />
          {$t('松开以检查模型包')}
        </div>
      )}
      {task && (
        <Modal
          task={task}
          busy={op.isPending}
          cancel={() => prompt(undefined)}
          execute={(stage) => op.mutate({ job: task, stage })}
          problem={op.error?.message}
        />
      )}
      {message && !task && (
        <div role="status" className="mp-flash">
          {$t(message)}
        </div>
      )}
    </div>
  )
}
