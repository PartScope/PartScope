import type { IndexedProduct } from '../../platform/products.ts'
import type { ProductRelation } from '@partscope/renderer/recipes/relations'
import type { AtlasBrowser } from './SiliconAtlas.tsx'
import { $t, msgText } from '@partscope/i18n'
import { useState, useEffect, useRef } from 'react'
import {
  Grid2x2,
  Check,
  ArrowUpRight,
  ExternalLink,
  Link,
  ArrowLeftRight,
  ChevronRight,
  Search,
} from 'lucide-react'
import { pairs, samples } from './silicon-index.ts'
import {
  pairPath,
  findRelation,
  pmicOf,
  sampleName,
  pairSummary,
} from '@partscope/renderer/recipes/relations'
import { ChipDrawing } from './SiliconAtlas.tsx'
import { match } from '../../platform/data.ts'

interface Reading {
  value?: string | null
  index?: number | null
  color?: string
}
function properties(p: IndexedProduct) {
  const d = p.drive,
    m = p.module
  const cell = (
    label: string,
    value: string | null | undefined,
    index?: number | null,
    color = '',
  ): [string, Reading] => [label, { value, index, color }]
  if (!d && !m)
    return new Map(
      p.specs.flatMap(([, rows]) => rows.map(([label, value, index]) => cell(label, value, index))),
    )
  const packageCount = (a: number, b: number) => msgText('phrases.frontRear', a, b)
  const lines = m
    ? [
        cell(msgText('atlas.icModel'), m.ic || m.mark, 1, 'media'),
        cell(msgText('atlas.packageMarking'), m.packMark, 1, 'media'),
        cell(msgText('atlas.spdVendorId'), m.memoryId, p.targets?.spd, 'media'),
        cell(msgText('atlas.icRevision'), p.memory + ' ' + p.die, 1, 'media'),
        cell(msgText('shell.densityPerIc'), p.cell, 1, 'media'),
        cell(
          msgText('atlas.packageCount'),
          msgText(
            'phrases.value2',
            m.count,
            packageCount(m.count / (m.ranks || 1), m.count - m.count / (m.ranks || 1)),
          ),
          (p.targets?.rear ?? -1) >= 0 ? p.targets?.rear : 1,
          'media',
        ),
        cell(msgText('atlas.organization'), p.rank, 1, 'media'),
        cell(
          msgText('atlas.powerDelivery'),
          m.gen === 4 ? msgText('atlas.ddr4HasNoOnboardPmic') : pmicOf(p),
          m.gen === 4 ? undefined : p.targets?.power,
          'ctl',
        ),
        cell(msgText('atlas.powerIcMarking'), m.powerMark, p.targets?.power, 'ctl'),
        cell('SPD Hub', m.hub, p.targets?.spd, 'ctl'),
        cell(
          msgText('atlas.clockDriver'),
          m.ckd ? m.ckdCode || msgText('atlas.withCkd') : msgText('atlas.noCkd'),
          m.ckd ? p.targets?.ckd : undefined,
          'clock',
        ),
        cell(msgText('atlas.transferRate'), m.rate ? m.rate.toLocaleString('en-US') + ' MT/s' : null, 0),
        cell(msgText('atlas.timings'), m.cl ? String(m.cl) : null, 0),
        cell(msgText('shell.capacityPerModule'), p.capacity, 0),
        cell(msgText('atlas.moduleModel'), m.unit, 0),
        cell(msgText('shell.model'), m.sku, 0),
      ]
    : d
      ? [
          cell(msgText('atlas.controller2'), p.ctl, 3, 'ctl'),
          cell(msgText('atlas.controllerMarking'), d.ctrlMark, 3, 'ctl'),
          cell(msgText('shell.lanes'), d.channels ? msgText('phrases.channels', d.channels) : null, 3, 'ctl'),
          cell(msgText('shell.media'), p.flash, 1, 'media'),
          cell(msgText('atlas.icMarking'), d.flashMark, 1, 'media'),
          cell(msgText('atlas.packagingVendor'), d.packager, 1, 'media'),
          cell(
            msgText('atlas.packageCount'),
            d.faces
              ? msgText('phrases.value2', d.packages, packageCount(...d.faces))
              : d.visiblePackages
                ? msgText('phrases.visibleOnOneSide2', d.visiblePackages)
                : null,
            (p.rear ?? -1) >= 0 ? p.rear : 1,
            'media',
          ),
          cell(
            msgText('atlas.capacityPerIc'),
            d.mediumGb ? d.mediumGb + ' Gb' : d.dies && d.bits ? d.dies * d.bits + ' Gb' : null,
            1,
            'media',
          ),
          cell(
            msgText('atlas.stackPerPackage'),
            d.dies ? msgText('phrases.value3', d.dies, p.density ? ' × ' + p.density : '') : null,
            p.stack,
            'media',
          ),
          cell(
            msgText('atlas.arrayLayout'),
            d.decks ? msgText('phrases.pcmOtsLayers', d.decks) : null,
            p.deck,
            'media',
          ),
          cell(
            msgText('atlas.unpopulatedPads'),
            d.vacancies
              ? msgText('phrases.largeSmall', d.vacancies, d.otherSites ?? 0)
              : d.empty
                ? msgText('phrases.groups', d.empty)
                : null,
            4,
            'vacant',
          ),
          cell(
            msgText('atlas.cache'),
            d.dramless ? msgText('atlas.dramLess') : d.cache,
            d.dramless ? undefined : d.hmb ? 3 : 4,
            'dram',
          ),
          cell(msgText('atlas.cacheMarking'), d.cacheMark, 4, 'dram'),
          cell(msgText('shell.formFactor'), p.form, 2),
          cell(msgText('shell.bus'), p.bus, 2),
          cell(msgText('shell.capacity'), p.capacity, 0),
          cell(msgText('atlas.revision'), p.variant, 0),
          cell(msgText('atlas.retailModel'), d.sku, 0),
        ]
      : []
  return new Map(lines)
}

const dataFor = (a: IndexedProduct, b: IndexedProduct) => {
  const left = properties(a),
    right = properties(b)
  return Array.from(
    new Set([...left.keys(), ...right.keys()]),
    (label): { label: string; l: Reading; r: Reading } => ({
      label,
      l: left.get(label) || {},
      r: right.get(label) || {},
    }),
  )
    .filter((x) => x.l.value || x.r.value)
    .map((x) => ({
      ...x,
      diff: x.l.value !== x.r.value,
      unknown: !x.l.value || !x.r.value || /未核|待核|未知/.test(x.l.value + ' ' + x.r.value),
    }))
}
const factsText = (q: ProductRelation) => q.facts.map((f) => f.value).join(' · ')
const groupName = (q: ProductRelation) => q.facts.map((f) => f.label).join(' · ')
const otherName = (a: IndexedProduct, b: IndexedProduct) =>
  a.name === b.name ? [a.name, a.variant + ' / ' + b.variant] : [a.name, b.name]
const mediaTitle = (p: IndexedProduct) =>
  p.module
    ? msgText('atlas.dramIcs')
    : !p.drive || p.drive.cell === '3D XPoint'
      ? msgText('atlas.storageMedia')
      : msgText('atlas.nandPackages')
function PairPanel({
  pair,
  select,
  asset,
}: Pick<AtlasBrowser, 'select' | 'asset'> & { pair: ProductRelation }) {
  const [highlight, mark] = useState(''),
    [diff, changes] = useState(false)
  const { a, b, facts }: { a: IndexedProduct; b: IndexedProduct; facts: ProductRelation['facts'] } = pair,
    [first] = facts
  const open = (p: IndexedProduct, i: number, n?: number) => select(p, [a.id, b.id], i, n)
  const list = dataFor(a, b)
  const base = useRef<HTMLElement>(null)
  useEffect(() => {
    base.current?.scrollTo(0, 0)
    mark('')
  }, [a, b])
  const item = (p: IndexedProduct) => samples.find((x) => x.product === p && !x.aux)
  const detail = (p: IndexedProduct, label: string, v: Reading) => {
    if (!v.value) return <em className="noReading">{msgText('atlas.unverified')}</em>
    const { index, value, color } = v
    if (index == null || !Number.isInteger(index) || index < 0) return <span>{$t(value)}</span>
    return (
      <button
        aria-label={$t(p.name + ' · ' + label + ' ' + value)}
        onClick={() => open(p, index)}
        data-side={p.id}
        data-to={index}
        onMouseEnter={() => mark(color ?? '')}
        onFocus={() => mark(color ?? '')}
        onBlur={() => mark('')}
      >
        <span>{$t(value)}</span>
        <ArrowUpRight />
      </button>
    )
  }
  if (!first) return null
  return (
    <section className="pairMain" data-left={a.id} data-right={b.id} ref={base}>
      <div className="pairIntro">
        <div>
          <span>{$t(first.label)}</span>
          <h3>{$t(first.value)}</h3>
        </div>
        <p>{$t(pairSummary(pair))}</p>
      </div>
      <div className="boardPair">
        {[a, b].map((p) => {
          const sample = item(p)
          return (
            <section key={p.id} data-board-compare={p.id}>
              <header>
                <button onClick={() => open(p, -1)} title={$t(sampleName(p))}>
                  <small>
                    {$t(p.brand)}　{$t(p.form || p.generation)}　 {$t(p.variant || p.capacity)}
                  </small>
                  <b>
                    {$t(p.name)}
                    <ArrowUpRight />
                  </b>
                </button>
              </header>
              {sample ? (
                <ChipDrawing
                  item={sample}
                  launch={open}
                  asset={asset}
                  highlight={highlight}
                  onHighlight={mark}
                />
              ) : (
                <button
                  type="button"
                  className="pairPreview"
                  onClick={() => open(p, -1)}
                  aria-label={msgText('phrases.3dDetail', p.name)}
                >
                  <img src={p.cover} alt={$t(p.name)} />
                </button>
              )}
            </section>
          )
        })}
      </div>
      <div className="pairTools">
        {item(a) && item(b) ? (
          <div className="keyLayer">
            {[
              [a.module ? 'PMIC' : msgText('atlas.controller2'), 'ctl'],
              [mediaTitle(a), 'media'],
              [a.module ? 'SPD / CKD' : msgText('atlas.cache'), a.module ? 'spd' : 'dram'],
            ].map(([label, role]) => (
              <span
                key={role}
                className={role}
                onMouseEnter={() => mark(role ?? '')}
                onMouseLeave={() => mark('')}
              >
                {$t(label)}
              </span>
            ))}
          </div>
        ) : (
          <span>{msgText('atlas.compareVerifiedSpecificationsByModel')}</span>
        )}
        <button aria-pressed={diff} onClick={() => changes(!diff)}>
          <i>{diff && <Check />}</i>
          {msgText('atlas.hideIdenticalRows')}
        </button>
      </div>
      <div className="comparePoints">
        {list
          .filter((x) => !diff || x.diff || x.unknown)
          .map(({ label, l, r, diff, unknown }) => (
            <div
              className={'pairLine' + (unknown ? ' certainUnknown' : diff ? ' changed' : ' same')}
              key={label}
              onMouseLeave={() => mark('')}
            >
              <div>{$t(detail(a, label, l))}</div>
              <small>{$t(label)}</small>
              <div>{$t(detail(b, label, r))}</div>
            </div>
          ))}
      </div>
      <div className="pairFootnotes">
        {[a, b].map((p) => (
          <div key={p.id}>
            <small>{$t(p.sample)}</small>
            <a target="_blank" rel="noreferrer" href={p.evidence?.[0]?.[1] || p.url}>
              {$t(p.evidence?.[0]?.[0] || p.brand)}
              <ExternalLink />
            </a>
          </div>
        ))}
      </div>
      <p className="pairFine">{msgText('atlas.eachLayoutIsScaledToItsPcb')}</p>
    </section>
  )
}

export function PairLens({ p, mate, select, asset, setModal }: AtlasBrowser & { mate?: string }) {
  const pair = findRelation(pairs, p.id, mate ?? '') || pairs[0]
  const [query, filter] = useState(''),
    [copy, show] = useState('')
  const rail = useRef<HTMLDivElement>(null)
  const rows = pairs.filter(
    (q) =>
      !query.trim() ||
      [q.a, q.b].some((v) => match(v, query)) ||
      (factsText(q) + ' ' + groupName(q)).toLowerCase().includes(query.toLowerCase().trim()),
  )
  const choices = [4, 3]
    .map((t): [string, ProductRelation[]] => [
      t === 4 ? msgText('catalog.solidStateDrive') : msgText('catalog.memory'),
      rows.filter((q) => q.a.type === t),
    ])
    .filter(([, v]) => v.length)
  useEffect(() => {
    const el = rail.current?.querySelector('[aria-current="true"]')
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    show('')
  }, [pair?.key])
  if (!pair) return null
  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      show('ok')
    } catch {
      show(location.href)
    }
  }
  return (
    <>
      <div className="pairShell">
        <aside className="pairRail">
          <div className="pairQuery">
            <Search />
            <input
              type="search"
              value={query}
              onChange={(e) => filter(e.target.value)}
              aria-label={msgText('atlas.findPartsToCompare')}
              placeholder={msgText('atlas.searchByControllerIcOrModel')}
            />
          </div>
          <div className="pairItems" ref={rail}>
            {choices.map(([name, items]) => (
              <section key={name}>
                <h3>
                  {$t(name)}
                  <small>
                    {items.length} {msgText('builder.groups')}
                  </small>
                </h3>
                {items.map((q) => {
                  const [a, b] = otherName(q.a, q.b)
                  return (
                    <a
                      href={pairPath(q.a, q.b)}
                      key={q.key}
                      data-pair-link={q.key}
                      aria-current={q.key === pair.key}
                    >
                      <span>{$t(groupName(q))}</span>
                      <strong>{$t(a)}</strong>
                      <em>{$t(b)}</em>
                      <ChevronRight />
                    </a>
                  )
                })}
              </section>
            ))}
            {!rows.length && (
              <button onClick={() => filter('')}>{msgText('atlas.noMatchesClearSearch')}</button>
            )}
          </div>
        </aside>
        <select
          className="pairChoice"
          aria-label={msgText('atlas.changeComparison')}
          value={pair.key}
          onChange={(e) => {
            const q = pairs.find((a) => a.key === e.target.value)
            if (q) location.hash = pairPath(q.a, q.b)
          }}
        >
          {[4, 3].map((t) => (
            <optgroup
              key={t}
              label={t === 4 ? msgText('catalog.solidStateDrive') : msgText('catalog.memory')}
            >
              {pairs
                .filter((e) => e.a.type === t)
                .map((q) => (
                  <option key={q.key} value={q.key}>
                    {$t(q.facts[0]?.label)} · {$t(otherName(q.a, q.b).join(' / '))}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <PairPanel {...{ pair, select, asset }} />
      </div>
      <footer className="pairBar">
        <button onClick={() => setModal('atlas')}>
          <Grid2x2 />
          {msgText('shell.componentMap')}
        </button>
        {copy && copy !== 'ok' ? (
          <input
            aria-label={msgText('atlas.comparisonLink')}
            readOnly
            onFocus={(e) => e.target.select()}
            value={copy}
          />
        ) : (
          <span>{msgText('atlas.selectAComponentOrSpecToOpen')}</span>
        )}
        <a href={pairPath(pair.b, pair.a)}>
          <ArrowLeftRight />
          {msgText('atlas.swapSides')}
        </a>
        <button onClick={share}>
          {copy === 'ok' ? <Check /> : <Link />}
          {copy === 'ok' ? msgText('atlas.copied') : msgText('atlas.shareComparison')}
        </button>
      </footer>
    </>
  )
}
