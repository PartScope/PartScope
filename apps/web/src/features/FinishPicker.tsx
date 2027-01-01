import type { FinishTable } from '@partscope/fit/types'
import { $t, msgText } from '@partscope/i18n'
import { selectFinish } from '@partscope/fit/finishes'
import './finishes.css'
export default function FinishPicker({
  spec,
  value,
  change,
  place = '',
  mixed = false,
  title = '配色',
}: {
  spec?: FinishTable
  value?: string
  change: (id: string) => void
  place?: string
  mixed?: boolean
  title?: string
}) {
  const current = selectFinish(spec, value)
  if (!spec || !current) return null
  return (
    <div role="group" aria-label={$t(title)} className={'finishPicker ' + place}>
      <span>{$t(title)}</span>
      {spec.options.map((o) => (
        <button
          type="button"
          key={o.id}
          data-finish={o.id}
          aria-pressed={!mixed && current === o}
          title={
            o.preview ? msgText('phrases.exteriorPreviewRetailVersionUnconfirmed', o.label) : $t(o.label)
          }
          onClick={() => change(o.id)}
        >
          <i style={{ backgroundColor: o.swatch }} />
          {$t(o.label)}
          {o.preview && <small>{msgText('shell.preview')}</small>}
        </button>
      ))}
    </div>
  )
}
