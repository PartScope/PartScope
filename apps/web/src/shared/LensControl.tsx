import { msgText } from '@partscope/i18n'
import { useState, useId, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw, X } from 'lucide-react'
import { maxFocal, minFocal } from '@partscope/renderer/lens'
import './lens-control.css'

const presets = [24, 35, 50, 85, 135]
export default function LensControl({
  value,
  onChange,
  initial,
  parallel = false,
  perspective,
  onOpen,
}: {
  value: number
  onChange: (value: number) => void
  initial: number
  parallel?: boolean
  perspective?: () => void
  onOpen?: () => void
}) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null),
    id = useId()
  function close() {
    setOpen(false)
    anchor.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!open) return
    const btn = anchor.current,
      box = panel.current
    if (!btn || !box) return
    const position = () => {
      if (!btn.getClientRects().length) {
        setOpen(false)
        return
      }
      const b = btn.getBoundingClientRect()
      const w = box.offsetWidth,
        h = box.offsetHeight
      const frame = btn.closest('.rig,.stage,.live-view')?.getBoundingClientRect()
      const side = frame && frame.right + w + 16 <= window.innerWidth
      const down = frame && !side && frame.bottom + h + 16 <= window.innerHeight
      const above = frame && !side && !down && frame.top >= h + 16
      const bottomSheet = !side && !down && !above && window.innerWidth < 650
      const left = bottomSheet
        ? (window.innerWidth - w) / 2
        : side
          ? frame.right + 8
          : down || above
            ? frame.right - w - 8
            : b.left - w - 9
      const top = bottomSheet
        ? window.innerHeight - h - 8
        : side
          ? b.bottom - h
          : down
            ? frame.bottom + 8
            : above
              ? frame.top - h - 8
              : b.bottom - h
      box.style.left = Math.max(8, Math.min(left, window.innerWidth - w - 8)) + 'px'
      box.style.top = Math.max(8, Math.min(top, window.innerHeight - h - 8)) + 'px'
    }
    const outside = (e: Event) => {
      if (!(e.target instanceof Node)) return
      if (!btn.contains(e.target) && !box.contains(e.target)) setOpen(false)
    }
    function keys(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    }
    position()
    box.querySelector<HTMLElement>('input, .lensPerspective')?.focus({ preventScroll: true })
    window.addEventListener('keydown', keys, true)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('focusin', outside, true)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      window.removeEventListener('keydown', keys, true)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('focusin', outside, true)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [open, parallel])
  const label = msgText('atlas.focalLength')
  const hint = label + ' · ' + (parallel ? msgText('atlas.orthographic') : value + ' mm')
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="lensTrigger icon"
        data-focal={parallel ? 'parallel' : value}
        title={hint}
        aria-label={hint}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          if (!open) onOpen?.()
          setOpen(!open)
        }}
      >
        {parallel ? (
          <span className="lensParallel">∥</span>
        ) : (
          <>
            <span>{value}</span>
            <small>mm</small>
          </>
        )}
      </button>
      {open &&
        createPortal(
          <section className="lensPopover" ref={panel} id={id} aria-label={label} role="dialog">
            <div className="lensHead">
              <strong>{label}</strong>
              {!parallel && <output htmlFor={id + '-range'}>{value} mm</output>}
              <button type="button" aria-label={msgText('atlas.closeLensControls')} onClick={close}>
                <X size={16} />
              </button>
            </div>
            {parallel ? (
              <>
                <p>{msgText('atlas.orthographicViewsKeepParallelLinesParallelSwitch')}</p>
                <button className="lensPerspective" type="button" onClick={perspective}>
                  {msgText('atlas.switchToPerspective')}
                </button>
              </>
            ) : (
              <>
                <input
                  id={id + '-range'}
                  type="range"
                  aria-label={label}
                  aria-valuetext={value + ' mm'}
                  min={minFocal}
                  max={maxFocal}
                  step="1"
                  value={value}
                  onChange={(e) => onChange(e.target.valueAsNumber)}
                />
                <div className="lensPresets">
                  {presets.map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-label={n + ' mm'}
                      aria-pressed={value === n}
                      onClick={() => onChange(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="lensFooter">
                  <span>{msgText('atlas.wide')}</span>
                  <button type="button" onClick={() => onChange(initial)}>
                    <RotateCcw size={13} />
                    {msgText('builder.restore')} {initial} mm
                  </button>
                  <span>{msgText('atlas.tele')}</span>
                </div>
              </>
            )}
          </section>,
          document.fullscreenElement || document.body,
        )}
    </>
  )
}
