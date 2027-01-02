import type { AtlasBrowser } from '../features/atlas/SiliconAtlas.tsx'
import type { IndexedProduct } from '../platform/products.ts'
import { ModelList } from './ModelList.tsx'
import { compareSheet } from '@partscope/fit/catalog-fields'
import { $t, msgText } from '@partscope/i18n'
import React, { useEffect, useRef, useState } from 'react'
import { Community } from './Community.tsx'
import { AskForModel, FeedbackButton } from '../shared/Feedback.tsx'
import {
  CodeXml,
  Search,
  X,
  Check,
  Plus,
  Heart,
  Columns2,
  ArrowUpRight,
  Trash2,
  ChevronRight,
  ArrowLeft,
  Calculator,
  LayoutGrid,
  MonitorDown,
  CircleHelp,
  Microchip,
  PackageOpen,
  MousePointer2,
  MessageSquarePlus,
  UsersRound,
  Keyboard,
  Rotate3D,
  ListFilter,
} from 'lucide-react'
import { browseButtons } from '../shared/navigation.ts'
import { usePager } from '../shared/usePager.ts'
import { PairLens } from '../features/atlas/PairLens.tsx'
import SiliconAtlas from '../features/atlas/SiliconAtlas.tsx'
import products, { byId, match, cats } from '../platform/data.ts'
import OfflineModels from '../platform/OfflineModels.tsx'
import { IconBtn } from '../features/atlas/Stage.tsx'

const titles = {
  pair: () => msgText('shell.compareComponents'),
  atlas: () => msgText('shell.componentMap'),
  catalog: () => msgText('shell.allModels'),
  search: () => msgText('shell.searchHardware'),
  favorites: () => msgText('shell.favorites'),
  compare: () => msgText('shell.compare'),
  filter: () => msgText('shell.filterModels'),
  apps: () => msgText('shell.tools'),
  help: () => msgText('shell.help'),
  install: () => msgText('shell.installApp'),
  open: () => msgText('shell.openSourceCommunity'),
  more: () => msgText('shell.more'),
  add: () => msgText('shell.chooseAModelToCompare'),
  share: () => msgText('shell.shareLink'),
}
export type DialogName = keyof typeof titles | ''
interface DialogProps extends Omit<AtlasBrowser, 'setModal' | 'select'> {
  modal: keyof typeof titles
  setModal: (modal: DialogName) => void
  select: (item: IndexedProduct, filter?: string[] | null, part?: number, n?: number) => void
  compare: string[]
  favorite: string[]
  installApps: string[]
  compareType: number
  setCompareType: (type: number) => void
  toggleCompare: (id: string) => void
  toggleFav: (id: string) => void
  notify: (message: string) => void
  apps: (names: string[]) => void
  install: () => void
  manage: (() => void) | null
  mate?: string
}
const tools = [
  {
    name: () => msgText('shell.memoryLatencyCalculator'),
    desc: () => msgText('shell.estimateCasLatencyFromDataRateAnd'),
    id: 'latency',
    icon: <Calculator />,
  },
  {
    name: () => msgText('shell.pcieBandwidthCalculator'),
    desc: () => msgText('shell.compareTheoreticalOneWayBandwidthByGeneration'),
    id: 'bandwidth',
    icon: <Microchip />,
  },
]
function Calc({ id }: { id: string }) {
  const [rate, setRate] = useState('6000'),
    [cl, setCl] = useState('30'),
    [gen, setGen] = useState(5),
    [lanes, setLanes] = useState(16)
  const ram = id === 'latency',
    value = ram ? (Number(cl) * 2000) / Number(rate) : (2 ** gen * lanes * 128) / 130 / 8
  return (
    <section className="calc">
      {ram ? (
        <>
          <label>
            {msgText('shell.dataRateMtS')}
            <input type="number" min="1" value={rate} onChange={(e) => setRate(e.target.value)} />
          </label>
          <label>
            {msgText('shell.casLatencyCl')}
            <input type="number" min="1" value={cl} onChange={(e) => setCl(e.target.value)} />
          </label>
        </>
      ) : (
        <>
          <label>
            {msgText('shell.pcieGeneration')}
            <select value={gen} onChange={(e) => setGen(Number(e.target.value))}>
              {[3, 4, 5].map((i) => (
                <option key={i} value={i}>
                  PCIe {i}.0
                </option>
              ))}
            </select>
          </label>
          <label>
            {msgText('shell.lanes')}
            <select value={lanes} onChange={(e) => setLanes(Number(e.target.value))}>
              {[1, 2, 4, 8, 16].map((i) => (
                <option key={i} value={i}>
                  ×{i}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <output>
        {!Number.isFinite(value) || value <= 0
          ? msgText('shell.enterAPositiveNumber')
          : $t(value.toFixed(2) + (ram ? ' ns' : ' GB/s'))}
      </output>
      <p>
        {ram
          ? msgText('shell.casLatency2000ClDataRateActual')
          : msgText('shell.assumes128b130bEncodingBeforeProtocolOverhead')}
      </p>
    </section>
  )
}
export default function Dialogs(props: DialogProps) {
  const {
    modal,
    setModal,
    p,
    select,
    toggleFav,
    favorite,
    toggleCompare,
    compare,
    installApps,
    apps,
    install,
    asset,
  } = props
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null),
    results = useRef<HTMLDivElement>(null)
  const columns = usePager(modal + props.compareType + compare.join(','), true)
  const [q, search] = useState(''),
    [filters, filter] = useState<Record<string, string>>({}),
    [diff, differences] = useState(false),
    [tool, openTool] = useState<(typeof tools)[number] | null>(null),
    [error, warn] = useState('')

  const adding = modal === 'add'
  const scope = adding || modal === 'filter' || modal === 'catalog'
  const { compareType, setCompareType } = props
  const saved = compare.map(byId).filter((x) => x !== undefined)
  const groupsOfModels = [...new Set([p.type, ...saved.map((x) => x.type)])].filter((type) => type >= 0)
  const kind = groupsOfModels.includes(compareType) ? compareType : p.type
  const compared = saved.filter((x) => x.type === kind)
  const [cat, setCat] = useState(adding ? kind : scope ? p.type : -1)
  const [details, setDetails] = useState(false)
  const title = adding ? msgText('phrases.addModel') : titles[modal]()
  const label =
    scope || modal === 'compare' ? $t(cats[modal === 'compare' ? kind : cat]) + ' · ' + title : title
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 880px)').matches)
  useEffect(() => {
    const screen = matchMedia('(max-width: 880px)')
    const update = () => setNarrow(screen.matches)
    screen.addEventListener('change', update)
    return () => screen.removeEventListener('change', update)
  }, [])
  const close = () => setModal(adding ? 'compare' : '')
  useEffect(() => {
    const d = dialog.current
    if (!d) return
    d.showModal()
    input.current?.focus()
    return () => d.close()
  }, [])
  const matchCategory = products.filter(
    (x) =>
      (cat === -1 || cat === x.type) &&
      (modal !== 'favorites' || favorite.includes(x.id)) &&
      (!adding || !compare.includes(x.id)),
  )
  type BaseFilter =
    | 'form'
    | 'maker'
    | 'memory'
    | 'cell'
    | 'bus'
    | 'brand'
    | 'capacity'
    | 'grade'
    | 'generation'
    | 'die'
    | 'rank'
    | 'pmic'
    | 'gpuModel'
    | 'memoryCode'
    | 'cooling'
    | 'diameter'
    | 'bladeDepth'
    | 'bearing'
    | 'bladeCount'
    | 'orientation'
    | 'chip'
    | 'socket'
  type FilterKey =
    | BaseFilter
    | 'factor'
    | 'watts'
    | 'depth'
    | 'gpu16Type'
    | 'sockets'
    | 'air'
    | 'formats'
    | 'power'
    | 'fanSizes'
    | 'sideRad'
  const specific: [string, FilterKey][] =
    cat === 4
      ? [
          [msgText('shell.formFactor'), 'form'],
          [msgText('shell.controllerVendor'), 'maker'],
          [msgText('shell.icSupplier'), 'memory'],
          [msgText('shell.media'), 'cell'],
          [msgText('shell.bus'), 'bus'],
          [msgText('shell.brand'), 'brand'],
          [msgText('shell.capacity'), 'capacity'],
          [msgText('shell.sources'), 'grade'],
        ]
      : cat === 3
        ? [
            [msgText('shell.memoryType'), 'generation'],
            [msgText('shell.icSupplier'), 'memory'],
            [msgText('shell.die'), 'die'],
            [msgText('shell.densityPerIc'), 'cell'],
            [msgText('shell.icOrganization'), 'rank'],
            [msgText('shell.capacityPerModule'), 'capacity'],
            [msgText('shell.powerIc'), 'pmic'],
            [msgText('shell.brand2'), 'brand'],
          ]
        : cat === 2
          ? [
              [msgText('shell.brand2'), 'brand'],
              [msgText('shell.gpuDie'), 'gpuModel'],
              [msgText('shell.memoryBus'), 'bus'],
              [msgText('shell.vramPartNumber'), 'memoryCode'],
              [msgText('shell.cooling'), 'cooling'],
            ]
          : cat === 5
            ? [
                [msgText('shell.brand2'), 'brand'],
                [msgText('shell.dimensions'), 'diameter'],
                [msgText('shell.thickness'), 'bladeDepth'],
                [msgText('shell.bearing'), 'bearing'],
                [msgText('shell.blades'), 'bladeCount'],
                [msgText('shell.airflow'), 'orientation'],
              ]
            : cat === 6
              ? [
                  [msgText('shell.brand2'), 'brand'],
                  [msgText('shell.specifications'), 'factor'],
                  [msgText('shell.ratedPower'), 'watts'],
                  [msgText('shell.bodyLength'), 'depth'],
                  [msgText('shell.gpuCable'), 'gpu16Type'],
                ]
              : cat === 8
                ? [
                    [msgText('shell.brand2'), 'brand'],
                    [msgText('shell.socketSupport'), 'sockets'],
                    [msgText('shell.installedHeight'), 'air'],
                  ]
                : cat === 7
                  ? [
                      [msgText('shell.brand2'), 'brand'],
                      [msgText('shell.formFactor2'), 'formats'],
                      [msgText('shell.psuFormat'), 'power'],
                      [msgText('shell.fanSize'), 'fanSizes'],
                      [msgText('shell.sideRadiator'), 'sideRad'],
                    ]
                  : cat < 0
                    ? []
                    : cat > 8
                      ? [
                          [msgText('shell.brand2'), 'brand'],
                          [msgText('shell.formFactor'), 'form'],
                          [msgText('shell.bus'), 'bus'],
                        ]
                      : [
                          [msgText('shell.brand2'), 'brand'],
                          [cat === 1 ? msgText('shell.architecture') : msgText('shell.chipset'), 'chip'],
                          [msgText('shell.cpuSocket'), 'socket'],
                        ]
  const valuesFor = (x: IndexedProduct, key: FilterKey): string[] => {
    const info = x.rig?.info
    switch (key) {
      case 'sockets':
        return info?.sockets || []
      case 'depth':
      case 'air': {
        const dim = info?.size?.[key === 'air' ? 2 : 0]
        return dim ? [dim + ' mm'] : []
      }
      case 'watts':
        return info?.watts ? [info.watts + ' W'] : []
      case 'factor':
      case 'gpu16Type': {
        const value = info?.[key]
        return value ? [value] : []
      }
      case 'formats':
      case 'power':
      case 'fanSizes':
      case 'sideRad':
        return (x.chassis?.[key] || []).map((s) => (typeof s === 'number' ? s + ' mm' : s))
      default: {
        const value = x[key]
        return value ? [String(value)] : []
      }
    }
  }
  const options = specific.map(([label, key]): [string, FilterKey, string[]] => [
    label,
    key,
    Array.from(new Set(matchCategory.flatMap((x) => valuesFor(x, key)).filter(Boolean))),
  ])
  const advanced =
    modal === 'catalog' ||
    narrow ||
    cat === 8 ||
    cat === 6 ||
    cat === 7 ||
    cat === 2 ||
    cat === 4 ||
    cat === 3 ||
    cat === 5
  const found = matchCategory.filter(
    (x) =>
      match(x, q) && specific.every(([, key]) => !filters[key] || valuesFor(x, key).includes(filters[key])),
  )
  const groups = products.filter(
    (x) =>
      (modal !== 'favorites' || favorite.includes(x.id)) &&
      (!adding || !compare.includes(x.id)) &&
      match(x, q),
  )
  const stats = groups.reduce<Record<number, number>>((s, p) => {
    s[p.type] = (s[p.type] || 0) + 1
    return s
  }, {})
  const offerRequest =
    !found.length && modal !== 'favorites' && !!q.trim() && !products.some((x) => match(x, q))
  const choices = [msgText('shell.all'), ...cats]
    .map((name, i) => ({ name, id: i - 1, count: i ? stats[i - 1] || 0 : groups.length }))
    .filter((c) => c.id < 0 || products.some((x) => x.type === c.id))
  const changeCategory = (id: number) => {
    setCat(id)
    filter({})
  }
  useEffect(() => {
    if (results.current) results.current.scrollTop = 0
  }, [cat, q, filters])
  function navigateResults(e: React.KeyboardEvent<HTMLElement>) {
    if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (e.key === 'Enter' && e.target === input.current && found[0]) {
      e.preventDefault()
      choose(found[0])
      return
    }
    if (!['ArrowUp', 'ArrowDown'].includes(e.key) || !found.length) return
    if (!results.current) return
    const rows = [...results.current.querySelectorAll<HTMLButtonElement>('.result>button:first-child')]
    const i = e.target instanceof HTMLButtonElement ? rows.indexOf(e.target) : -1
    if (i < 0 && e.target !== input.current) return
    const next = e.key === 'ArrowDown' ? rows[i + 1] : rows[i < 0 ? rows.length - 1 : i - 1]
    e.preventDefault()
    const target = next || input.current
    target?.focus({ preventScroll: true })
    if (next) next.scrollIntoView({ block: 'nearest' })
  }
  const matrix: (ReturnType<typeof compareSheet<string, number>>[number] & { section?: string })[] =
    modal === 'compare' ? compareSheet(compared) : []
  const rows = matrix.filter((f) => !!f.section === details && (!diff || f.different))
  const choose = (item?: IndexedProduct) => {
    if (!item) return
    if (adding) {
      toggleCompare(item.id)
      setModal('compare')
    } else if (modal === 'filter')
      select(
        item,
        found.map((x) => x.id),
      )
    else select(item)
  }
  function changeCompare(id: string) {
    if (!compare.includes(id) && saved.filter((x) => x.type === byId(id)?.type).length >= 4) {
      warn(msgText('shell.fourItemsAlreadySelectedRemoveOneTo'))
      return
    }
    toggleCompare(id)
    warn('')
  }
  const menus: [keyof typeof titles, React.ReactNode][] = [
    ['compare', <Columns2 />],
    ['favorites', <Heart />],
    ['apps', <LayoutGrid />],
    ['install', <MonitorDown />],
    ['open', <CodeXml />],
    ['help', <CircleHelp />],
  ]
  return (
    <dialog
      ref={dialog}
      className={'dialog dlg-' + modal}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
      aria-label={label}
    >
      <div className="inner">
        <div className="dialogTitle">
          {(tool || adding) && (
            <IconBtn title={msgText('shell.back')} onClick={() => (tool ? openTool(null) : close())}>
              <ArrowLeft />
            </IconBtn>
          )}
          <h2>{tool ? tool.name() : label}</h2>
          <IconBtn title={msgText('shell.close')} onClick={() => setModal('')}>
            <X />
          </IconBtn>
        </div>
        {modal === 'pair' && (
          <PairLens mate={props.mate} {...{ p, select, asset, setModal, notify: props.notify }} />
        )}
        {modal === 'atlas' && (
          <SiliconAtlas
            {...{
              p,
              select,
              asset,
              compare: compare.filter((k) => byId(k)?.type === p.type),
              setModal,
              changeCompare,
              error,
            }}
          />
        )}
        {['catalog', 'search', 'filter', 'favorites', 'add'].includes(modal) && (
          <>
            <div className="input">
              <Search />
              <input
                aria-label={msgText('shell.searchQuery')}
                ref={input}
                value={q}
                placeholder={
                  narrow
                    ? msgText('shell.modelBrandOrSpec')
                    : msgText('shell.searchModelsBrandsChipsetsOrSpecs')
                }
                onChange={(e) => search(e.target.value)}
                onKeyDown={navigateResults}
                aria-controls="hardware-results"
              />
              {q && (
                <IconBtn
                  title={msgText('shell.clearSearch')}
                  onClick={() => {
                    search('')
                    input.current?.focus()
                  }}
                >
                  <X />
                </IconBtn>
              )}
            </div>
            {!scope &&
              (narrow ? (
                <label className="categorySelect">
                  <ListFilter />
                  <span>{msgText('shell.category')}</span>
                  <select
                    aria-label={msgText('shell.filterCategories')}
                    value={cat}
                    onChange={(e) => changeCategory(Number(e.target.value))}
                  >
                    {choices.map(({ name, id, count }) => (
                      <option key={id} value={id}>
                        {$t(name)} · {count}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div
                  className="pills categoryChoices"
                  onKeyDown={browseButtons}
                  aria-label={msgText('shell.filterCategories')}
                >
                  {choices.map(({ name, id, count }) => (
                    <button key={id} aria-pressed={cat === id} onClick={() => changeCategory(id)}>
                      {$t(name)}
                      <small aria-hidden="true">{count}</small>
                    </button>
                  ))}
                </div>
              ))}
            {(modal === 'filter' || modal === 'catalog') && advanced ? (
              <div className="componentFilters">
                {options
                  .filter((o) => o[2].length > 1)
                  .map(([label, key, values]) => (
                    <label key={key} className={filters[key] ? 'active' : ''}>
                      <small>{$t(label)}</small>
                      <select
                        aria-label={$t(label)}
                        value={filters[key] || ''}
                        onChange={(e) => filter({ ...filters, [key]: e.target.value })}
                      >
                        <option value="">{msgText('shell.all')}</option>
                        {values.map((value) => (
                          <option key={value} value={value}>
                            {$t(value)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
              </div>
            ) : (
              modal === 'filter' && (
                <div className="filterGrid">
                  {options
                    .filter((o) => o[2].length > 1)
                    .map(([label, key, values]) => (
                      <div className="pills" key={key}>
                        <span>{$t(label)}</span>
                        {['', ...values].map((x) => (
                          <button
                            key={x}
                            aria-pressed={(filters[key] || '') === x}
                            onClick={() => filter({ ...filters, [key]: x })}
                          >
                            {x ? $t(x) : msgText('shell.all')}
                          </button>
                        ))}
                      </div>
                    ))}
                </div>
              )
            )}
            <div className="resultSummary">
              <p className="resultcount" aria-live="polite">
                {error || msgText('phrases.parts', found.length)}
              </p>
              {found.length > 0 && <small aria-hidden="true">{msgText('shell.browseEnterOpen')}</small>}
              {modal !== 'filter' &&
                (q || (!scope && cat !== -1) || Object.values(filters).some(Boolean)) && (
                  <button
                    className="link lit"
                    onClick={() => {
                      filter({})
                      if (!scope) setCat(-1)
                      search('')
                      input.current?.focus()
                    }}
                  >
                    {msgText('shell.reset')}
                  </button>
                )}
            </div>
            {scope ? (
              <ModelList
                key={cat}
                items={found}
                type={cat}
                current={p.id}
                {...{
                  asset,
                  adding,
                  choose,
                  compare,
                  favorite,
                  changeCompare,
                  toggleFav,
                  results,
                  navigateResults,
                }}
                empty={
                  <div className="empty">
                    {offerRequest ? (
                      <AskForModel query={q} category={$t(cats[cat])} />
                    ) : (
                      <>
                        <PackageOpen />
                        <b>{msgText('shell.noMatchingHardware')}</b>
                      </>
                    )}
                    <button
                      className="link lit"
                      onClick={() => {
                        search('')
                        filter({})
                      }}
                    >
                      {msgText('shell.clearSearchAndFilters')}
                    </button>
                  </div>
                }
              />
            ) : (
              <div className="results" id="hardware-results" ref={results} onKeyDown={navigateResults}>
                {found.map((x) => (
                  <div key={x.id} className="result">
                    <button onClick={() => choose(x)}>
                      <img src={asset(x)} alt="" loading="lazy" decoding="async" />
                      <div>
                        <b>
                          {$t(x.name)}
                          {$t(x.variant && ' · ' + x.variant)}
                        </b>
                        <small>
                          {$t(cats[x.type])} · {$t(x.cn)}　{$t(x.tags.join('  /  '))}
                        </small>
                        {x.drive ? (
                          <small className="chipSummary">
                            {$t(x.ctl)}　·　{$t(x.flash)}
                          </small>
                        ) : (
                          x.insights && (
                            <small className="chipSummary">
                              {$t(x.insights.map((a) => a[2]).join('　·　'))}
                            </small>
                          )
                        )}
                      </div>
                      {adding && <Plus />}
                    </button>
                    {!adding && (
                      <>
                        <IconBtn
                          title={
                            favorite.includes(x.id)
                              ? msgText('shell.removeFromFavorites')
                              : msgText('shell.favorite')
                          }
                          className={favorite.includes(x.id) ? 'lit' : ''}
                          onClick={() => toggleFav(x.id)}
                        >
                          <Heart fill={favorite.includes(x.id) ? 'currentColor' : 'none'} />
                        </IconBtn>
                        <IconBtn
                          title={
                            compare.includes(x.id)
                              ? msgText('shell.removeFromComparison')
                              : msgText('shell.compare2')
                          }
                          className={compare.includes(x.id) ? 'lit' : ''}
                          onClick={() => changeCompare(x.id)}
                        >
                          {compare.includes(x.id) ? <Check /> : <Columns2 />}
                        </IconBtn>
                      </>
                    )}
                  </div>
                ))}
                {!found.length && (
                  <div className="empty">
                    {offerRequest ? (
                      <AskForModel query={q} category={cat >= 0 ? $t(cats[cat]) : undefined} />
                    ) : (
                      <>
                        <PackageOpen />
                        <b>
                          {modal === 'favorites' && !favorite.length
                            ? msgText('shell.noFavoritesYet')
                            : msgText('shell.noMatchingHardware')}
                        </b>
                      </>
                    )}
                    <button
                      className="link lit"
                      onClick={() => {
                        if (modal === 'favorites' && !favorite.length) setModal('search')
                        else {
                          search('')
                          filter({})
                          if (!scope) setCat(-1)
                        }
                      }}
                    >
                      {modal === 'favorites' && !favorite.length
                        ? msgText('shell.browseAllModels')
                        : msgText('shell.clearSearchAndFilters')}
                    </button>
                  </div>
                )}
              </div>
            )}
            {modal === 'catalog' && (
              <div className="catalogFoot">
                <button className="link" type="button" onClick={() => setModal('search')}>
                  <Search />
                  {msgText('phrases.searchAllCategories')}
                </button>
                <button
                  className="link lit"
                  type="button"
                  onClick={() => {
                    setCompareType(p.type)
                    setModal('compare')
                  }}
                >
                  <Columns2 />
                  {msgText('shell.compare')} · {saved.filter((x) => x.type === p.type).length}/4
                </button>
              </div>
            )}
            {modal === 'filter' && (
              <div className="bottom">
                <button
                  className="link"
                  onClick={() => {
                    filter({})
                    search('')
                  }}
                >
                  {msgText('shell.resetFilters')}
                </button>
                <button
                  className="primary"
                  disabled={!found.length}
                  onClick={() => choose(found.includes(p) ? p : found[0])}
                >
                  {msgText('shell.show')} {found.length} {msgText('shell.models')}
                </button>
              </div>
            )}
          </>
        )}
        {modal === 'compare' && (
          <>
            {groupsOfModels.length > 1 && (
              <div className="compareCats" role="group" aria-label={msgText('shell.category')}>
                {groupsOfModels.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={t === kind}
                    onClick={() => {
                      setCompareType(t)
                      differences(false)
                      setDetails(false)
                    }}
                  >
                    {$t(cats[t])}
                    <small>{saved.filter((x) => x.type === t).length}</small>
                  </button>
                ))}
              </div>
            )}
            {compared.length > 0 && (
              <div className="compareScope" role="group" aria-label={msgText('phrases.comparisonFields')}>
                <button type="button" onClick={() => setDetails(false)} aria-pressed={!details}>
                  {msgText('phrases.standardSpecs')} <small>{matrix.filter((r) => !r.section).length}</small>
                </button>
                {matrix.some((r) => r.section) && (
                  <button type="button" onClick={() => setDetails(true)} aria-pressed={details}>
                    {msgText('phrases.moreDetails')} <small>{matrix.filter((r) => r.section).length}</small>
                  </button>
                )}
              </div>
            )}

            <div className="compareHead">
              <button className="labelSwitch" aria-pressed={diff} onClick={() => differences(!diff)}>
                {msgText('shell.differencesOnly')}
                <span className="toggle" />
              </button>
              {columns.overflow && (
                <div className="shelfNav" aria-label={msgText('shell.scrollComparisonColumns')}>
                  <IconBtn
                    title={msgText('shell.previousModels')}
                    disabled={!columns.prev}
                    onClick={() => columns.page(-1)}
                  >
                    <ArrowLeft />
                  </IconBtn>
                  <IconBtn
                    title={msgText('shell.nextModels')}
                    disabled={!columns.next}
                    onClick={() => columns.page(1)}
                  >
                    <ChevronRight />
                  </IconBtn>
                </div>
              )}
              <button className="link lit" disabled={compared.length >= 4} onClick={() => setModal('add')}>
                <Plus />
                {msgText('shell.addModel')}
                {compared.length}/4）
              </button>
            </div>
            {compared.length > 0 ? (
              <div className="tableWrap" ref={columns.ref}>
                <table>
                  <thead>
                    <tr>
                      <th>{msgText('shell.specifications2')}</th>
                      {compared.map((x) => (
                        <th key={x.id}>
                          <IconBtn
                            title={msgText('phrases.remove6', x.name, x.variant ? ' ' + x.variant : '')}
                            onClick={() => toggleCompare(x.id)}
                          >
                            <X />
                          </IconBtn>
                          <button onClick={() => select(x)}>
                            <img alt="" src={asset(x)} />
                            {$t(x.name)}
                            {$t(x.variant && ' · ' + x.variant)}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ key, label, values, targets, section, required, different }) => (
                      <tr key={key} data-field={key} data-diff={different}>
                        <td>
                          {section && <small>{$t(section)}</small>}
                          {$t(label)}
                          {required && (
                            <span
                              className="requiredDot"
                              title={msgText('phrases.requiredField')}
                              aria-label={msgText('phrases.requiredField')}
                            />
                          )}
                        </td>
                        {values.map((v, i) => {
                          const product = compared[i],
                            target = targets[i]
                          if (!product) return null
                          return (
                            <td key={product.id} className={v === '—' ? 'dim' : ''}>
                              {target != null && product.parts?.[target]?.[0] ? (
                                <button
                                  className="specLink"
                                  onClick={() => select(product, null, target)}
                                  title={msgText('phrases.locate', product.parts[target][0])}
                                >
                                  {$t(v)}
                                  <ArrowUpRight />
                                </button>
                              ) : (
                                $t(v)
                              )}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rows.length && (
                  <div className="empty">
                    {compared.length === 1
                      ? msgText('shell.addAnotherPartToCompareSpecifications')
                      : msgText('shell.theseSpecificationsMatch')}
                  </div>
                )}
              </div>
            ) : (
              <div className="empty">
                <Columns2 />
                <b>{msgText('shell.chooseAModelToCompare2')}</b>
                <p>{msgText('shell.compareUpToFourPartsAtOnce')}</p>
                <button className="link lit" onClick={() => toggleCompare(p.id)}>
                  {msgText('shell.addThisModel')}
                </button>
              </div>
            )}
            {compared.length > 0 && (
              <div className="specLegend">
                <span className="requiredDot" />
                {msgText('phrases.requiredField')}
                <span>—</span>
                {msgText('phrases.notProvided')}
              </div>
            )}
          </>
        )}
        {modal === 'apps' &&
          (tool ? (
            <Calc id={tool.id} />
          ) : (
            <div className="utilities">
              <p>{msgText('shell.installedToolsAreSavedInThisBrowser')}</p>
              {import.meta.env.MODE !== 'studio' && <OfflineModels />}
              {tools.map((t) => {
                const done = installApps.includes(t.id)
                return (
                  <section key={t.id}>
                    {t.icon}
                    <div>
                      <b>{t.name()}</b>
                      <p>{t.desc()}</p>
                    </div>
                    {done && (
                      <IconBtn
                        title={msgText('phrases.eject', t.name())}
                        onClick={() => apps(installApps.filter((a) => a !== t.id))}
                      >
                        <Trash2 />
                      </IconBtn>
                    )}
                    <button
                      className="filter lit"
                      onClick={() => (done ? openTool(t) : apps([...installApps, t.id]))}
                    >
                      {done ? msgText('shell.open') : msgText('shell.install')}
                    </button>
                  </section>
                )
              })}
            </div>
          ))}
        {modal === 'help' && (
          <div className="utilities">
            <section>
              <Rotate3D />
              <div>
                <b>{msgText('shell.orbitAndZoom')}</b>
                <p>{msgText('shell.dragOrUseArrowKeysToRotate')}</p>
              </div>
            </section>
            <section>
              <MousePointer2 />
              <div>
                <b>{msgText('shell.inspectAPart')}</b>
                <p>{msgText('shell.hoverToSeeDetailsSelectALabel')}</p>
              </div>
            </section>
            <section>
              <Keyboard />
              <div>
                <b>{msgText('shell.findHardware')}</b>
                <p>{msgText('shell.pressCtrlKOrToSearchThen')}</p>
              </div>
            </section>
          </div>
        )}
        {modal === 'open' && <Community />}
        {modal === 'more' && (
          <div className="utilities">
            <FeedbackButton>
              <MessageSquarePlus />
              {msgText('shell.feedbackMenu')}
              <ChevronRight />
            </FeedbackButton>
            <button
              onClick={() => {
                setModal('')
                location.hash = '#community'
              }}
            >
              <UsersRound />
              {msgText('community.board')}
              <ChevronRight />
            </button>
            {props.manage && (
              <button onClick={props.manage}>
                <PackageOpen />
                {msgText('shell.modelPackages')}
                <ChevronRight />
              </button>
            )}
            {menus.map(([k, icon]) => (
              <button key={k} onClick={() => (k === 'install' ? install() : setModal(k))}>
                {icon}
                {titles[k]()}
                <ChevronRight />
              </button>
            ))}
          </div>
        )}
        {modal === 'install' && (
          <div className="utilities">
            <section>
              <MonitorDown />
              <div>
                <b>
                  {matchMedia('(display-mode: standalone)').matches
                    ? msgText('shell.alreadyRunningInItsOwnWindow')
                    : msgText('shell.installPartscope')}
                </b>
                <p>
                  {location.protocol === 'file:' ? msgText('shell.toInstallTheAppOpenTheHosted') : $t('')}
                  {msgText('shell.openTheSiteOverHttpsOrLocalhost')}
                </p>
              </div>
            </section>
            {import.meta.env.MODE === 'studio' ? (
              <p>{msgText('shell.thisVersionUsesTheLocalLibraryKeep')}</p>
            ) : (
              <OfflineModels />
            )}
          </div>
        )}
        {modal === 'share' && (
          <div className="utilities">
            <p>{msgText('shell.selectAndCopyThisLink')}</p>
            <input
              aria-label={msgText('shell.shareLink')}
              readOnly
              value={location.href.includes('#') ? location.href : location.href + '#' + p.id}
              onFocus={(e) => e.target.select()}
            />
          </div>
        )}
      </div>
    </dialog>
  )
}
