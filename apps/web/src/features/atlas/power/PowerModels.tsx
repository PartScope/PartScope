import type { PowerModel } from './routes.ts'
import type { IndexedProduct } from '../../../platform/products.ts'
import { $t, msgText } from '@partscope/i18n'
import { isRecord } from '../../../platform/products.ts'
import { modelJSON } from '@partscope/renderer/remote'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import products, { whenCatalogChanges } from '../../../platform/data.ts'
import { ChevronRight } from 'lucide-react'

// Only read the wiring description on explicit comparison. Do not mount
// another WebGL context or download the peer's model, drawing or photos.
type Peer = { power?: PowerModel; url?: string; error?: string }
export function isPowerModel(value: unknown): value is PowerModel {
  return (
    isRecord(value) &&
    Array.isArray(value.nodes) &&
    !!value.nodes.length &&
    value.nodes.every(
      (n: unknown) =>
        isRecord(n) &&
        typeof n.id === 'string' &&
        typeof n.label === 'string' &&
        Array.isArray(n.parts) &&
        n.parts.every((p: unknown) => typeof p === 'string'),
    ) &&
    Array.isArray(value.links) &&
    value.links.every((l: unknown) => isRecord(l) && typeof l.from === 'string' && typeof l.to === 'string')
  )
}
export function usePowerModels(current: IndexedProduct, visible: boolean) {
  const revision = useSyncExternalStore(whenCatalogChanges, () =>
    products
      .filter((p) => p.type === 6)
      .map((p) => p.id + '@' + p._bundle?.version)
      .join('|'),
  )
  const choices = useMemo(
    () => products.filter((p) => p.type === 6 && p.id !== current.id && (p.power || p.viewerUrl)),
    [current, revision],
  )
  const [matches, setMatches] = useState<Record<string, Peer>>({})
  const [retry, again] = useState(0)
  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    const { signal } = controller
    const jobs = choices.filter(
      (p) => !p.power && !(matches[p.id]?.power && matches[p.id]?.url === p.viewerUrl),
    )
    async function next() {
      while (jobs.length && !signal.aborted) {
        const p = jobs.shift()
        if (!p?.viewerUrl) continue
        try {
          const entry = await modelJSON(p.viewerUrl, signal)
          if (
            !isRecord(entry) ||
            !isRecord(entry.data) ||
            entry.data.id !== p.id ||
            !isPowerModel(entry.power)
          )
            throw Error('缺少功率路径')
          const power = entry.power
          if (!signal.aborted) setMatches((prev) => ({ ...prev, [p.id]: { power, url: p.viewerUrl } }))
        } catch (reason) {
          const error = reason instanceof Error ? reason.message : String(reason)
          if (!signal.aborted) setMatches((prev) => ({ ...prev, [p.id]: { error, url: p.viewerUrl } }))
        }
      }
    }
    for (let i = 0, n = Math.min(jobs.length, 2); i < n; i++) void next()
    return () => controller.abort()
  }, [visible, choices, retry])
  return {
    options: [
      current,
      ...choices.map((p) => ({ ...p, ...(matches[p.id]?.url === p.viewerUrl ? matches[p.id] : {}) })),
    ],
    reload: () => {
      setMatches((prev) => Object.fromEntries(Object.entries(prev).filter(([, p]) => p.power)))
      again((v) => v + 1)
    },
  }
}

const columns: [string, string][] = [
  ['rectify', '整流'],
  ['pfc', '功率因数校正'],
  ['llc', '主变换'],
  ['low', '低压输出'],
]
export function PowerModels({
  models,
  current,
  active,
  part,
  onChange,
}: {
  models: ReturnType<typeof usePowerModels>
  current: IndexedProduct
  active: string
  part: string
  onChange: (id: string, part: string) => void
}) {
  const { options, reload } = models
  return (
    <div className="powerModels">
      <div className="modelHead">
        <span>{msgText('atlas.compareStage')}</span>
        {columns.map(([id, title]) => (
          <span key={id}>{$t(title)}</span>
        ))}
      </div>
      {options.map((p) => {
        const nodes = p.power?.nodes || [],
          selected = active === p.id
        const available = !!nodes.length
        const combined =
          available &&
          !nodes.some((n) => n.id === 'rectify') &&
          p.power?.links.some((l) => l.from === 'filter' && l.to === 'pfc')
        return (
          <div className="modelLine" key={p.id} data-model={p.id} data-active={selected}>
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(p.id, part)}
              disabled={!available}
              title={$t(p.brand) + ' ' + $t(p.name)}
            >
              <span>
                <b>{$t(p.name)}</b>
                <small>
                  {$t(p.brand)}
                  {current.id === p.id ? ' ' + msgText('atlas.thisModel2') : $t('')}
                </small>
              </span>
              <ChevronRight />
            </button>
            {available ? (
              columns.map(([id, title]) => {
                if (combined && id === 'rectify') return null
                const cell = nodes.find((n) => n.id === id)
                return (
                  <button
                    type="button"
                    key={id}
                    data-col={id}
                    className={id === 'pfc' && combined ? 'combined' : ''}
                    aria-label={[$t(p.name), $t(title), $t(cell?.label || msgText('atlas.unavailable'))].join(
                      ' · ',
                    )}
                    aria-pressed={selected && part === id}
                    onClick={() => onChange(p.id, id)}
                    disabled={!cell}
                  >
                    {$t(cell?.label || '—')}
                  </button>
                )
              })
            ) : (
              <div className="modelPending" role="status">
                {'error' in p && p.error
                  ? $t(
                      <>
                        <span>{msgText('atlas.architectureDataUnavailable')}</span>
                        <button onClick={reload}>{msgText('shell.retry')}</button>
                      </>,
                    )
                  : msgText('atlas.loadingArchitecture')}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
