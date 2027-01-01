import type { IndexedProduct } from '../../platform/products.ts'
import type { ChipSample } from './silicon-index.ts'
import { $t, msgText } from '@partscope/i18n'
import React, { useState, useRef, useEffect } from 'react'
import {
  X,
  Search,
  HardDrive,
  MemoryStick,
  ChevronRight,
  Check,
  Plus,
  Columns2,
  FlipHorizontal2,
  Scan,
  Layers3,
  ArrowUpRight,
  Grid2x2,
  ChevronDown,
  ChevronLeft,
} from 'lucide-react'
import { atMark } from '@partscope/renderer/chip-sites'
import { pairPath } from '@partscope/renderer/recipes/relations'
import { paired, pairs, searchParts, chipMatrix, featureIndex } from './silicon-index.ts'

export interface AtlasBrowser {
  p: IndexedProduct
  select: (item: IndexedProduct, filter: string[] | null, part: number, site?: number) => void
  asset: (p: IndexedProduct) => string
  setModal: (name: 'atlas' | 'compare') => void
}
type DrawingProps = {
  item: ChipSample
  launch: (p: IndexedProduct, part: number, n?: number) => void
  asset: AtlasBrowser['asset']
}
const roleLabel = (x: ChipSample, code: number, back = false) => {
  const i = featureIndex(x, code, back)
  return i == null ? '' : (x.product.parts[i]?.[0] ?? '')
}
const tone = (x: ChipSample, n: number) => {
  if (n === -1) return 'hole'
  if (n < 0) return n === -3 ? 'vacant' : 'other'
  if (n === 1) return 'media'
  if (n === 9) return 'xpoint'
  if (x.product.module)
    return n === x.product.targets?.spd ? 'spd' : n === x.product.targets?.ckd ? 'clock' : 'ctl'
  return n === 3 || n === 8 ? 'ctl' : 'dram'
}
export function ChipDrawing({
  item,
  launch,
  asset,
  highlight = '',
  onHighlight,
}: DrawingProps & { highlight?: string; onHighlight?: (value: string) => void }) {
  const { layout, product: p } = item
  const [hover, setHover] = useState<string | 0>(0)
  const [reverse, flip] = useState(!!layout?.marks.find((v) => v[0] === item.controller)?.[1])
  if (!layout)
    return (
      <div className="diePreview guessed">
        <img alt="" src={asset(p)} />
        <small>{msgText('atlas.internalLocationUnverified')}</small>
      </div>
    )
  const [left = 0, , w = 0] = layout.view.split(' ').map(Number)
  const canFlip = layout.marks.some(([n, b]) => n >= 0 && !!b !== reverse)
  const shown = layout.marks.filter(([n, b]) => n === -1 || !!b === reverse)
  return (
    <div className="diePreview">
      <div className="drawTools">
        <small>
          {$t(
            hover
              ? hover
              : (reverse ? msgText('atlas.pcbBack') : msgText('atlas.pcbFront')) +
                  (p.module?.approx ? msgText('atlas.inferredSuffix') : ''),
          )}
        </small>
        {canFlip && (
          <button
            type="button"
            onClick={() => {
              setHover(0)
              onHighlight?.('')
              flip(!reverse)
            }}
            aria-label={reverse ? msgText('atlas.showFrontLayout') : msgText('atlas.showRearLayout')}
            title={reverse ? msgText('atlas.showFrontLayout') : msgText('atlas.showRearLayout')}
          >
            <FlipHorizontal2 />
          </button>
        )}
      </div>
      <svg
        className="dieBoard"
        viewBox={layout.view}
        role="group"
        aria-label={msgText(
          'phrases.packagePosition',
          item.name + (reverse ? msgText('atlas.backSuffix') : msgText('atlas.frontSuffix')),
        )}
      >
        <g transform={reverse ? 'translate(' + (left * 2 + w) + ' 0) scale(-1 1)' : undefined}>
          <polygon points={layout.bounds} />
          {shown.map((mark, idx) => {
            const [n, , x, y, width, height, angle] = mark
            const pos = featureIndex(item, n, reverse),
              slot = atMark(p, mark)
            const caption = slot?.name || roleLabel(item, n, reverse)
            const go = () => {
              if (pos !== undefined) launch(p, pos, slot?.n)
            }
            const action =
              pos == null
                ? {}
                : {
                    role: 'button',
                    tabIndex: 0,
                    'aria-label': caption,
                    'data-site': slot?.n,
                    onMouseEnter: () => {
                      setHover(caption)
                      onHighlight?.(tone(item, n))
                    },
                    onMouseLeave: () => {
                      setHover(0)
                      onHighlight?.('')
                    },
                    onFocus: () => {
                      setHover(caption)
                      onHighlight?.(tone(item, n))
                    },
                    onBlur: () => {
                      setHover(0)
                      onHighlight?.('')
                    },
                    onClick: go,
                    onKeyDown: (e: React.KeyboardEvent<SVGGElement>) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        e.stopPropagation()
                        go()
                      }
                    },
                  }
            if (n === -1)
              return (
                <ellipse
                  className="hole"
                  key={idx}
                  cx={x + width * 0.5}
                  cy={y + height * 0.5}
                  rx={width * 0.45}
                  ry={height * 0.45}
                />
              )
            return (
              <g
                key={idx}
                transform={
                  angle ? 'rotate(' + angle + ' ' + (x + width / 2) + ' ' + (y + height / 2) + ')' : undefined
                }
                className={
                  tone(item, n) +
                  (pos != null ? ' hit' : '') +
                  (hover === caption ? ' hovering' : '') +
                  (highlight && highlight !== tone(item, n) ? ' muted' : '') +
                  (item.aux && n !== 8 && n !== 9 ? ' faded' : '')
                }
                {...action}
              >
                <rect x={x} y={y} width={width} height={height} rx={Math.min(0.57, width * 0.09)} />
                {n > 0 && width >= 6 && (
                  <path d={'M' + (x + 1.237) + ' ' + (y + 1.409) + 'h' + Math.min(3.281, width * 0.285)} />
                )}
                {pos != null && <title>{$t(caption)}</title>}
              </g>
            )
          })}
        </g>
      </svg>
    </div>
  )
}

function Sample({
  item,
  launch,
  asset,
  pinned,
  toggle,
  current,
}: DrawingProps & { pinned: boolean; toggle: (id: string) => void; current: boolean }) {
  const p = item.product,
    d = p.drive,
    m = p.module
  const open = (n?: number) => launch(p, n ?? -1)
  const primary = m ? '颗粒' : item.aux ? '傲腾主控' : d?.hybrid ? 'QLC 主控' : '主控'
  const secondary = m
    ? m.gen === 4
      ? 'SPD'
      : 'PMIC'
    : item.aux
      ? '加速介质'
      : d?.cell === '3D XPoint'
        ? '介质'
        : '闪存'
  const pmic = m?.gen === 4 ? p.targets?.spd : p.targets?.power
  const detail = (
    name: string,
    value: string | undefined,
    n: number | undefined,
    kind: string,
    title?: string,
  ) =>
    d?.inferred ? (
      <div key={name} className={'atlasDatum ' + kind} title={$t(title || value)}>
        <span>{$t(name)}</span> <b>{$t(value)}</b>
      </div>
    ) : (
      n !== undefined &&
      n >= 0 &&
      p.parts[n] && (
        <button
          key={name}
          className={'atlasDatum ' + kind}
          onClick={() => open(n)}
          title={$t(title || value)}
          data-to={n}
        >
          <span>{$t(name)}</span>
          <b>{$t(value)}</b>
          <ChevronRight />
        </button>
      )
    )
  const variant = p.variant ? ' · ' + p.variant : ''
  return (
    <article className={'atlasSample' + (current ? ' shown' : '')} data-sample={item.uid}>
      <header>
        <button className="atlasProduct" onClick={() => open(-1)} title={msgText('phrases.view', item.name)}>
          <small>
            {$t(p.cn)}　{$t(p.form || p.generation)}　·　{$t(p.grade)}
          </small>
          <b>
            {$t(p.name)}
            {$t(variant)}
          </b>
        </button>
        <button
          className="atlasPin"
          aria-label={$t(
            (pinned ? msgText('atlas.removeComparisonPrefix') : msgText('atlas.addComparisonPrefix')) +
              item.name,
          )}
          title={pinned ? msgText('shell.removeFromComparison') : msgText('shell.compare2')}
          aria-pressed={pinned}
          onClick={() => toggle(p.id)}
        >
          {pinned ? <Check /> : <Plus />}
        </button>
      </header>
      <div className="atlasPair">
        <ChipDrawing {...{ item, launch, asset }} />
        <div className="atlasDetails">
          {$t(
            detail(
              primary,
              item.primary,
              m ? 1 : item.controller,
              m ? 'media' : 'ctl',
              item.primaryCode || '',
            ),
          )}
          {$t(
            m
              ? detail(
                  secondary,
                  m.gen === 4
                    ? 'SPD EEPROM'
                    : p.specs[1]?.[1].find(([n]) => n === '电源管理')?.[1] || item.other,
                  pmic,
                  m.gen === 4 ? 'spd' : 'ctl',
                )
              : detail(secondary, item.medium, item.chip, item.aux ? 'xpoint' : 'media', item.other),
          )}
          {$t(
            m?.ckd
              ? detail(msgText('shell.clock'), m.ckdCode || 'CKD · ' + p.cell, p.targets?.ckd, 'clock')
              : m
                ? detail(
                    msgText('atlas.organization'),
                    p.cell + ' · ' + p.rank,
                    (p.targets?.rear ?? -1) >= 0 ? p.targets?.rear : 1,
                    'media',
                  )
                : !item.aux && d?.cache
                  ? detail(msgText('atlas.cache'), d.cache, d.empty ? 3 : 4, 'dram')
                  : !item.aux && d?.dramless
                    ? d.vacancies
                      ? detail(
                          msgText('atlas.reserved'),
                          msgText('phrases.largeSmall', d.vacancies, d.otherSites ?? 0),
                          4,
                          'vacant',
                        )
                      : detail(msgText('atlas.cache'), msgText('atlas.dramLess'), 4, 'dram')
                    : null,
          )}
          {$t(item.aux && detail(msgText('atlas.link'), 'PCIe 3.0 ×2', p.targets?.buses, 'dram'))}
        </div>
      </div>
      <footer>
        <div className="atlasCodes">
          <span>
            {$t(m ? item.primaryCode : item.aux ? '32 GB' : d?.flashMark || d?.ctrlMark || d?.sample)}
          </span>
          {d?.channels && !item.aux && (
            <small>
              {$t(d.channels)} {msgText('atlas.lane')}
            </small>
          )}
          {item.count > 0 && (
            <small>
              {d?.visiblePackages ? msgText('atlas.visible') + ' ' : $t('')}
              {$t(item.count)} {msgText('atlas.leds')}
            </small>
          )}
        </div>
        {d?.inferred ? (
          <button className="atlasJump" onClick={() => open(-1)}>
            <Scan />
            {msgText('atlas.exteriorView')}
          </button>
        ) : d?.dies && !item.aux ? (
          <button className="atlasJump" onClick={() => open(p.stack)}>
            <Layers3 />
            {$t(d.dies)} {msgText('atlas.stackedDies')}
          </button>
        ) : (
          <button className="atlasJump" onClick={() => open(item.chip)}>
            <Scan />
            {item.aux ? msgText('atlas.storageMediaDetail') : msgText('atlas.icDetail')}
          </button>
        )}
      </footer>
    </article>
  )
}

const words = (x: string) =>
  x === 'DDR4 无板载 PMIC'
    ? 'DDR4\n无 PMIC'
    : x === 'SK hynix'
      ? 'SK\nhynix'
      : x === 'Kioxia / WD'
        ? 'Kioxia\n/ WD'
        : x
function PairGrid({
  matrix,
  focus,
  pick,
  ram,
}: {
  matrix: ReturnType<typeof chipMatrix>
  focus: [string, string]
  pick: (a: string, b: string) => void
  ram: boolean
}) {
  const { rows, cols, slice } = matrix,
    [row, col] = focus
  const pane = useRef<HTMLDivElement>(null)
  const [edges, update] = useState({ l: false, r: false })
  useEffect(() => {
    const el = pane.current
    if (!el) return
    const observed = () => {
      const l = el.scrollLeft > 3,
        r = el.scrollLeft + el.clientWidth < el.scrollWidth - 3
      update((old) => (l === old.l && r === old.r ? old : { l, r }))
    }
    observed()
    const bounds = new ResizeObserver(observed)
    bounds.observe(el)
    el.addEventListener('scroll', observed, { passive: true })
    return () => {
      bounds.disconnect()
      el.removeEventListener('scroll', observed)
    }
  }, [cols.length, rows.length, ram])
  const slide = (dir: number) =>
    pane.current?.scrollBy({
      left: dir * Math.max(75, pane.current.clientWidth - (ram ? 124 : 100)),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  const show = (a: string, b: string) => (a && b ? a + ' × ' + b : a || b || '全部组合')
  return (
    <>
      <div className="crossScroll" ref={pane}>
        <div
          className={'crossGrid' + (ram ? ' ramCross' : '')}
          style={{ '--cols': cols.length }}
          aria-label={
            ram
              ? msgText('atlas.memoryIcAndPmicMatrix')
              : msgText('atlas.controllerVendorAndStorageMediaMatrix')
          }
        >
          <button className="crossOrigin" onClick={() => pick('', '')} aria-pressed={!row && !col}>
            {msgText('atlas.allCombinations')}
          </button>
          {cols.map((v) => (
            <button
              key={v}
              className="axisCol"
              title={$t(v)}
              aria-pressed={col === v}
              onClick={() => pick('', col === v && !row ? '' : v)}
            >
              {$t(words(v))}
            </button>
          ))}
          {rows.map((r) => (
            <React.Fragment key={r}>
              <button
                className="axisRow"
                aria-pressed={row === r}
                title={$t(r)}
                onClick={() => pick(row === r && !col ? '' : r, '')}
              >
                {$t(
                  ram ? (
                    <span>
                      {$t(r.split(' · ')[0])}
                      <small>{$t(r.split(' · ').slice(1).join(' · '))}</small>
                    </span>
                  ) : (
                    r
                  ),
                )}
              </button>
              {cols.map((c) => {
                const items = slice(r, c)
                const active = (!row || r === row) && (!col || c === col)
                const lit = !!row && !!col && r === row && c === col
                if (!items.length)
                  return (
                    <span key={c} className={'crossEmpty' + (active ? ' guideOn' : '')} aria-hidden="true" />
                  )
                const est = items.every((x) => x.scope === '外观'),
                  mixed = !est && items.some((x) => x.scope === '外观')
                const label = msgText('phrases.groups2', show(r, c), items.length)
                return (
                  <button
                    key={c}
                    className={
                      'crossCell' + (active ? '' : ' quiet') + (est ? ' estimated' : mixed ? ' mixed' : '')
                    }
                    data-count={items.length}
                    data-pair={r + '|' + c}
                    onClick={() => pick(lit ? '' : r, lit ? '' : c)}
                    title={$t(label)}
                    aria-label={$t(label)}
                    aria-pressed={lit}
                  >
                    {items.length}
                  </button>
                )
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
      {(edges.l || edges.r) && (
        <div className="crossPan">
          <button disabled={!edges.l} aria-label={msgText('atlas.previousColumns')} onClick={() => slide(-1)}>
            <ChevronLeft />
          </button>
          <span>
            {msgText('atlas.scrollHorizontally')}
            {ram ? msgText('atlas.powerRecords') : msgText('shell.icSupplier')}
          </span>
          <button disabled={!edges.r} aria-label={msgText('atlas.nextColumns')} onClick={() => slide(1)}>
            <ChevronRight />
          </button>
        </div>
      )}
    </>
  )
}

export default function SiliconAtlas({
  p,
  select,
  asset,
  compare,
  setModal,
  changeCompare,
  error,
}: AtlasBrowser & { compare: string[]; changeCompare: (id: string) => void; error: string }) {
  const [type, chooseType] = useState(p.module ? 3 : 4)
  const [term, setTerm] = useState('')
  const [scope, chooseScope] = useState('all')
  const [focus, filter] = useState<[string, string]>(['', ''])
  const [open, setOpen] = useState(true)
  const list = useRef<HTMLDivElement>(null)
  const ram = type === 3
  const entries = searchParts(type, term, scope)
  const matrix = chipMatrix(entries)
  const rows = matrix.slice(...focus)
  const ordered = rows.slice().sort((a, b) => +(b.product.id === p.id) - +(a.product.id === p.id))
  const ids = [...new Set(ordered.map((x) => x.product.id))]
  const launch = (item: IndexedProduct, index: number, n?: number) =>
    select(item, term || focus.some(Boolean) || scope !== 'all' ? ids : null, index, n)
  const reset = (s = 'all', q = '') => {
    filter(['', ''])
    chooseScope(s)
    setTerm(q)
  }
  const go = (a: string, b: string) => {
    filter([a, b])
    if (innerWidth < 935) setOpen(false)
  }
  useEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [focus, term, type, scope])
  const suggested = ordered.flatMap((x) => paired(x.product)).at(0) || pairs.find((e) => e.a.type === type)
  const label = focus.filter(Boolean).join(' × ') || '全部组合'
  return (
    <>
      <div className="atlasToolbar">
        <div className="atlasModes">
          {(
            [
              [4, HardDrive, msgText('catalog.solidStateDrive')],
              [3, MemoryStick, msgText('catalog.memory')],
            ] as const
          ).map(([i, Icon, text]) => (
            <button
              key={i}
              aria-pressed={type === i}
              onClick={() => {
                reset()
                chooseType(i)
                setOpen(true)
              }}
            >
              <Icon />
              {$t(text)}
            </button>
          ))}
        </div>
        <div className="atlasSearch">
          <Search />
          <input
            type="search"
            aria-label={msgText('atlas.findComponents')}
            value={term}
            onChange={(e) => reset(scope, e.target.value)}
            placeholder={
              ram
                ? msgText('atlas.icModelPmicOrDieRevision')
                : msgText('atlas.controllerNandMarkingOrProductName')
            }
          />
        </div>
        <select
          value={scope}
          onChange={(e) => reset(e.target.value, term)}
          aria-label={msgText('atlas.sampleSet')}
        >
          <option value="all">{msgText('atlas.allSamples')}</option>
          {!ram && <option value="direct">{msgText('atlas.barePcbPhotos')}</option>}
          {ram ? (
            <>
              <option value="ddr4">DDR4</option>
              <option value="ddr5">DDR5</option>
              <option value="ckd">{msgText('atlas.cudimmsWithCkd')}</option>
            </>
          ) : (
            <>
              <option value="alternate">{msgText('atlas.componentChangesWithinAModel')}</option>
              <option value="hybrid">{msgText('atlas.dualControllers')}</option>
            </>
          )}
        </select>
      </div>
      {entries.length ? (
        <div className="atlasSplit">
          <section className={'atlasChart' + (open ? ' expanded' : '')}>
            <div className="atlasAxes">
              <h3>{ram ? msgText('atlas.icsAndOnboardPower') : msgText('atlas.controllersAndMedia')}</h3>
              <small>
                {matrix.rows.length}{' '}
                {ram ? msgText('atlas.dieAndDensityCombinations') : msgText('atlas.controllerVendors')}　×　
                {matrix.cols.length} {ram ? msgText('atlas.powerConfigurations') : msgText('atlas.icSources')}
              </small>
              <button className="atlasCollapse" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
                <Grid2x2 />
                {open ? msgText('builder.collapse') : msgText('atlas.expand')}
                {msgText('atlas.chart')}
                <ChevronDown />
              </button>
            </div>
            <PairGrid matrix={matrix} focus={focus} pick={go} ram={ram} />
            <div className="crossLegend">
              <small>
                <i />
                {msgText('atlas.recorded')}
              </small>
              {entries.some((x) => x.scope === '外观') && (
                <small>
                  <i className="estimated" />
                  {msgText('atlas.includingExteriorOnlySamples')}
                </small>
              )}
              <small>{msgText('atlas.noSamplesYet')}</small>
            </div>
            <p>
              {ram
                ? msgText('atlas.rowsShowIcVendorRevisionAndDie')
                : msgText('atlas.rowsShowControllerVendorsAndColumnsShow')}
            </p>
          </section>
          <section className="atlasSide">
            <div className="atlasScope" aria-live="polite">
              <h3>{$t(label)}</h3>
              <small>
                {ids.length} {msgText('atlas.models')} {ordered.length} {msgText('builder.groups')}
              </small>
              {focus.some(Boolean) && (
                <button aria-label={msgText('atlas.clearCombination')} onClick={() => filter(['', ''])}>
                  <X />
                </button>
              )}
            </div>
            <div className="atlasList" ref={list}>
              {ordered.map((info) => (
                <Sample
                  key={info.uid}
                  item={info}
                  pinned={compare.includes(info.product.id)}
                  current={info.product.id === p.id}
                  {...{ launch, asset }}
                  toggle={changeCompare}
                />
              ))}
            </div>
          </section>
        </div>
      ) : (
        <div className="atlasZero">
          <Scan />
          <b>{msgText('atlas.noMatchingSamples')}</b>
          <button onClick={() => reset()}>{msgText('atlas.clearFilters')}</button>
        </div>
      )}
      <footer className="atlasFooter">
        <span role="status">{$t(error || msgText('atlas.selectAPartOrSpecificationForA'))}</span>
        {suggested && (
          <a className="pairOpen" href={pairPath(suggested.a, suggested.b)}>
            <Layers3 />
            {msgText('shell.compareComponents')}
          </a>
        )}
        <button className="link" onClick={() => setModal('compare')}>
          <Columns2 />
          {msgText('shell.compare')} {compare.length}/4
          <ArrowUpRight />
        </button>
      </footer>
    </>
  )
}
