import type { SelectorProps, Adjust } from './types.ts'
import type { AssemblyDevice } from '@partscope/renderer/assembly/types'
import type { StudioPreset } from '@partscope/renderer/assembly/sync'
import { $t, msgText } from '@partscope/i18n'
import React from 'react'
import { Aperture, CirclePower, Link2, Link2Off, Pause, Play, RotateCcw, ArrowLeftRight } from 'lucide-react'
import { hardwareRole, partName } from './types.ts'
import { title } from '@partscope/fit/inventory'
import { basisWords } from '@partscope/renderer/studio/rgb-atlas'
import { effects, motion } from '@partscope/renderer/studio/rgb-preset'
import { connection, studioPreset } from '@partscope/renderer/assembly/sync'
import { PixelEditor, usePixelScreen } from '../PixelDisplay.tsx'
import './light-panel.css'

function Range({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  unit = '%',
}: {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  onChange: (value: number) => void
  unit?: string
}) {
  return (
    <label className="lightTrack">
      {$t(label)}
      <input
        type="range"
        aria-label={$t(label)}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      />
      <output>
        {$t(value)}
        {$t(unit)}
      </output>
    </label>
  )
}
function Ink({ label, color, change }: { label: string; color: string; change: (v: string) => void }) {
  return (
    <label className="studioInk" title={$t(label)}>
      <i style={{ background: color }} />
      <b>{color.toUpperCase()}</b>
      <input type="color" value={color} aria-label={$t(label)} onChange={(e) => change(e.target.value)} />
    </label>
  )
}
function Device({
  device: d,
  state,
  adjust,
}: {
  device: AssemblyDevice
  state: StudioPreset
  adjust: Adjust
}) {
  const mode = connection(state, d.id)
  const set = (value: string) => {
    const devices = { ...state.devices }
    if (value === 'sync') delete devices[d.id]
    else if (value === 'off' || value === 'local') devices[d.id] = value
    else return
    adjust({ devices })
  }
  return (
    <li data-lamp={d.role} data-routing={mode}>
      <div>
        <b>
          {$t(partName(d.role))}
          {$t(d.count > 1 ? ' × ' + d.count : '')}
        </b>
        <span title={$t(d.name)}>{$t(d.name)}</span>
        <select
          aria-label={msgText('phrases.lighting', partName(d.role))}
          value={mode}
          onChange={(e) => set(e.target.value)}
        >
          {state.sync && <option value="sync">{msgText('builder.sync')}</option>}
          <option value="local">{msgText('builder.perPart')}</option>
          <option value="off">{msgText('builder.off')}</option>
        </select>
      </div>
      <details>
        <summary>
          {$t(
            [d.basis && Object.entries(basisWords).find(([id]) => id === d.basis)?.[1], d.summary]
              .filter(Boolean)
              .join(' · ') || msgText('builder.viewLightingZones'),
          )}
        </summary>
        <p>{$t(d.groups?.map((g) => g.name + (g.count ? ' × ' + g.count : '')).join(' / '))}</p>
        {d.notes && <p>{$t(d.notes)}</p>}
      </details>
    </li>
  )
}

export default function LightPanel({ studio: s, report, result, config, adjust, setCheck }: SelectorProps) {
  const current = report?.config === config
  const list = current ? report.devices || [] : []
  const actual = list.filter((d) => d.profile)
  const links = actual.filter((d) => connection(s, d.id) === 'sync')
  const pixel = usePixelScreen(config.chassis, result.v.chassis?.pixelDisplay)
  const active = s.power && s.brightness && links.length > 0
  const spare = Object.keys(result.rows)
    .filter(hardwareRole)
    .filter(
      (role) => result.rows[role] && !actual.some((d) => d.role === role) && !report?.waiting?.includes(role),
    )
  const isPlaying = motion(s.mode)
  const dual = ['flow', 'gradient', 'chase'].includes(s.mode)
  const changed = Object.keys(s.devices).length > 0
  return (
    <section aria-label={msgText('builder.studio')} className="benchStudio">
      <div className="lightPart">
        <div className="lightHeading">
          <h3>
            <i className="rgbSeal" />
            {msgText('builder.rgbSync')}
          </h3>
          <button
            className="lightPower"
            role="switch"
            aria-label={msgText('builder.masterLightingSwitch')}
            aria-checked={s.power}
            onClick={() => adjust({ power: !s.power })}
          >
            <CirclePower />
            {s.power ? msgText('builder.on') : msgText('builder.off')}
          </button>
        </div>
        <div className="routeMode">
          <button aria-pressed={s.sync} onClick={() => adjust({ sync: true })}>
            <Link2 />
            {msgText('builder.syncAll')}
          </button>
          <button aria-pressed={!s.sync} onClick={() => adjust({ sync: false })}>
            <Link2Off />
            {msgText('builder.perPart2')}
          </button>
        </div>
        <p className="studioHint" aria-live="polite">
          {!current || report.waiting.length
            ? msgText('builder.detectingInstalledLightingZones')
            : !actual.length
              ? msgText('builder.installedPartsHaveNoAdjustableLightingZones')
              : !s.power
                ? msgText('builder.allConnectedLightingZonesAreOff')
                : !s.sync
                  ? msgText('builder.usesEffectsAndZonesSetForIndividual')
                  : links.length
                    ? msgText(
                        'phrases.syncedCategories',
                        links.length,
                        links.map((d) => partName(d.role)).join('、'),
                      )
                    : msgText('builder.setADeviceBelowToSync')}
        </p>
        {actual.length > 0 && (
          <>
            {s.sync && (
              <fieldset disabled={!s.power} className="lightStyles">
                <div className="modes">
                  {(['solid', 'gradient', 'breath', 'flow', 'spectrum', 'chase', 'native'] as const).map(
                    (mode) => (
                      <button
                        key={mode}
                        aria-pressed={s.mode === mode}
                        onClick={() => adjust({ mode, paused: false })}
                      >
                        {$t(effects[mode])}
                      </button>
                    ),
                  )}
                  <button
                    title={msgText('builder.resetEffectsAndColors')}
                    aria-label={msgText('builder.resetEffectsAndColors')}
                    onClick={() => {
                      const { mode, from, to, speed, reverse, paused, bloom, brightness } = studioPreset()
                      adjust({ mode, from, to, speed, reverse, paused, bloom, brightness })
                    }}
                  >
                    <RotateCcw />
                  </button>
                </div>
                {!['native', 'spectrum'].includes(s.mode) && (
                  <div className="studioDye">
                    <Ink
                      label={msgText('builder.primaryColor')}
                      color={s.from}
                      change={(from) => adjust({ from })}
                    />
                    {dual && (
                      <>
                        <button
                          title={msgText('builder.swapColors')}
                          onClick={() => adjust({ from: s.to, to: s.from })}
                        >
                          <ArrowLeftRight />
                        </button>
                        <Ink
                          label={msgText('builder.secondaryColor')}
                          color={s.to}
                          change={(to) => adjust({ to })}
                        />
                      </>
                    )}
                    {!dual &&
                      ['#ff4f54', '#ffbf5c', '#f8faff', '#27ffcb', '#4585ff', '#ab6dff'].map((c) => (
                        <button
                          key={c}
                          aria-label={msgText('phrases.select3', c)}
                          className="quickDye"
                          style={{ '--dye': c } as React.CSSProperties}
                          onClick={() => adjust({ from: c })}
                        />
                      ))}
                  </div>
                )}
              </fieldset>
            )}
            <Range
              label={msgText('shell.brightness')}
              value={s.brightness}
              onChange={(brightness) => adjust({ brightness })}
            />
            <Range
              label={msgText('builder.glow')}
              value={s.bloom}
              max={150}
              onChange={(bloom) => adjust({ bloom })}
            />
            {s.sync && isPlaying && (
              <>
                <Range
                  label={msgText('builder.speed')}
                  value={s.speed}
                  min={10}
                  max={200}
                  onChange={(speed) => adjust({ speed })}
                />
                <div className="lightPlay">
                  <button disabled={!active} onClick={() => adjust({ paused: !s.paused })}>
                    {s.paused ? <Play /> : <Pause />}
                    {s.paused ? msgText('shell.resume') : msgText('shell.pause')}
                  </button>
                  {s.mode !== 'breath' && (
                    <button aria-pressed={s.reverse} onClick={() => adjust({ reverse: !s.reverse })}>
                      <ArrowLeftRight />
                      {msgText('builder.reverse')}
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
      {pixel && (
        <div className="lightPart">
          <PixelEditor key={config.chassis} master={s.power} screen={pixel} />
        </div>
      )}
      <div className="lightPart">
        <div className="lightHeading">
          <h3>
            {msgText('builder.installedParts')}{' '}
            <small>
              {actual.length} {msgText('builder.adjustableCategories')}
            </small>
          </h3>
          {changed && (
            <button onClick={() => adjust({ devices: {}, sync: true })}>
              {msgText('builder.restoreSync')}
            </button>
          )}
        </div>
        {!!actual.length && (
          <ul className="lightingDevices">
            {actual.map((d) => (
              <Device key={d.role} device={d} state={s} adjust={adjust} />
            ))}
          </ul>
        )}
        {!!spare.length && (
          <details className="spareParts">
            <summary>
              {msgText('builder.noLightingControl')} {spare.length} {msgText('builder.categories2')}
            </summary>
            {spare.map((role) => {
              const row = result.rows[role]
              if (!row) return null
              const why = result.unplaced.has(role)
                ? msgText('builder.notInstalled2')
                : report?.bad?.includes(role)
                  ? msgText('builder.loadFailed')
                  : list.some((d) => d.role === role)
                    ? msgText('builder.noAdjustableZones')
                    : report?.proxies?.includes(role)
                      ? msgText('builder.dimensionsOnly')
                      : msgText('builder.notLoadedInThisView')
              return (
                <p key={role} title={$t(row.name)}>
                  <span>
                    {$t(title[role])} · {$t(row.name)}
                  </span>
                  <b>{$t(why)}</b>
                </p>
              )
            })}
          </details>
        )}
      </div>
      <div className="lightPart">
        <div className="lightHeading">
          <h3>
            <Aperture />
            {msgText('builder.photoStudio')}
          </h3>
          <button onClick={() => adjust({ ev: 0, yaw: 0 })}>{msgText('builder.resetLighting')}</button>
        </div>
        <div className="routeMode">
          {[
            ['studio', msgText('builder.fullDetail')],
            ['compact', msgText('builder.lightweight')],
          ].map(([id, label]) => (
            <button key={id} aria-pressed={s.quality === id} onClick={() => adjust({ quality: id })}>
              {$t(label)}
            </button>
          ))}
        </div>
        <Range
          label={msgText('builder.exposure')}
          min={-1.5}
          max={1.5}
          step={0.1}
          unit=" EV"
          value={s.ev}
          onChange={(ev) => adjust({ ev })}
        />
        <Range
          label={msgText('builder.lightAngle')}
          min={-180}
          max={180}
          unit="°"
          value={s.yaw}
          onChange={(yaw) => adjust({ yaw })}
        />
        <p className="studioHint">
          {s.quality === 'studio'
            ? msgText('builder.fullModelsWithAdjustableFocalLengthIn')
            : msgText('builder.usesLighterMeshesWhileKeepingFullLighting')}
          {msgText('builder.changingQualityReloadsTheScene')}
        </p>
      </div>
      <p className="studioFoot">{msgText('builder.simulationOnlySettingsStayOnThisDevice')}</p>
      <button className="backToView" onClick={() => setCheck(false)}>
        {msgText('builder.backToBuild')}
      </button>
    </section>
  )
}
