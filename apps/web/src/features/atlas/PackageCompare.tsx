import type { Pair } from '@partscope/fit/types'
import { $t, msgText } from '@partscope/i18n'
import React, { useEffect, useRef, useState } from 'react'
import { ChevronDown, ExternalLink, Layers3, Minus, Plus, Scan, X } from 'lucide-react'
import './package-compare.css'
type Picture = { url: string; width: number; height: number }
type MarkLine = { text: string; family: string; weight: string }
export interface PackagePlate {
  id: string
  label: string
  parts: string[]
  relationship: string
  sample?: boolean
  source?: { owner?: string; title?: string; url?: string }
  lines?: MarkLine[]
  installedLines?: MarkLine[]
  note?: string
  installedNote?: string
  images?: Record<string, Picture>
}
const basis: Record<string, string> = {
  'same-device': '本品实拍',
  'same-package': '同封装样片',
  comparison: '其他产品参考',
  unresolved: '字样待核',
}
const layers: Record<string, string> = {
  proof: '上模微距',
  restored: '修复底材',
  ink: '参考字层',
  installedInk: '实装字层',
  side: '斜侧光',
}
function Magnifier({ plate }: { plate: PackagePlate }) {
  const images = plate.images || {},
    all = Object.keys(layers).filter((k) => images[k])
  const [tab, pick] = useState(all[0] ?? ''),
    [zoom, scale] = useState(1),
    [center, aim] = useState<Pair>([0.5, 0.5]),
    [lost, fail] = useState<string[]>([])
  const origin = images.raw,
    next = images[tab],
    drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null)
  const crop = (n: number) => Math.max(0, Math.min(1, n))
  function move(e: React.PointerEvent<HTMLDivElement>) {
    const prev = drag.current
    if (!prev || zoom <= 1) return
    const { width, height } = e.currentTarget.getBoundingClientRect()
    aim([
      crop(prev.cx - (e.clientX - prev.x) / (width * (zoom - 1))),
      crop(prev.cy - (e.clientY - prev.y) / (height * (zoom - 1))),
    ])
  }
  const image = (v: Picture | undefined, name: string, film?: boolean) =>
    v && (
      <figure>
        <figcaption>
          <span>{$t(name)}</span>
          <small>
            {$t(v.width)} × {$t(v.height)}
          </small>
        </figcaption>
        <div
          className={'pc-photo' + (film ? ' film' : '')}
          data-zoom={zoom > 1}
          onPointerDown={(e) => {
            if (zoom <= 1) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY, cx: center[0], cy: center[1] }
          }}
          onPointerMove={move}
          onLostPointerCapture={() => (drag.current = null)}
        >
          {lost.includes(v.url) ? (
            <span>{msgText('atlas.imageUnavailable')}</span>
          ) : (
            <img
              draggable="false"
              alt={$t(name)}
              src={v.url}
              onError={() => fail((a) => [...a, v.url])}
              style={{
                transform: 'scale(' + zoom + ')',
                transformOrigin: center.map((q) => q * 100 + '%').join(' '),
              }}
            />
          )}
        </div>
      </figure>
    )
  const text = tab === 'installedInk' ? plate.installedLines : tab === 'ink' ? plate.lines : null
  return (
    <>
      <section className="pc-tools">
        <div>
          {all.map((k) => (
            <button key={k} aria-pressed={tab === k} onClick={() => pick(k)}>
              {k === 'ink' && plate.relationship === 'same-device'
                ? msgText('atlas.transparentMarkings')
                : $t(layers[k])}
            </button>
          ))}
        </div>
        <div>
          <button
            title={msgText('atlas.zoomOut')}
            aria-label={msgText('atlas.zoomOut2')}
            disabled={zoom <= 1}
            onClick={() => scale(Math.max(1, zoom / 2))}
          >
            <Minus />
          </button>
          <output>{$t(zoom)}×</output>
          <button
            aria-label={msgText('atlas.zoomIn2')}
            title={msgText('atlas.zoomIn')}
            disabled={zoom >= 8}
            onClick={() => scale(zoom * 2)}
          >
            <Plus />
          </button>
          <button
            title={msgText('builder.reset')}
            aria-label={msgText('atlas.resetComparison')}
            onClick={() => {
              aim([0.5, 0.5])
              scale(1)
            }}
          >
            <Scan />
          </button>
        </div>
      </section>
      <div className="pc-images">
        {$t(
          image(
            origin,
            plate.source?.owner === 'measurement'
              ? msgText('atlas.sourceCrop')
              : plate.relationship === 'same-device'
                ? msgText('atlas.productCrop')
                : msgText('atlas.sampleCrop'),
          ),
        )}
        {$t(image(next, layers[tab] ?? tab, tab === 'ink' || tab === 'installedInk'))}
        {!next && !origin && <p>{msgText('atlas.noSourcePhotoIsAvailableForComparison')}</p>}
      </div>
      {!!text?.length && (
        <div className="pc-legend">
          {text.map((line, i) => (
            <span key={i}>
              <b>{$t(line.text)}</b> {$t(line.family)} {$t(line.weight)}
            </span>
          ))}
        </div>
      )}
    </>
  )
}
export default function PackageCompare({
  plates,
  start,
  close,
  showModel,
  sampling,
}: {
  plates: PackagePlate[]
  start?: string
  close: () => void
  showModel?: (plate: PackagePlate, asSample: boolean) => void
  sampling?: string | null
}) {
  const popup = useRef<HTMLDialogElement>(null)
  const [id, choose] = useState(start || plates[0]?.id)
  const item = plates.find((p) => p.id === id) || plates[0]
  useEffect(() => {
    const el = popup.current
    if (!el) return
    el.showModal()
    return () => el.close()
  }, [])
  if (!item) return null
  return (
    <dialog
      className="pc-dialog"
      ref={popup}
      aria-label={msgText('atlas.packageAndMarkingComparison')}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === popup.current) close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="pc-body">
        <header>
          <div>
            <small>{msgText('atlas.packageAndMarkingComparison')}</small>
            <label>
              {$t(item.label)}
              <ChevronDown />
              <select
                aria-label={msgText('atlas.changePackage')}
                value={item.id}
                onChange={(e) => choose(e.target.value)}
              >
                {plates.map((p) => (
                  <option key={p.id} value={p.id}>
                    {$t(p.label)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <span className="pc-grade" data-exact={item.relationship === 'same-device'}>
            {item.source?.owner === 'measurement'
              ? msgText('atlas.engineeringProjection')
              : $t(basis[item.relationship])}
          </span>
          <button aria-label={msgText('atlas.closePackageComparison')} onClick={close}>
            <X />
          </button>
        </header>
        <Magnifier plate={item} key={item.id} />
        <div className="pc-copy">
          {item.installedNote && <p className="pc-install">{$t(item.installedNote)}</p>}
          {item.note && <p>{$t(item.note)}</p>}
          {item.source?.url ? (
            <a href={item.source.url} target="_blank" rel="noreferrer">
              {$t(item.source.title || msgText('atlas.openSourceMaterial'))}
              <ExternalLink />
            </a>
          ) : (
            <small>{$t(item.source?.title)}</small>
          )}
        </div>
        <footer>
          <span>
            {item.parts.length} {msgText('atlas.relatedParts')}
          </span>
          {item.sample && showModel && (
            <button aria-pressed={sampling === item.id} onClick={() => showModel(item, true)}>
              {msgText('atlas.showSampleMarkings')}
            </button>
          )}
          {showModel && (
            <button className="pc-open" onClick={() => showModel(item, false)}>
              <Layers3 />
              {msgText('atlas.showInstalledPart')}
            </button>
          )}
        </footer>
      </div>
    </dialog>
  )
}
