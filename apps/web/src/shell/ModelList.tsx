import type { IndexedProduct } from '../platform/products.ts'
import { $t, msgText } from '@partscope/i18n'
import React, { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Columns2, Heart, Plus } from 'lucide-react'
import { specSheet } from '@partscope/fit/catalog-fields'

// Fixed columns per category. Use the same values in cards, sorting and comparison.
const summaries = [
  ['chipset', 'socket', 'form'],
  ['architecture', 'socket', 'cores'],
  ['gpu', 'vram', 'tgp'],
  ['kind', 'capacity', 'speed'],
  ['capacity', 'form', 'bus'],
  ['diameter', 'depth', 'bearing'],
  ['watts', 'form', 'depth'],
  ['boards', 'air', 'gpu'],
  ['type', 'size', 'fan-count'],
  ['span', 'drives', 'drive'],
  ['host', 'profile', 'length'],
  ['min', 'max', 'load'],
]

interface ListProps {
  items: IndexedProduct[]
  type: number
  current: string
  asset: (item: IndexedProduct) => string
  adding: boolean
  choose: (item: IndexedProduct) => void
  compare: string[]
  favorite: string[]
  changeCompare: (id: string) => void
  toggleFav: (id: string) => void
  results: React.RefObject<HTMLDivElement | null>
  navigateResults: React.KeyboardEventHandler<HTMLDivElement>
  empty: React.ReactNode
}
const order = (v: string | undefined) => {
  const unit = String(v).match(/^([\d.]+)\s*(TB|GB|MB)\b/i)
  if (unit) {
    const suffix = unit[2]?.toUpperCase()
    return Number(unit[1]) * (suffix === 'TB' ? 1000000 : suffix === 'GB' ? 1000 : 1)
  }
  return v
}
export function ModelList({
  items,
  type,
  current,
  asset,
  adding,
  choose,
  compare,
  favorite,
  changeCompare,
  toggleFav,
  results,
  navigateResults,
  empty,
}: ListProps) {
  const [[sort, sign], setSort] = useState<[string, number]>(['', 1])
  const keys = summaries[type] || []
  const data = useMemo(
    () =>
      items.map((item) => {
        const sheet = specSheet(item)
        const cells = keys
          .map((key) => sheet.fields.find((field) => field.key === key))
          .filter((cell) => cell !== undefined)
        return { item, cells }
      }),
    [items, keys],
  )
  const value = (row: (typeof data)[number]) =>
    sort === 'name' ? row.item.name : row.cells.find((c) => c.key === sort)?.value
  const sorted = sort
    ? [...data].sort((a, b) => {
        const x = order(value(a)),
          y = order(value(b))
        if (x == null || y == null) return Number(x == null) - Number(y == null)
        return (
          (typeof x === 'number' && typeof y === 'number'
            ? x - y
            : String(x).localeCompare(String(y), undefined, { numeric: true })) * sign
        )
      })
    : data
  const SortIcon = sign === 1 ? ArrowUp : ArrowDown
  const header = (key: string, label: string) => (
    <button
      key={key}
      type="button"
      aria-pressed={sort === key}
      onClick={() => {
        setSort([key, key === sort ? -sign : 1])
        results.current?.scrollTo(0, 0)
      }}
    >
      {$t(label)}
      {sort === key && <SortIcon size={13} />}
    </button>
  )
  return (
    <div
      className="results modelList"
      id="hardware-results"
      ref={results}
      onKeyDown={navigateResults}
      data-add={adding}
    >
      {data.length > 0 && (
        <div className="modelHead">
          {header('name', msgText('shell.model'))}
          {data[0]?.cells.map((cell) => header(cell.key, cell.label))}
        </div>
      )}
      {sorted.map(({ item: x, cells }) => (
        <div className="result modelRow" data-current={x.id === current} key={x.id} data-model={x.id}>
          <button
            type="button"
            onClick={() => choose(x)}
            className="modelOpen"
            aria-current={x.id === current ? 'true' : undefined}
          >
            <span className="modelIdentity">
              <img src={asset(x)} alt="" loading="lazy" decoding="async" />
              <span>
                <small>
                  {$t(x.brand)}
                  {x.variant && ' · ' + $t(x.variant)}
                </small>
                <b>{$t(x.name)}</b>
              </span>
            </span>
            {cells.map((cell) => (
              <span className="modelValue" key={cell.key}>
                <small>{$t(cell.label)}</small>
                {$t(cell.value ?? '—')}
              </span>
            ))}
            {adding && <Plus size={18} className="modelAdd" />}
          </button>
          {!adding && (
            <div className="modelActions">
              <button
                type="button"
                className={'icon' + (favorite.includes(x.id) ? ' lit' : '')}
                aria-label={
                  favorite.includes(x.id) ? msgText('shell.removeFromFavorites') : msgText('shell.favorite')
                }
                aria-pressed={favorite.includes(x.id)}
                onClick={() => toggleFav(x.id)}
              >
                <Heart fill={favorite.includes(x.id) ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                className={'icon' + (compare.includes(x.id) ? ' lit' : '')}
                aria-label={
                  compare.includes(x.id) ? msgText('shell.removeFromComparison') : msgText('shell.compare2')
                }
                aria-pressed={compare.includes(x.id)}
                onClick={() => changeCompare(x.id)}
              >
                {compare.includes(x.id) ? <Check /> : <Columns2 />}
              </button>
            </div>
          )}
        </div>
      ))}
      {!data.length && empty}
    </div>
  )
}
