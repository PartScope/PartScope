import { $t, msgText } from '@partscope/i18n'
import React from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { browseButtons } from '../../shared/navigation.js'
import './case-profile.css'

export function CaseProfileSelect({ profile, choose }) {
  if (!profile || profile.options.length < 2) return null
  return (
    <div className="stageProfile" title={$t(profile.active.note || profile.active.label)}>
      <select
        aria-label={msgText('atlas.caseLayout')}
        aria-description={profile.active.note && $t(profile.active.note)}
        value={profile.active.id}
        onChange={(e) => choose(e.target.value)}
      >
        {profile.options.map(({ id, label }) => (
          <option key={id} value={id}>
            {$t(label)}
          </option>
        ))}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </div>
  )
}

export function CaseEditionSelect({ profile, choose, compact=false }) {
  const e=profile?.edition
  if(!e || typeof choose!=='function')return null
  const title=msgText('phrases.caseEdition')
  const select=(
    <div className="stageProfile editionSelect" title={$t(e.note||e.label)}>
      <span className="editionSwatch" data-finish={e.finish} data-front={e.front} aria-hidden="true"/>
      <select aria-label={title} value={e.id} onChange={event=>choose(event.target.value)}>
        {profile.editions.map(item=><option value={item.id} key={item.id}>{$t(item.label)}</option>)}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </div>
  )
  if(compact)return select
  return (
    <section className="editionCard" aria-label={title}>
      <div className="caseProfileHeading">
        <strong>{title}</strong>
        <span>{e.dimensions.join(' × ')} mm</span>
      </div>
      {select}
      <div className="editionFoot" aria-live="polite">
        {e.note&&<span>{$t(e.note)}</span>}
        {/^https:\/\//i.test(e.url)&&<a href={e.url} rel="noopener noreferrer" target="_blank">{e.sku}<ExternalLink size={12}/></a>}
      </div>
    </section>
  )
}

export function CaseProfileNote({ profile }) {
  if (!profile) return null
  const { note, url } = profile.active
  const source = /^https:\/\//i.test(url || '')
  if (!note && !source) return null
  return (
    <p className="caseProfileNote" aria-live="polite">
      {note && $t(note)}
      {source && (
        <a href={url} rel="noopener noreferrer" target="_blank">
          {msgText('atlas.layoutReference')}
          <ExternalLink size={13} />
        </a>
      )}
    </p>
  )
}

export function CaseProfilePicker({ profile, choose, onExample }) {
  if (!profile) return null
  const title = msgText('atlas.caseLayout')
  return (
    <section className="caseProfilePicker" aria-label={title}>
      <div className="caseProfileHeading">
        <strong>{title}</strong>
        {onExample && (
          <button type="button" onClick={onExample} title={msgText('fit.replaceThePartsListWithThisLayout')}>
            {msgText('fit.useExampleBuild')}
          </button>
        )}
      </div>
      <div role="group" aria-label={title} onKeyDown={browseButtons}>
        {profile.options.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            data-case-profile={id}
            aria-pressed={id === profile.active.id}
            onClick={() => choose(id)}
          >
            {$t(label)}
          </button>
        ))}
      </div>
      <CaseProfileNote profile={profile} />
    </section>
  )
}
