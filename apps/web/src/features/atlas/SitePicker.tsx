import { $t, msgText } from '@partscope/i18n'
import { ChevronLeft, ChevronRight, FlipHorizontal2 } from 'lucide-react'

type Site = { n: number; part: number; back: boolean; faceIndex: number; name: string }
// Stable ordinal navigation is deliberately separate from reference
// designators. Where the component side is known, all labels say which
// side is being read. Never infer channel, rank or die number from XY.
export function SitePicker({
  group,
  site,
  part,
  pick,
}: {
  group: { role: string; name: string; items: Site[] }
  site?: Site | null
  part: number
  pick: (part: number, slot?: string, n?: number) => void
}) {
  const vacancy = group.role === 'vacancy'
  const list = group.items
  const idx = site ? site.n - 1 : -1
  const firstFace = list.findIndex((s) => s.part === part)
  const back = (site || list[firstFace])?.back
  const face = list.filter((s) => s.back === back)
  const other = list.filter((s) => s.back !== back)
  const to = (slot: Site | undefined) => slot && pick(slot.part, '', slot.n)
  const change = (dir: number) => {
    const next =
      idx < 0 ? (dir === 1 ? firstFace : (face.at(-1)?.n ?? 0) - 1) : (idx + dir + list.length) % list.length
    to(list[next])
  }
  return (
    <div className="siteNav" role="group" aria-label={msgText('atlas.inspectIndividually')}>
      <button
        className="siteGroup"
        aria-pressed={!site}
        title={msgText('atlas.backToGroupDetail')}
        onClick={() => pick(part)}
      >
        {msgText('atlas.entireGroup')}
      </button>
      {other.length ? (
        <button
          className="siteFlip"
          aria-label={msgText(
            'phrases.flipTo2',
            back ? msgText('atlas.front') : msgText('builder.back'),
            group.name,
          )}
          title={msgText(
            'phrases.viewOnThe',
            back ? msgText('atlas.front') : msgText('builder.back'),
            other.length,
            vacancy ? ' ' + msgText('builder.groups') : ' ' + msgText('atlas.leds'),
          )}
          onClick={() => to(other[(site?.faceIndex || 1) - 1] || other[0])}
        >
          <FlipHorizontal2 />
          {back ? msgText('builder.back') : msgText('atlas.front')}
        </button>
      ) : (
        <span>{back ? msgText('builder.back') : msgText('atlas.front')}</span>
      )}
      <button
        type="button"
        className="jumpSite"
        title={vacancy ? msgText('atlas.previousFootprint') : msgText('atlas.previousIc')}
        aria-label={vacancy ? msgText('atlas.previousFootprint') : msgText('atlas.previousIc')}
        onClick={() => change(-1)}
      >
        <ChevronLeft />
      </button>
      <div className="siteNumbers">
        {face.map((s) => (
          <button
            type="button"
            aria-label={$t(s.name)}
            title={$t(s.name)}
            key={s.n}
            data-seq={s.n}
            aria-pressed={s.n === site?.n}
            onClick={() => to(s)}
          >
            {$t(s.faceIndex)}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="jumpSite"
        title={vacancy ? msgText('atlas.nextFootprint') : msgText('atlas.nextIc')}
        aria-label={vacancy ? msgText('atlas.nextFootprint') : msgText('atlas.nextIc')}
        onClick={() => change(1)}
      >
        <ChevronRight />
      </button>
    </div>
  )
}
