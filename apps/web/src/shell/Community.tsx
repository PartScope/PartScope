import type { LucideIcon } from 'lucide-react'
import { $t, msgText } from '@partscope/i18n'
import { useLocale } from '@partscope/i18n/react'
import React from 'react'
import {
  ArrowUpRight,
  Box,
  CodeXml,
  GitPullRequest,
  MessageSquare,
  ScanSearch,
  ClipboardPlus,
} from 'lucide-react'
import './community.css'

const program = 'https://github.com/PartScope/PartScope'
const models = program + '-Models'
const revision: unknown = import.meta.env.VITE_PARTSCOPE_REVISION
const version = typeof revision === 'string' && /^[0-9a-f]{40}$/.test(revision) ? revision : ''
function url(value: unknown, hosts?: string[]) {
  if (typeof value !== 'string' || !value) return ''
  try {
    const target = new URL(value)
    if (target.protocol !== 'https:' || target.username || target.password || target.port) return ''
    if (hosts && !hosts.includes(target.hostname)) return ''
    return target.href
  } catch {
    return ''
  }
}
const source = url(import.meta.env.VITE_PARTSCOPE_SOURCE) || program + (version ? '/tree/' + version : '')
const profiles = [
  [
    '哔哩哔哩',
    url(import.meta.env.VITE_PARTSCOPE_BILIBILI, ['space.bilibili.com', 'www.bilibili.com', 'bilibili.com']),
  ],
  ['爱发电', url(import.meta.env.VITE_PARTSCOPE_AFDIAN, ['afdian.com', 'www.afdian.com', 'afdian.net'])],
  ['X', url(import.meta.env.VITE_PARTSCOPE_X, ['x.com', 'www.x.com', 'twitter.com'])],
  ['Patreon', url(import.meta.env.VITE_PARTSCOPE_PATREON, ['www.patreon.com', 'patreon.com'])],
].filter(([, href]) => href)
const external = { target: '_blank', rel: 'noopener noreferrer' }
function Entry({
  href,
  icon: Icon,
  title,
  children,
}: {
  href: string
  icon: LucideIcon
  title: string
  children: React.ReactNode
}) {
  return (
    <a href={href} {...external}>
      <Icon aria-hidden="true" />
      <span>
        <b>{title}</b>
        <small>{children}</small>
      </span>
      <ArrowUpRight aria-hidden="true" />
    </a>
  )
}
export function Community() {
  const locale = useLocale()
  const guide = locale === 'zh-CN' ? 'CONTRIBUTING.zh-CN.md' : 'CONTRIBUTING.md'
  return (
    <div className="psCommunity">
      <section aria-label={msgText('shell.repositories')}>
        <Entry title={msgText('shell.sourceForThisVersion')} icon={CodeXml} href={source}>
          AGPL-3.0-only{version ? ' · ' + version.slice(0, 8) : ''}
        </Entry>
        <Entry
          title={msgText('shell.hardwareModels')}
          icon={Box}
          href={'https://partscope-models.madtom.us/?lang=' + locale}
        >
          {msgText('shell.originalWorkCcBySa40')}
        </Entry>
      </section>
      <h3>{msgText('shell.getInvolved')}</h3>
      <section aria-label={msgText('shell.getInvolved')}>
        <Entry
          title={msgText('shell.requestAModel')}
          icon={ClipboardPlus}
          href={models + '/issues/new?template=request.yml'}
        >
          {msgText('shell.suggestAComponentOrACompleteBuild')}
        </Entry>
        <Entry
          title={msgText('shell.reportAModelIssue')}
          icon={ScanSearch}
          href={models + '/issues/new?template=model-fix.yml'}
        >
          {msgText('shell.flagADimensionGeometryOrFitError')}
        </Entry>
        <Entry
          title={msgText('shell.contributeAModel')}
          icon={GitPullRequest}
          href={models + '/blob/main/' + guide}
        >
          {msgText('shell.modelingGuideChecksAndReview')}
        </Entry>
        <Entry title={msgText('shell.discussions')} icon={MessageSquare} href={program + '/discussions'}>
          {msgText('shell.askQuestionsAndShareBuilds')}
        </Entry>
      </section>
      <p>{msgText('shell.githubIssuesArePublicLeaveOutContact')}</p>
      {profiles.length > 0 && (
        <div className="psProfiles">
          {profiles.map(([name, href]) => (
            <a key={name} href={href} {...external}>
              {$t(name)}
              <ArrowUpRight />
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
