import { $t } from '@partscope/i18n'
import React from 'react'
import { ChevronDown, ExternalLink } from 'lucide-react'
import { browseButtons } from '../../shared/navigation.js'
import './case-profile.css'

export function CaseProfileSelect({ profile, choose }) {
  if (!profile || profile.options.length < 2) return null
  return (
    <div className="stageProfile" title={$t(profile.active.note || profile.active.label)}>
      <select
        aria-label={$t('机箱装法')}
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
          {$t('装法依据')}
          <ExternalLink size={13} />
        </a>
      )}
    </p>
  )
}

export function CaseProfilePicker({ profile, choose, onExample }) {
  if (!profile) return null
  const title = $t('机箱装法')
  return (
    <section className="caseProfilePicker" aria-label={title}>
      <div className="caseProfileHeading">
        <strong>{title}</strong>
        {onExample && (
          <button type="button" onClick={onExample} title={$t('替换为此装法的整机清单，可撤销')}>
            {$t('套用装机示例')}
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
