import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Aperture, ChevronDown, Download, RotateCcw, X } from 'lucide-react'
import { msgText } from '@partscope/i18n'
import { maxFocal, minFocal } from '@partscope/renderer/lens'
import { defaultPhotography, stops, type Photography } from '@partscope/renderer/studio/photography'
import {
  outputSize,
  renderSize,
  resolutions,
  fsrModes,
  type ViewportKind,
  type FsrMode,
} from '@partscope/renderer/studio/resolution'
import './photography.css'

interface Settings {
  photography: Photography
  ev: number
  yaw: number
}
interface Props {
  viewportKind?: ViewportKind
  open: boolean
  toggle: (next: boolean) => void
  value: Settings
  change: (next: Partial<Settings>) => void
  focal: number
  initial: number
  changeFocal: (mm: number) => void
  hdr: boolean
  suspended?: boolean
  parallel?: boolean
  perspective?: () => void
  evLimit?: number
  reset?: () => void
  photo?: () => void
  children?: ReactNode
}

function Dial({
  label,
  value,
  readout,
  set,
  min = 0,
  max = 100,
  step = 1,
  disabled,
  home = 0,
  autofocus = false,
}: {
  label: string
  value: number
  readout: string
  set: (next: number) => void
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  home?: number
  autofocus?: boolean
}) {
  const id = useId()
  const reset = autofocus ? msgText('atlas.resetFocus') : msgText('atlas.resetDial', label)
  const position = (n: number) => ((n - min) / (max - min)) * 100 + '%'
  return (
    <div className="photoDial">
      <label htmlFor={id}>{label}</label>
      <div className="photoTrack">
        <div aria-hidden="true">
          <i style={{ left: position(home) }} />
        </div>
        <input
          id={id}
          style={{ backgroundSize: position(value) + ' 4px, 100% 4px' }}
          onDoubleClick={() => set(home)}
          aria-label={label}
          aria-valuetext={readout}
          disabled={disabled}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => set(e.currentTarget.valueAsNumber)}
        />
      </div>
      <button
        className={autofocus ? 'dialValue autoFocus' : 'dialValue'}
        type="button"
        disabled={disabled}
        data-default={home === value}
        title={reset}
        aria-label={reset}
        onClick={() => set(home)}
      >
        {readout}
      </button>
    </div>
  )
}

function OutputControls({
  viewport,
  mode,
  values,
  hdr,
  set,
}: {
  viewport: { width: number; height: number; dpr: number }
  mode: ViewportKind
  values: Photography
  hdr: boolean
  set: (patch: Partial<Photography>) => void
}) {
  const { resolution, fsr, sharpness } = values
  const output = outputSize(viewport.width, viewport.height, viewport.dpr, mode, resolution)
  const input = renderSize(output.width, output.height, hdr ? fsr : 'off')
  const labels: Record<FsrMode, string> = {
    off: msgText('atlas.fsrOff'),
    ultra: msgText('atlas.fsrUltra'),
    quality: msgText('atlas.fsrQuality'),
    balanced: msgText('atlas.fsrBalanced'),
    performance: msgText('atlas.fsrPerformance'),
  }
  return (
    <div className="photoSize">
      <label className="photoSelect" title={msgText('atlas.renderLimit')}>
        {msgText('atlas.renderResolution')}
        <select
          aria-label={msgText('atlas.renderResolution')}
          value={resolution}
          onChange={(e) => {
            const resolution = resolutions.find((v) => v === e.currentTarget.value)
            if (resolution) set({ resolution })
          }}
        >
          {resolutions.map((v) => (
            <option key={v} value={v}>
              {v === 'auto'
                ? msgText('atlas.resolutionAuto')
                : v === 'native'
                  ? msgText('atlas.resolutionNative')
                  : v + 'p'}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" size={14} />
      </label>
      <label className="photoSelect">
        {msgText('atlas.upscaling')}
        <select
          aria-label={msgText('atlas.upscaling')}
          disabled={!hdr}
          value={hdr ? fsr : 'off'}
          onChange={(e) => {
            const fsr = fsrModes.find((v) => v === e.currentTarget.value)
            if (fsr) set({ fsr })
          }}
        >
          {fsrModes.map((key) => (
            <option key={key} value={key}>
              {key === 'off' ? labels.off : 'FSR 1.0 · ' + labels[key]}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" size={14} />
      </label>
      {!hdr && <p>{msgText('atlas.fsrFallback')}</p>}
      {hdr && fsr !== 'off' && (
        <Dial
          label={msgText('atlas.fsrSharp')}
          value={sharpness}
          home={defaultPhotography.sharpness}
          readout={sharpness + '%'}
          set={(sharpness) => set({ sharpness })}
        />
      )}
      {viewport.width > 0 && (
        <output
          className="photoPixels"
          aria-live="polite"
          data-render={input.width + 'x' + input.height}
          data-output={output.width + 'x' + output.height}
        >
          {hdr && fsr !== 'off'
            ? msgText('atlas.fsrSize', input.width, input.height, output.width, output.height)
            : msgText('atlas.pixelSize', output.width, output.height)}
        </output>
      )}
    </div>
  )
}

// A non-modal inspector. Dock in the adjacent sidebar when there is one,
// and leave the canvas interactive so orbit and lighting can be judged together.
export function PhotographyControls({
  open,
  toggle,
  value,
  change,
  focal,
  initial,
  changeFocal,
  hdr,
  suspended,
  parallel,
  perspective,
  viewportKind = 'studio',
  evLimit = 2,
  reset,
  photo,
  children,
}: Props) {
  const id = useId()
  const [viewport, setViewport] = useState({ width: 0, height: 0, dpr: 1 })
  const body = useRef<HTMLDivElement>(null)
  const [showLens, setShowLens] = useState(false)
  function jump() {
    const list = body.current
    if (!list) return
    const target = showLens
      ? list.querySelector<HTMLElement>('.photoModes')
      : list.querySelector<HTMLElement>('.photoSize')
    if (!target) return
    list.scrollTop = showLens
      ? 0
      : list.scrollTop + target.getBoundingClientRect().top - list.getBoundingClientRect().top
    target
      .querySelector<HTMLElement>('select:enabled,button[aria-pressed=true]')
      ?.focus({ preventScroll: true })
  }
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const returnFocus = useRef(false)
  const switchPanel = useRef(toggle)
  switchPanel.current = toggle
  const { photography, ev, yaw } = value
  const { enabled, fStop, focusShift, haze } = photography
  const set = (update: Partial<Photography>) => change({ photography: { ...photography, ...update } })
  const focus =
    focusShift === 0
      ? msgText('atlas.autoFocus')
      : (focusShift < 0 ? msgText('atlas.focusNear') : msgText('atlas.focusFar')) + ' ' + Math.abs(focusShift)
  const label = msgText('atlas.cameraStudio')
  const close = () => {
    returnFocus.current = true
    switchPanel.current(false)
  }
  useLayoutEffect(() => {
    const btn = trigger.current,
      box = panel.current
    if (!open && returnFocus.current) {
      returnFocus.current = false
      btn?.focus({ preventScroll: true })
    }
    if (!open || !btn || !box) return
    const frame = btn.closest('.stage,.rig,.live-view')
    const list = body.current
    setShowLens(false)
    const canvas = frame?.querySelector<HTMLCanvasElement>('.live-camera canvas,canvas.studio3d,canvas')
    const place = () => {
      if (!btn.getClientRects().length) {
        switchPanel.current(false)
        return
      }
      if (canvas) {
        const width = canvas.clientWidth,
          height = canvas.clientHeight,
          dpr = window.devicePixelRatio || 1
        setViewport((last) =>
          last.width === width && last.height === height && last.dpr === dpr ? last : { width, height, dpr },
        )
      }
      const b = btn.getBoundingClientRect()
      const stage = frame?.getBoundingClientRect() ?? b
      const w = window.innerWidth,
        h = window.innerHeight
      const room = w - stage.right
      const fillsWidth = w <= 880 || frame?.matches('.immersive,.fitApp[data-expanded=true] .rig,.live-view')
      const sheet = (fillsWidth && w <= 880 && h > w) || w < 586
      const split = !sheet && (h <= 530 || fillsWidth)
      const side = !sheet && !split && room >= 294
      if (frame) {
        if (sheet || split) frame.setAttribute('data-camera-editor', sheet ? 'portrait' : 'landscape')
        else frame.removeAttribute('data-camera-editor')
      }
      box.dataset.place = side ? 'side' : sheet ? 'sheet' : split ? 'split' : 'floating'
      box.style.width = (sheet ? w - 16 : side ? Math.min(400, room - 16) : Math.min(330, w - 16)) + 'px'
      if (side) box.style.maxHeight = Math.max(120, h - stage.top - 16) + 'px'
      else box.style.removeProperty('max-height')
      if (list) box.dataset.clipped = String(list.scrollHeight > list.clientHeight + 2)
      const x = split
        ? w - 8 - box.offsetWidth
        : side
          ? stage.right + (room - box.offsetWidth) / 2
          : sheet
            ? 8
            : b.right - box.offsetWidth
      const y = split ? 8 : side ? stage.top + 8 : sheet ? h - 8 - box.offsetHeight : b.bottom + 8
      box.style.left = Math.max(8, Math.min(x, w - 8 - box.offsetWidth)) + 'px'
      box.style.top = Math.max(8, Math.min(y, h - 8 - box.offsetHeight)) + 'px'
    }
    const outside = (e: Event) => {
      const node = e.target
      if (!(node instanceof Element) || box.contains(node) || btn.contains(node)) return
      if (frame?.contains(node) && node.closest('canvas,.rigTools,.zoom')) return
      switchPanel.current(false)
    }
    const keys = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    place()
    box
      .querySelector<HTMLElement>('.photoDial input:enabled,.photoPerspective')
      ?.focus({ preventScroll: true })
    const resize = new ResizeObserver(place)
    resize.observe(box)
    if (frame) resize.observe(frame)
    if (list) resize.observe(list)
    box
      .querySelectorAll('.photoSize,.photoAdvanced,.photoModes,.photoLight')
      .forEach((node) => resize.observe(node))
    if (canvas) resize.observe(canvas)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    window.addEventListener('keydown', keys, true)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('focusin', outside, true)
    return () => {
      resize.disconnect()
      frame?.removeAttribute('data-camera-editor')
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('keydown', keys, true)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('focusin', outside, true)
    }
  }, [open])
  useLayoutEffect(() => {
    const list = body.current
    if (!open || !list || photography.fsr === 'off') return
    const pixels = list.querySelector<HTMLElement>('.photoPixels')
    if (!pixels || !list.querySelector('.photoSize')?.contains(document.activeElement)) return
    const overflow = pixels.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom
    if (overflow > 0) list.scrollTop += Math.ceil(overflow) + 6
  }, [open, photography.fsr])
  const effects = enabled && !suspended && !parallel && hdr
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="cameraTrigger"
        data-focal={parallel ? 'parallel' : focal}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? id : undefined}
        onClick={() => toggle(!open)}
      >
        <Aperture size={17} aria-hidden="true" />
        <span>{parallel ? msgText('atlas.orthographic') : focal + ' mm'}</span>
      </button>
      {open &&
        createPortal(
          <section
            ref={panel}
            className="photoPanel"
            id={id}
            role="dialog"
            aria-label={label}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <div className="photoHead">
              <Aperture size={18} />
              <strong>{label}</strong>
              <button type="button" className="photoJump" onClick={jump} data-back={showLens}>
                {showLens ? msgText('atlas.lensControls') : msgText('atlas.outputControls')}
                <ChevronDown size={14} />
              </button>
              <button
                type="button"
                title={msgText('atlas.resetCameraStudio')}
                aria-label={msgText('atlas.resetCameraStudio')}
                onClick={() => {
                  changeFocal(initial)
                  if (reset) reset()
                  else change({ photography: defaultPhotography, ev: 0, yaw: 0 })
                }}
              >
                <RotateCcw size={16} />
              </button>
              <button
                type="button"
                title={msgText('atlas.closeLensControls')}
                aria-label={msgText('atlas.closeLensControls')}
                onClick={close}
              >
                <X size={18} />
              </button>
            </div>
            <div
              className="photoBody"
              ref={body}
              onScroll={(e) => setShowLens(e.currentTarget.scrollTop > 2)}
            >
              <div className="photoModes" role="group" aria-label={msgText('atlas.studioLook')}>
                {[true, false].map((film) => (
                  <button
                    type="button"
                    key={String(film)}
                    aria-pressed={enabled === film}
                    onClick={() => set({ enabled: film })}
                  >
                    {film ? msgText('atlas.filmStudio') : msgText('atlas.standardStudio')}
                  </button>
                ))}
              </div>
              {parallel ? (
                <>
                  <p>{msgText('atlas.orthographicViewsKeepParallelLinesParallelSwitch')}</p>
                  <button type="button" className="photoPerspective" onClick={perspective}>
                    {msgText('atlas.switchToPerspective')}
                  </button>
                </>
              ) : (
                <>
                  <Dial
                    label={msgText('atlas.focalLength')}
                    home={initial}
                    min={minFocal}
                    max={maxFocal}
                    value={focal}
                    set={changeFocal}
                    readout={focal + ' mm'}
                  />
                  <div className="focalStops" role="group" aria-label={msgText('atlas.focalLength')}>
                    {[24, 35, 50, 85, 135].map((mm) => (
                      <button
                        key={mm}
                        type="button"
                        aria-label={mm + ' mm'}
                        aria-pressed={mm === focal}
                        onClick={() => changeFocal(mm)}
                      >
                        {mm}
                      </button>
                    ))}
                  </div>
                  {effects && (
                    <>
                      <Dial
                        label={msgText('atlas.aperture')}
                        value={stops.indexOf(fStop)}
                        home={stops.indexOf(defaultPhotography.fStop)}
                        max={stops.length - 1}
                        readout={fStop ? 'f/' + fStop : msgText('atlas.fullFocus')}
                        set={(i) => set({ fStop: stops[i] ?? fStop })}
                      />
                      <Dial
                        label={msgText('atlas.focusPlane')}
                        value={focusShift}
                        min={-100}
                        readout={fStop ? focus : '—'}
                        disabled={!fStop}
                        autofocus
                        set={(next) => set({ focusShift: next })}
                      />
                    </>
                  )}
                  {enabled && !effects && (
                    <p>{suspended ? msgText('atlas.inspectionFocus') : msgText('atlas.cameraNeedsHdr')}</p>
                  )}
                </>
              )}
              <div className="photoLight">
                <Dial
                  label={msgText('atlas.exposure')}
                  min={-evLimit}
                  max={evLimit}
                  step={0.1}
                  value={ev}
                  readout={(ev > 0 ? '+' : '') + ev.toFixed(1) + ' EV'}
                  set={(ev) => change({ ev })}
                />
                <Dial
                  label={msgText('atlas.lightDirection2')}
                  min={-180}
                  max={180}
                  value={yaw}
                  readout={yaw + '°'}
                  set={(yaw) => change({ yaw })}
                />
                {effects && (
                  <Dial
                    label={msgText('atlas.volumeHaze')}
                    value={haze}
                    home={defaultPhotography.haze}
                    readout={haze + '%'}
                    set={(haze) => set({ haze })}
                  />
                )}
              </div>
              <OutputControls
                values={photography}
                mode={viewportKind}
                viewport={viewport}
                hdr={hdr}
                set={set}
              />
              {children && (
                <details className="photoAdvanced" open={suspended || undefined}>
                  <summary>
                    {msgText('atlas.renderSettings')}
                    <ChevronDown size={16} />
                  </summary>
                  {children}
                </details>
              )}
              {photo && (
                <button type="button" className="photoExport" onClick={photo}>
                  <Download size={15} />
                  {msgText('atlas.exportPng')}
                </button>
              )}
            </div>
          </section>,
          document.body,
        )}
    </>
  )
}
