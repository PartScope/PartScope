import type { CustomMark, IndexedProduct } from '../platform/products.ts'
import { $t, msgText, getLocale } from '@partscope/i18n'
import React from 'react'
import registeredMarks from './brands.json'
import { productBrands } from './brand-key.ts'
import './vendor.css'

// The URLs are bundled locally. Only the marks used on screen are requested.
const marks: Record<string, { file: string; cn?: string; w: number; tone?: string }> = registeredMarks
const assets = import.meta.glob<string>('./marks/*.{svg,png,jpg,webp}', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
})

function Mark({ entry, custom }: { entry: { key: string; name: string }; custom?: CustomMark | null }) {
  const { key, name } = entry
  const mark = Object.hasOwn(marks, key) ? marks[key] : undefined
  const registered = mark?.file && assets['./marks/' + mark.file]
  const [failed, fail] = React.useState<string[]>([])
  const src = [custom?.src, registered].find((url) => !!url && !failed.includes(url))
  const local = src && src === custom?.src
  const label = $t(name)
  const width = local ? Math.max(24, Math.min(128, Number(custom.width) || 84)) : mark?.w
  const tone = local ? (custom.tone === 'color' ? 'color' : 'mono') : mark?.tone || 'mono'
  return src ? (
    <img
      className={'vendor ' + tone}
      data-vendor={key}
      width={width}
      height="28"
      src={src}
      alt={label}
      title={label}
      onError={() => fail((prev) => [...prev, src])}
    />
  ) : (
    <b className="vendorFallback" data-vendor={key}>
      {label}
    </b>
  )
}

export function Vendor({ p }: { p: IndexedProduct }) {
  const entries = productBrands(p, marks)
  const custom = p.brandMark
  const names = entries.map(({ name, key }, i) =>
    getLocale() === 'en' ? $t(name) : (!i && custom?.cn) || marks[key]?.cn || name,
  )
  const title = names.join(' × ')
  const showCaption = getLocale() !== 'en' && names.some((name, i) => name !== entries[i]?.name)
  const sample = p._bundle?.scope === 'local'
  return (
    <div className="vendorGroup" title={title}>
      <div className="vendorMarks">
        {entries.map((entry, i) => (
          <React.Fragment key={entry.key}>
            {i > 0 && (
              <span className="vendorJoin" aria-hidden="true">
                ×
              </span>
            )}
            <Mark entry={entry} custom={i === 0 ? custom : null} />
          </React.Fragment>
        ))}
      </div>
      {showCaption && <span className="vendorName">{title}</span>}
      {sample && <span className="vendorSample">{msgText('shell.localSample')}</span>}
    </div>
  )
}
