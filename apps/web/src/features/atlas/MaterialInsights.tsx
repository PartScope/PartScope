import type { IndexedProduct } from '../../platform/products.ts'
import type { LucideIcon } from 'lucide-react'
import { $t, msgText } from '@partscope/i18n'
import { paired } from './silicon-index.ts'
import { pairPath } from '@partscope/renderer/recipes/relations'
import { Columns2, ChevronRight, Layers3, Microchip, Boxes, Inspect } from 'lucide-react'
// Keeping links into geometry here makes the sample selector usable from
// a spec, from a chip close-up, and from the comparison table alike.
export function MaterialInsights({
  p,
  selected,
  setSelected,
  variants = [],
  select,
}: {
  p: IndexedProduct
  selected: number
  setSelected: (i: number) => void
  variants?: IndexedProduct[]
  select?: (item: IndexedProduct, filter: string[] | null, part?: number) => void
}) {
  if (!p.targets || !p.sample) return null
  const d = p.drive,
    matches = paired(p)
  const open = (n: number) => {
    setSelected(selected === n ? -1 : n)
    if (innerWidth < 881) document.querySelector('.workspace')?.scrollTo(0, 0)
  }
  const card = (
    i: number | undefined,
    title: string,
    line: string | undefined,
    sub: string | null,
    Icon: LucideIcon,
  ) =>
    i !== undefined &&
    i >= 0 && (
      <button key={i} data-inspect={i} onClick={() => open(i)} aria-pressed={selected === i}>
        <Icon />
        <span>
          <small>{$t(title)}</small>
          <b>{$t(line)}</b>
          {sub && <em>{$t(sub)}</em>}
        </span>
        <ChevronRight />
      </button>
    )
  const stack = d?.dies
  const chips = d?.hybrid
    ? [
        card(3, 'QLC 主控', p.ctl, d.channels + ' 通道', Microchip),
        card(1, '闪存', p.flash, '单颗封装', Boxes),
        card(8, '傲腾主控', 'Intel ' + d.aux, '独立端点', Microchip),
        card(9, '加速介质', '3D XPoint', '32 GB', Boxes),
        card(10, '双路分配', 'PCIe 3.0 ×2 + ×2', '查看支路', Layers3),
        card(p.stack, 'QLC 封装', stack + ' 片裸片', '折算示意', Boxes),
      ]
    : d
      ? [
          card(3, '主控', p.ctl, d.channels ? d.channels + ' 通道' : null, Microchip),
          card(
            1,
            d.cell === '3D XPoint' ? '介质' : '闪存',
            p.flash,
            d.packages
              ? d.packages + ' 颗封装'
              : d.visiblePackages
                ? '单面可见 ' + d.visiblePackages + ' 颗'
                : null,
            Boxes,
          ),
          card(p.stack, '封装剖解', stack + ' 片裸片', p.density ? p.density + ' / 片' : null, Layers3),
        ]
      : p.insights?.map(([i, role, value, note], idx) => card(i, role, value, note, idx ? Boxes : Microchip))
  return (
    <section className="sampleInfo" aria-label={msgText('atlas.sampleComponents')}>
      <div className="sampleSource">
        <span>
          <Inspect />
          {d?.inferred ? msgText('atlas.functionalAreas') : msgText('atlas.componentSample')}
        </span>
        <small>{$t(p.sample)}</small>
      </div>
      {select && variants.length > 1 && (
        <div className="variants" role="group" aria-label={msgText('atlas.sampleRevision')}>
          {variants.map((v) => (
            <button
              aria-pressed={p.id === v.id}
              key={v.id}
              onClick={() => {
                if (v.id !== p.id)
                  select(v, null, selected === p.stack ? v.stack : selected === p.rear ? v.rear : selected)
              }}
            >
              {$t(v.variant)}
            </button>
          ))}
        </div>
      )}
      <div className="chipLinks">{$t(chips)}</div>
      {matches[0] && (
        <a
          className="pairLink"
          href={pairPath(p, matches[0].b)}
          aria-label={msgText('atlas.compareComponents')}
        >
          <Columns2 />
          <span>
            {$t(
              [...new Set(matches.flatMap(({ facts }) => facts.map((t) => t.label)))].slice(0, 2).join(' · '),
            )}
          </span>
          <small>
            {matches.length} {msgText('atlas.comparisons')}
          </small>
          <ChevronRight />
        </a>
      )}
    </section>
  )
}
