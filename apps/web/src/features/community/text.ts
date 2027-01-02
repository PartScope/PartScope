import { getLocale, msgText as t } from '@partscope/i18n'
import { type Stage, type Decision, type IntakeKind, type Topic } from '../../../../community/contract.ts'
export function stageLabel(stage: Stage) {
  switch (stage) {
    case 'wanted':
      return t('community.wanted')
    case 'working':
      return t('community.working')
    case 'review':
      return t('community.review')
    case 'live':
      return t('community.live')
  }
}
export function kindLabel(k: IntakeKind) {
  switch (k) {
    case 'request':
      return t('community.requestKind')
    case 'fix':
      return t('shell.fixPart')
    case 'fit':
      return t('shell.fitReport')
    case 'bug':
      return t('shell.bugReport')
    case 'feature':
      return t('shell.suggestion')
    case 'evidence':
      return t('community.evidence')
  }
}
export function decisionLabel(d: Decision) {
  switch (d) {
    case 'pending':
      return t('community.pending')
    case 'merged':
      return t('community.merged')
    case 'declined':
      return t('community.declined')
    case 'approved':
      return t('community.approved')
  }
}
export function summaryOf(topic: Topic) {
  if (topic.summary) return topic.summary
  if (topic.id === 'cooj-mq5') return t('community.mq5')
  if (topic.id === 'ncase-m3') return t('community.m3')
  return ''
}
export function date(value: number, full = false) {
  return new Date(value).toLocaleDateString(getLocale(), {
    year: full ? 'numeric' : undefined,
    month: 'short',
    day: 'numeric',
  })
}
