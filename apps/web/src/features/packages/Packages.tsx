import { $t, msgText, getLocale } from '@partscope/i18n'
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
import { catalogKey, inventoryKey } from '../../platform/http.ts'
import { inventory, act, metadata, install } from '../../platform/packages.ts'
import './packages.css'

function reason(message: string) {
  if (/failed to fetch|networkerror|load failed/i.test(message))
    return msgText('workshop.unableToConnectToLocalServicePlease')
  if (/HTTP \d+/.test(message)) return msgText('workshop.noDataReturnedFromThisMachineService')
  return message
}
function Cover({ src, title = '' }: { src: string; title?: string }) {
  const [failed, fail] = useState<string>()
  if (!src || failed === src)
    return (
      <span className="mp-no-cover" role="img" aria-label={msgText('workshop.noCoverAvailable')}>
        <ImageOff size={20} />
      </span>
    )
  return <img src={src} alt={$t(title)} loading={title ? 'eager' : 'lazy'} onError={() => fail(src)} />
}
const kinds = {
  workbench: () => msgText('workshop.studioGlb'),
  recipe: () => msgText('workshop.parametricModel'),
  assembly: () => msgText('workshop.assemblySample'),
  glb: () => msgText('workshop.breakdownGlb'),
} as const
const stateName = {
  enabled: () => msgText('workshop.enabled'),
  disabled: () => msgText('workshop.disabled'),
  removed: () => msgText('workshop.alreadyUninstalled'),
} as const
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
  new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
const completed: Record<Action, () => string> = {
  enable: () => msgText('workshop.modelEnabled'),
  disable: () => msgText('workshop.modelDisabled'),
  remove: () => msgText('workshop.modelRemoved'),
  restore: () => msgText('workshop.modelRestored'),
  switch: () => msgText('workshop.versionChanged'),
}
const names: Record<Action, () => string> = {
  enable: () => msgText('atlas.enable'),
  disable: () => msgText('workshop.disable'),
  remove: () => msgText('shell.uninstall'),
  restore: () => msgText('builder.restore'),
  switch: () => msgText('workshop.switchVersion'),
}
const normal = (q: string) =>
  q
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s.\-_/]/g, '')
type PromptTask =
  { action: 'switch'; item: Package; version: string } | { action: 'remove'; item: Package } | { file: File }
type Task = PromptTask | { action: Exclude<Action, 'switch' | 'remove'>; item: Package }
const describe: Record<string, () => string> = {
  cover: () => msgText('workshop.cover'),
  geometry: () => msgText('workshop.mainModel'),
  fit: () => msgText('workshop.pcAssemblyModel'),
  viewer: () => msgText('workshop.componentBreakdownAndInteraction'),
  catalog: () => msgText('workshop.atlasData'),
  sources: () => msgText('builder.source2'),
  assembly: () => msgText('workshop.assemblyParameters'),
  study: () => msgText('workshop.microscopicData'),
}
function Contents({ info }: { info: Manifest }) {
  const registry = new Map(Object.entries(info.entries).map(([key, value]) => [value, describe[key]?.()]))
  return (
    <details className="mp-files">
      <summary>
        <Files size={16} />
        {msgText('workshop.filesInsidePackage')} <span>{info.files.length}</span>
        <ChevronDown size={15} />
      </summary>
      <div>
        {info.files.map((f) => (
          <div key={f.path} title={f.path}>
            <span>
              {$t(
                registry.get(f.path) ||
                  (f.path.startsWith('private/')
                    ? msgText('workshop.localMachineData')
                    : msgText('workshop.resources')),
              )}
            </span>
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
  task: PromptTask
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
      <button className="mp-close" disabled={busy} onClick={cancel} aria-label={msgText('builder.off')}>
        <X size={18} />
      </button>
      <PackageOpen size={28} />
      <h2 id="mp-title">{file ? msgText('workshop.installModelPack') : names[task.action]()}</h2>
      <strong>{$t(file ? task.file.name : task.item.name)}</strong>
      <p id="mp-description">
        {file
          ? msgText('phrases.installationChecksTheFormatAndResourcesAnd', size(task.file.size))
          : task.action === 'remove'
            ? msgText('workshop.removeFromAtlasAndPcBuilderUninstalled')
            : msgText('phrases.switchFromVToVTheAtlas', task.item.version, task.version)}
      </p>
      {problem && <p role="alert">{$t(reason(problem))}</p>}
      <footer>
        <button disabled={busy} onClick={cancel}>
          {msgText('workshop.cancel')}
        </button>
        {file && (
          <button disabled={busy} onClick={() => execute(true)}>
            {msgText('workshop.installOnly')}
          </button>
        )}
        <button
          disabled={busy}
          className={!file && task.action === 'remove' ? 'danger' : 'primary'}
          onClick={() => execute(false)}
        >
          {busy
            ? $t(
                <>
                  <LoaderCircle className="mp-spin" size={16} />
                  {msgText('workshop.processing')}
                </>,
              )
            : file
              ? msgText('workshop.installAndEnable')
              : names[task.action]()}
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
    <aside className="mp-detail" aria-label={msgText('workshop.modelPackDetails')}>
      <div className="mp-hero">
        <span>{$t(byCategory(item.category))}</span>
        <Cover src={cover} title={$t(item.name)} />
        {on && active && (
          <a href={'#' + item.id}>
            {msgText('workshop.openAtlas')} <ArrowUpRight size={14} />
          </a>
        )}
      </div>
      <div className="mp-info">
        <div className="mp-identity">
          <small>{$t(details.data?.brand || item.brand)}</small>
          <span data-state={item.state}>{stateName[item.state]()}</span>
        </div>
        <h2>{$t(details.data?.name || item.name)}</h2>
        <code>{item.id}</code>
        {!active && (
          <p className="mp-preview-version" role="status">
            {msgText('workshop.viewingV')}
            {release.version}，
            {removed ? msgText('workshop.enableDuringRestore') : msgText('workshop.currentVersionStillIs')} v
            {item.version}。
          </p>
        )}
        <div className="mp-actions">
          {removed ? (
            <button className="primary" disabled={busy} onClick={() => ask({ item, action: 'restore' })}>
              <RotateCcw size={15} />
              {msgText('workshop.restoreAndEnable')}
            </button>
          ) : (
            <button disabled={busy} onClick={() => ask({ item, action: on ? 'disable' : 'enable' })}>
              <Power size={15} />
              {on ? msgText('workshop.disable') : msgText('atlas.enable')}
            </button>
          )}
          {!local && (
            <a href={'./api/v1/packages/' + item.id + '/' + release.version + '/download'} download>
              <Download size={15} />
              {msgText('workshop.exportV')}
              {release.version}
            </a>
          )}
          {!removed && (
            <button
              className="mp-remove"
              aria-label={msgText('shell.uninstall')}
              title={msgText('shell.uninstall')}
              disabled={busy}
              onClick={() => ask({ item, action: 'remove' })}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
        <div className="mp-label">
          <History size={16} />
          {msgText('workshop.versionHistory')}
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
              {item.version === v.version && <em>{msgText('workshop.current')}</em>}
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
            {msgText('workshop.switchToV')}
            {release.version}
          </button>
        )}
        <dl>
          {[
            [msgText('workshop.modelType'), kinds[release.adapter]()],
            [msgText('workshop.deliveryAgreement'), 'PartScope / 1'],
            [
              msgText('workshop.distributionScope'),
              local ? msgText('workshop.localOnly') : msgText('workshop.publicVersionAvailable'),
            ],
            [msgText('workshop.installationTime'), formatDate(release.installed)],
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
              {msgText('workshop.cannotReadV')}
              {release.version} {msgText('workshop.theFileList')}
              {$t(reason(details.error.message))}
            </span>
            <button onClick={() => void details.refetch()} disabled={details.isFetching}>
              {msgText('shell.retry')}
            </button>
          </div>
        ) : (
          <p className="mp-manifest-state" role="status">
            <LoaderCircle size={16} className="mp-spin" />
            {msgText('workshop.readingFileList')}
          </p>
        )}
        {(local || details.data?.files.some((f) => f.path.startsWith('private/'))) && (
          <p className="mp-note">
            <Lock size={14} />
            {local
              ? msgText('workshop.sampleIncludesOnboardDataAndIsNot')
              : msgText('workshop.excludeLocalMicroscopesAndRestrictedMaterialsAutomatically')}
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
  const [task, prompt] = useState<PromptTask>()
  const [fresh, setFresh] = useState<{ id: string; version: string }>()
  const items = data?.items || [],
    needle = normal(useDeferredValue(q))
  const views = ['all', 'enabled', 'disabled', 'removed'] as const
  const stats = views.map((name) => ({
    key: name,
    label: name === 'all' ? msgText('workshop.alreadyInstalled') : stateName[name](),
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
        : act(job.item.id, {
            action: job.action,
            revision,
            version: job.action === 'switch' ? job.version : undefined,
          })
    },
    onSuccess: async (res, { job }) => {
      prompt(undefined)
      const summary =
        'file' in job
          ? res.installed
            ? msgText('workshop.stagedVersion', res.installed, res.version)
            : msgText('workshop.versionActive', res.version)
          : completed[job.action]()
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
    if (!file.size) return say(msgText('workshop.thisFileIsEmptyPleaseSelectA'))
    if (!/\.(psmodel|zip)$/i.test(file.name))
      return say(msgText('workshop.pleaseSelectPsmodelOrZipModelPack'))
    ask({ file })
  }
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => say(''), 4300)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    document.title = msgText('shell.modelPackages') + ' · PartScope'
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
        if (e.dataTransfer.files.length > 1) return say(msgText('workshop.pleaseDragInOneModelPackAt'))
        selectFile(e.dataTransfer.files[0])
      }}
    >
      <header>
        <a
          href={back}
          className="mp-back"
          aria-label={msgText('workshop.returnToPartscope')}
          title={msgText('workshop.returnToPartscope')}
        >
          <ArrowLeft size={18} />
          <img src="./mark.svg" alt="" />
          <span>PartScope</span>
        </a>
        <i />
        <h1>{msgText('shell.modelPackages')}</h1>
        <LanguageSwitch />
        <div>
          <HardDrive size={16} />
          {$t(data ? size(total) : '—')}
          <span>{msgText('workshop.thisMachineOccupied')}</span>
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
          {msgText('workshop.installModelPack')}
        </button>
      </header>
      <main data-empty={!current || !!error}>
        <section className="mp-table" aria-label={msgText('workshop.modelPackList')}>
          <div className="mp-toolbar">
            <nav aria-label={msgText('workshop.installationStatus')}>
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
                  aria-label={msgText('workshop.searchModelPack')}
                  placeholder={msgText('workshop.searchModelBrandOrNumber')}
                  onChange={(e) => search(e.target.value)}
                />
                {q && (
                  <button aria-label={msgText('shell.clearSearch')} onClick={clearSearch}>
                    <X size={16} />
                  </button>
                )}
              </div>
              <select
                aria-label={msgText('workshop.hardwareCategories')}
                value={type}
                onChange={(e) => category(e.target.value)}
              >
                <option value="">{msgText('workshop.allCategories')}</option>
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
              {msgText('workshop.hardwareModel')}{' '}
              <small aria-live="polite">{$t(data && !error && msgText('phrases.items', list.length))}</small>
            </span>
            <span>{msgText('workshop.category')}</span>
            <span>{msgText('workshop.currentVersion')}</span>
            <span>{msgText('workshop.size')}</span>
            <span>{msgText('workshop.status')}</span>
          </div>
          <div className="mp-list" ref={listBox} aria-busy={isFetching}>
            {error ? (
              <div className="mp-empty" role="alert">
                <AlertCircle />
                <strong>{msgText('workshop.unableToLoadModelPackTemporarily')}</strong>
                <p>{$t(reason(error.message))}</p>
                <button onClick={() => void refetch()} disabled={isFetching}>
                  {isFetching ? msgText('workshop.retrying') : msgText('shell.retry')}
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
                          {item.scope === 'local' && (
                            <Lock size={12} aria-label={msgText('workshop.onlyLocal')} />
                          )}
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
                      {stateName[item.state]()}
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
                    {msgText('workshop.loadingModelPack')}
                  </>
                ) : q || type ? (
                  <>
                    <Search />
                    <strong>{msgText('workshop.noModelPackMatchesTheCriteria')}</strong>
                    <p>{msgText('workshop.tryOtherModelsBrandsOrCategories')}</p>
                    <button onClick={reset}>{msgText('workshop.clearFilter')}</button>
                  </>
                ) : state === 'all' ? (
                  <>
                    <PackageOpen />
                    <strong>{msgText('workshop.noModelPackInstalled')}</strong>
                    <p>{msgText('workshop.dragInPsmodelOrZipFilesOr')}</p>
                    <button onClick={() => fileInput.current?.click()} disabled={op.isPending}>
                      {msgText('workshop.selectFile')}
                    </button>
                  </>
                ) : (
                  <>
                    <Box />
                    <strong>
                      {msgText('workshop.noneAvailable')}
                      {stateName[state as keyof typeof stateName]()}
                      {msgText('workshop.theModelPack')}
                    </strong>
                    <button onClick={reset}>{msgText('workshop.viewInstalled')}</button>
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
              {msgText('workshop.returnToList')}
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
          {msgText('workshop.releaseToInspectModelPack')}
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
