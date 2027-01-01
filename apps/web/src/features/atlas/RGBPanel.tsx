import type { LedPreset, LedPick } from '@partscope/renderer/studio/types'
import type { EmitterLayout } from './EmitterMap.tsx'
import { $t, msgText } from '@partscope/i18n'
import { useState, useEffect, useRef } from 'react'
import {
  X,
  Power,
  RotateCcw,
  Pause,
  Play,
  ArrowLeftRight,
  ExternalLink,
  PanelRight,
  Info,
  Check,
  ChevronDown,
  Lightbulb,
} from 'lucide-react'
import { EmitterMap } from './EmitterMap.tsx'
import { lightProfile, basisWords } from '@partscope/renderer/studio/rgb-atlas'
import {
  changeGroups,
  effects,
  preset,
  motion,
  controllerModes,
  paletteMode,
} from '@partscope/renderer/studio/rgb-preset'
import { stripPreview } from '@partscope/renderer/studio/rgb'
import './rgb.css'

const pigments = [
  '#ff3b5a',
  '#ff9737',
  '#ffe787',
  '#7ae73a',
  '#0fe6ca',
  '#3e80ff',
  '#9863ff',
  '#ff62c0',
  '#f5f5ff',
]
function Ink({
  label,
  color,
  pick,
  change,
  active,
}: {
  label: string
  color: string
  pick: () => void
  change: (color: string) => void
  active: boolean
}) {
  const [value, set] = useState(color)
  useEffect(() => set(color), [color])
  return (
    <div className={'rgb-ink' + (active ? ' editing' : '')} onFocus={pick}>
      <input type="color" value={color} aria-label={$t(label)} onChange={(e) => change(e.target.value)} />
      <input
        className="hex-ink"
        value={value}
        maxLength={7}
        aria-label={msgText('phrases.colorValue', label)}
        spellCheck="false"
        onBlur={() => set(color)}
        onChange={(e) => {
          const v = e.target.value.trim()
          set(v)
          if (/^#?[\da-fA-F]{6}$/.test(v)) change('#' + v.replace('#', '').toLowerCase())
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
        }}
      />
    </div>
  )
}
function Slider({
  text,
  min = 0,
  max = 100,
  value,
  update,
}: {
  text: string
  min?: number
  max?: number
  value: number
  update: (n: number) => void
}) {
  const pct = (100 * (value - min)) / (max - min)
  return (
    <label className="rgb-slider">
      <span>{$t(text)}</span>
      <input
        type="range"
        aria-label={$t(text)}
        step="1"
        {...{ min, max, value }}
        style={{ '--pct': pct + '%' }}
        onChange={(e) => update(+e.target.value)}
      />
      <output>{$t(value)}%</output>
    </label>
  )
}
export function RGBPanel({
  value: s,
  layout,
  width,
  onChange,
  close,
  inspect,
  clay,
  onShow,
  stored = true,
  onDock,
}: {
  value: LedPreset
  layout?: EmitterLayout
  width?: number
  onChange: (value: LedPreset) => void
  close: () => void
  inspect: (point: LedPick | null) => void
  clay: boolean
  onShow: () => void
  stored?: boolean
  onDock?: () => void
}) {
  const info = lightProfile(s.id)
  const [selected, group] = useState(info?.groups.length === 1 ? (info.groups[0]?.id ?? '') : '')
  const [cell, spot] = useState(-1),
    [to, endpoint] = useState(false),
    [left, dock] = useState(false)
  useEffect(() => {
    onDock?.()
  }, [left, onDock])
  const el = useRef<HTMLElement>(null)
  useEffect(() => {
    const node = el.current
    if (!node) return
    const end = () => inspect(null)
    node.addEventListener('pointerleave', end)
    return () => node.removeEventListener('pointerleave', end)
  }, [inspect])
  const g = info?.groups.find((v) => v.id === selected),
    k = g || info?.groups[0]
  if (!info || !k) return null
  const v = s.groups[k.id]
  if (!v) return null
  const count = g?.count ?? 0
  const common = selected || info.groups.every((t) => s.groups[t.id]?.mode === v.mode)
  const controls = controllerModes(info)
  const preview = stripPreview(s, info.lengths)
  const controlled = Object.keys(controls).length > 0
  const multi = paletteMode(v.mode)
  const clocked = Object.values(s.groups).some((x) => x.on && motion(x.mode))
  const double = cell < 0 && ['gradient', 'flow', 'chase', 'comet'].includes(v.mode)
  const ink = cell >= 0 ? v.paint[cell] || preview?.[cell] || v.from : double && to ? v.to : v.from
  const patch = (o: Partial<LedPreset>) => onChange({ ...s, ...o })
  const zone = (change: Parameters<typeof changeGroups>[2], lit = true) =>
    onChange(changeGroups(lit ? { ...s, power: true } : s, selected, change))
  function choose(c: string, second = double && to) {
    if (cell >= 0) zone((d) => ({ on: true, paint: { ...d.paint, [cell]: c } }))
    else
      zone((d) => ({
        [second ? 'to' : 'from']: c,
        on: true,
        paint: {},
        mode: ['native', 'spectrum', 'rainbow'].includes(d.mode) || paletteMode(d.mode) ? 'solid' : d.mode,
      }))
  }
  function chooseZone(id: string) {
    group(id)
    endpoint(false)
    spot(-1)
    inspect(null)
  }
  const reset = () => {
    const defaults = preset(s.id)
    if (defaults) onChange(defaults)
    chooseZone(info?.groups.length === 1 ? (info.groups[0]?.id ?? '') : '')
  }
  const hover = (id: string, i = -1) => {
    if (s.power) inspect(id ? { group: id, index: i } : null)
  }

  return (
    <aside
      role="region"
      ref={el}
      className={'rgb-desk frosted' + (left ? ' on-left' : '')}
      aria-label={msgText('atlas.rgbLightingSimulation')}
      data-rgb={s.id}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation()
      }}
    >
      <header>
        <strong>
          <i className="rgb-disc" />
          {msgText('atlas.rgbLighting')}
        </strong>
        <button
          className="deskDock"
          title={msgText('shell.movePanel')}
          aria-label={msgText('shell.movePanel')}
          aria-pressed={left}
          onClick={() => dock(!left)}
        >
          <PanelRight />
        </button>
        <button
          title={msgText('atlas.resetLightingForThisDevice')}
          aria-label={msgText('atlas.resetLightingForThisDevice')}
          onClick={reset}
        >
          <RotateCcw />
        </button>
        <button
          className="rgb-power"
          aria-label={msgText('atlas.rgbPower')}
          title={s.power ? msgText('atlas.turnLightsOff') : msgText('atlas.turnLightsOn')}
          aria-pressed={s.power}
          onClick={() => patch({ power: !s.power })}
        >
          <Power />
        </button>
        <button
          title={msgText('atlas.closeLightingControls')}
          aria-label={msgText('atlas.closeLightingControls')}
          onClick={close}
        >
          <X />
        </button>
      </header>
      <div className="rgb-scroll">
        <div className="rgb-source">
          <b>{$t(info.summary)}</b>
          <span>{$t(Object.entries(basisWords).find(([name]) => name === info.basis)?.[1])}</span>
        </div>
        {clay ? (
          <button className="rgb-message" onClick={onShow}>
            {msgText('atlas.materialsOnlyRestoreLighting')} <Lightbulb />
          </button>
        ) : (
          (!s.power || !s.brightness) && (
            <button
              className="rgb-message"
              onClick={() => patch({ power: true, brightness: s.brightness || 100 })}
            >
              {msgText('atlas.lightsOffSelectToRestore')} <Power />
            </button>
          )
        )}
        {info.groups.length > 1 && (
          <div className="rgb-groups" role="group" aria-label={msgText('atlas.lightingGroups')}>
            {[{ id: '', name: msgText('shell.all') }, ...info.groups].map((t) => (
              <button
                key={t.id}
                aria-pressed={selected === t.id}
                onClick={() => chooseZone(t.id)}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') hover(t.id)
                }}
                onPointerLeave={() => inspect(null)}
              >
                {$t(t.name)}
              </button>
            ))}
          </div>
        )}
        {controlled && cell < 0 && (
          <>
            <div
              className="rgb-effects rgb-controller"
              role="group"
              aria-label={msgText('systems.controllerPresets')}
            >
              {Object.entries({ ...controls, solid: effects.solid }).map(([m, title]) => (
                <button
                  key={m}
                  aria-pressed={v.mode === m}
                  onClick={() => {
                    endpoint(false)
                    zone({ mode: m, on: true, paint: {} })
                  }}
                >
                  {$t(title)}
                </button>
              ))}
            </div>
            {multi && (
              <div className="rgb-row">
                <span>
                  {msgText('systems.palette')} · {(v.palette ?? 0) + 1} / 5
                </span>
                <button onClick={() => zone({ palette: ((v.palette ?? 0) + 1) % 5 })}>
                  {msgText('systems.nextPalette')}
                </button>
              </div>
            )}
          </>
        )}
        {g?.count && (
          <div className="rgb-address">
            <div className="rgb-row">
              <span>
                {cell < 0
                  ? msgText('phrases.zone', g.name ?? g.label ?? g.id, count)
                  : msgText('phrases.zoneCustomColor', cell + 1)}
              </span>
              {cell >= 0 && (
                <button
                  onClick={() => {
                    zone((d) => {
                      const paint = { ...d.paint }
                      delete paint[cell]
                      return { paint }
                    }, false)
                    spot(-1)
                  }}
                >
                  {msgText('atlas.followGroup')}
                </button>
              )}
              <button aria-pressed={cell < 0} onClick={() => spot(-1)}>
                {msgText('atlas.entireGroup')}
              </button>
            </div>
            {layout && (
              <EmitterMap
                layout={layout}
                width={width}
                inspect={inspect}
                asControl
                spot={layout.surfaces.find((q) => q.kind === 'led' && q.index === cell)?.part}
                pick={(s) => spot(s?.index ?? -1)}
              />
            )}
            <div
              className="rgb-leds"
              style={{ '--cols': g.count > 8 ? 6 : g.count }}
              role="group"
              aria-label={msgText('atlas.zoneNumber')}
            >
              {Array.from({ length: g.count }, (_, i) => {
                const ref =
                  v.mode === 'native'
                    ? info.inks[Math.round(((info.inks.length - 1) * i) / Math.max(1, count - 1))]
                    : v.mode === 'spectrum'
                      ? 'hsl(' + (i * 315) / count + ' 95% 60%)'
                      : v.from
                const mixed = double || ['flow', 'gradient', 'chase'].includes(v.mode)
                const ink =
                  preview?.[i] ||
                  v.paint[i] ||
                  (!mixed
                    ? ref
                    : 'color-mix(in srgb,' +
                      ref +
                      ',' +
                      v.to +
                      ' ' +
                      Math.round((i * 100) / Math.max(1, count - 1)) +
                      '%)')
                return (
                  <button
                    key={i}
                    style={{ '--led': ink }}
                    title={msgText('phrases.zone2', i + 1)}
                    aria-label={msgText('phrases.zone2', i + 1)}
                    aria-pressed={cell === i}
                    onClick={() => {
                      spot(cell === i ? -1 : i)
                      inspect(null)
                    }}
                    onPointerEnter={(e) => {
                      if (e.pointerType === 'mouse') hover(g.id, i)
                    }}
                    onFocus={(e) => {
                      if (e.target.matches(':focus-visible')) hover(g.id, i)
                    }}
                    onBlur={() => inspect(null)}
                    onPointerLeave={() => inspect(null)}
                    data-fixed={!!v.paint[i]}
                  >
                    {i + 1}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {selected && info.groups.length > 1 && (
          <button className="rgb-zone-switch" onClick={() => zone({ on: !v.on }, false)} aria-pressed={v.on}>
            {v.on ? msgText('builder.off') : msgText('atlas.lightUp')}
            {msgText('atlas.thisGroup')}
          </button>
        )}
        {cell < 0 && (
          <div className="rgb-effects" role="group" aria-label={msgText('atlas.lightingMode')}>
            {Object.entries(effects)
              .filter(
                ([m]) =>
                  (!controlled || !['native', 'solid'].includes(m)) &&
                  (m !== 'gradient' || s.id !== 'sn850x'),
              )
              .map(([m, title]) => (
                <button
                  key={m}
                  aria-pressed={!!common && m === v.mode}
                  onClick={() => {
                    endpoint(false)
                    zone({ mode: m, on: true, paint: {} })
                  }}
                >
                  {$t(title)}
                </button>
              ))}
          </div>
        )}
        <div className="rgb-inks">
          <Ink
            color={cell < 0 ? v.from : ink}
            pick={() => endpoint(false)}
            label={cell < 0 ? msgText('atlas.primaryColor') : msgText('atlas.zoneColor')}
            active={!double || !to}
            change={(c) => choose(c, false)}
          />
          {double ? (
            <Ink
              color={v.to}
              label={msgText('atlas.secondaryColor')}
              active={to}
              pick={() => endpoint(true)}
              change={(c) => choose(c, true)}
            />
          ) : (
            <span>
              {cell >= 0
                ? msgText('atlas.keepOtherZones')
                : v.mode === 'native' || multi || v.mode === 'rainbow'
                  ? msgText('atlas.selectingAColorSwitchesToSteadyLighting')
                  : v.mode === 'spectrum'
                    ? msgText('atlas.selectingAColorExitsTheSpectrumEffect')
                    : msgText('atlas.enterAHexColor')}
            </span>
          )}
        </div>
        <div className="rgb-swatches" role="group" aria-label={msgText('atlas.colorPresets')}>
          {(controlled && Array.isArray(info.controller?.staticColors)
            ? info.controller.staticColors.filter((x) => /^#[0-9a-f]{6}$/i.test(x)).slice(0, 11)
            : pigments
          ).map((c) => (
            <button
              key={c}
              aria-label={msgText('phrases.apply', c)}
              title={$t(c)}
              style={{ '--pigment': c }}
              onClick={() => choose(c)}
            >
              {c === ink && v.mode !== 'native' && <Check />}
            </button>
          ))}
        </div>
        <div className="rgb-sliders">
          <Slider
            text={msgText('shell.brightness')}
            value={s.brightness}
            update={(n) => patch({ brightness: n, power: true })}
          />
          <Slider
            text={msgText('builder.glow')}
            max={150}
            value={s.bloom}
            update={(n) => patch({ bloom: n })}
          />
          {clocked && (
            <>
              <Slider
                text={msgText('builder.speed')}
                min={10}
                max={200}
                value={s.speed}
                update={(n) => patch({ speed: n })}
              />
              <div className="rgb-transport">
                <button onClick={() => patch({ paused: !s.paused })} aria-pressed={s.paused}>
                  {s.paused ? <Play /> : <Pause />}
                  {s.paused ? msgText('atlas.play') : msgText('shell.pause')}
                </button>
                <button onClick={() => patch({ reverse: !s.reverse })} aria-pressed={s.reverse}>
                  <ArrowLeftRight />
                  {msgText('builder.reverse')}
                </button>
              </div>
            </>
          )}
        </div>
        <details className="rgb-info">
          <summary>
            <Info />
            {msgText('atlas.ledPositionsAndSources')}
            <ChevronDown />
          </summary>
          <p>{$t(info.notes)}</p>
          <div>
            {info.sources?.map((t) => (
              <a key={t.url} href={t.url} target="_blank" rel="noreferrer">
                {$t(t.title)}
                <ExternalLink />
              </a>
            ))}
          </div>
        </details>
        <small>
          {stored
            ? msgText('atlas.simulationSavedInThisBrowser')
            : msgText('atlas.simulationBrowserStorageUnavailable')}
        </small>
      </div>
    </aside>
  )
}
