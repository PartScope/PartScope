// SPDX-License-Identifier: AGPL-3.0-only
import type { Inventory, BuildConfig, HardwareProduct } from '@partscope/fit/types'
import { msgText } from '@partscope/i18n'
import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Cable, ChevronRight, PcCase } from 'lucide-react'
import { useLocale } from '@partscope/i18n/react'
import { inventory } from '@partscope/fit/inventory'
import { sanitize } from '@partscope/fit/selection'
import { Photo } from './Selector.tsx'
import templates from './routes.json'
import './route-gallery.css'

const plans = templates.map((plan) => {
  const rotors = plan.config.rotors?.map((rotor) => {
    const { owner } = rotor
    if (owner !== 'cooler' && owner !== 'gpu') throw Error('Unsupported fan host')
    return { ...rotor, owner } satisfies NonNullable<BuildConfig['rotors']>[number]
  })
  return { ...plan, config: { ...plan.config, rotors } }
})
function available(index: Inventory, c: BuildConfig) {
  const ids = (['board', 'cpu', 'memory', 'drive', 'gpu', 'cooler', 'psu', 'chassis'] as const).map(
    (k) => c[k],
  )
  for (const k of ['adapters', 'fans', 'rotors'] as const) for (const item of c[k] || []) ids.push(item.id)
  return ids.every((id) => !!id && index.lookup.has(id))
}
export function routeExample(index: Inventory, id?: string) {
  const plan = plans.find((row) => row.id === id)
  return plan && available(index, plan.config) ? sanitize({ ...plan.config, routing: undefined }) : undefined
}
export default function RouteGallery({ products }: { products: HardwareProduct[] }) {
  const lang = useLocale()
  const index = useMemo(() => inventory(products), [products])
  const rows = plans.filter((r) => available(index, r.config))
  const groups = [...new Set(rows.map((r) => r.config.chassis))]
  const [choice, setChoice] = useState('')
  const name = (id: string) => index.lookup.get(id)?.name || id
  return (
    <main className="wireGallery">
      <div className="wgWrap">
        <header>
          <a href="#build">
            <ArrowLeft />
            {msgText('builder.pcBuilder')}
          </a>
          <a href={'./routing.html?lang=' + lang}>
            {msgText('builder.interactiveCableLab')}
            <ArrowUpRight />
          </a>
        </header>
        <h1>
          {msgText('builder.referenceBuilds')} <span>{rows.length}</span>
        </h1>
        <p>{msgText('builder.theseExamplesLoadAPartsListChangeA')}</p>
        <nav aria-label={msgText('builder.cases')}>
          {['', ...groups].map((id) => (
            <button key={id} onClick={() => setChoice(id)} aria-pressed={choice === id}>
              {id ? name(id) : msgText('builder.allCases')}{' '}
              <small>{id ? rows.filter((r) => r.config.chassis === id).length : rows.length}</small>
            </button>
          ))}
        </nav>
        <div className="wgGrid">
          {rows
            .filter(({ config: c }) => !choice || choice === c.chassis)
            .map(({ id, config: c, links }) => (
              <a key={id} href={'#build/routes/' + id}>
                <div className="wgTop">
                  <span>#{id}</span>
                  <Cable />
                  {links} {msgText('builder.referenceConnections')}
                  <ChevronRight />
                </div>
                <div className="wgMain">
                  <Photo Icon={PcCase} row={index.lookup.get(c.chassis)} />
                  <div>
                    <h2>{name(c.chassis)}</h2>
                    <strong>{name(c.board)}</strong>
                    <div>{name(c.gpu)}</div>
                    <div>
                      {name(c.cooler)} · {name(c.psu)}
                    </div>
                  </div>
                </div>
                <footer>
                  {[
                    c.caseProfile,
                    c.psuMount && 'PSU ' + c.psuMount,
                    c.rail,
                    c.flipRail && msgText('builder.reversedRadiator'),
                    c.flipGpuRail && msgText('builder.reversedGPURadiator'),
                    c.fans?.length && c.fans.length + msgText('builder.extraFans'),
                    c.adapters?.length && c.adapters.length + msgText('builder.cages'),
                  ]
                    .filter(Boolean)
                    .join(' · ') || msgText('builder.standardLayout')}
                </footer>
              </a>
            ))}
        </div>
        {!rows.length && <p>{msgText('builder.noMatchingHardwareInThisLibrary')}</p>}
      </div>
    </main>
  )
}
