import { msgText } from '@partscope/i18n'
import type { Intake, Kind } from '../../../community/contract.ts'

export type FeedbackKind = Kind
export type Subject =
  | { type: 'model'; name: string; version: string; part?: string; url: string; cover?: string }
  | { type: 'build'; name: string; url: string }
export type EntryPoint = {
  kind?: FeedbackKind
  query?: string
  category?: string
  evidence?: { id: string; title: string }
}
export type Draft = {
  hardware: string
  fullBuild: boolean
  description: string
  outcome: string
  reference: string
  withLink: boolean
  photo: string
}
const software = 'https://github.com/PartScope/PartScope'
const hardware = software + '-Models'
const forms = {
  request: [hardware, 'request.yml', '[Request]'],
  fix: [hardware, 'model-fix.yml', '[Model]'],
  fit: [software, 'bug.yml', '[Bug]'],
  bug: [software, 'bug.yml', '[Bug]'],
  feature: [software, 'feature.yml', '[Feature]'],
} as const

export function newDraft(query = ''): Draft {
  return {
    hardware: query.trim().slice(0, 160),
    fullBuild: false,
    description: '',
    outcome: '',
    reference: '',
    withLink: false,
    photo: '',
  }
}
export function intakeFor(
  kind: FeedbackKind,
  draft: Draft,
  subject: Subject | undefined,
  environment: string,
  category?: string,
  evidence?: EntryPoint['evidence'],
): Intake {
  const { description, reference, outcome, photo } = draft
  if (evidence)
    return {
      kind: 'evidence',
      target: evidence.id,
      description,
      reference,
      photo,
      hardware: '',
      context: '',
      link: '',
      outcome: '',
      fullBuild: false,
    }
  const model = kind === 'fix' && subject?.type === 'model' ? subject : undefined
  const fullBuild = kind === 'request' && draft.fullBuild
  const build =
    subject?.type === 'build' && (kind === 'fit' || fullBuild) && draft.withLink ? subject : undefined
  return {
    kind,
    description,
    outcome,
    photo,
    reference,
    fullBuild,
    target: '',
    hardware: model?.name || (kind === 'request' || kind === 'fix' ? draft.hardware : ''),
    context: model
      ? [model.version, model.part].filter(Boolean).join(' · ')
      : kind === 'request' && !fullBuild
        ? category || ''
        : kind === 'bug' || kind === 'fit'
          ? environment
          : '',
    link: model?.url || build?.url || '',
  }
}
export function existingIssues(kind: FeedbackKind, term = '') {
  const url = new URL(forms[kind][0] + '/issues')
  const text = term
    .trim()
    .replace(/[\r\n"]/g, ' ')
    .slice(0, 120)
  if (text) url.searchParams.set('q', 'is:issue "' + text + '"')
  return url.href
}

export function compose(
  kind: FeedbackKind,
  draft: Draft,
  context: Subject | undefined,
  environment: string,
  category?: string,
) {
  const [repo, template, prefix] = forms[kind]
  const model = kind === 'fix' && context?.type === 'model' ? context : undefined
  const build =
    (kind === 'fit' || (kind === 'request' && draft.fullBuild)) && draft.withLink && context?.type === 'build'
      ? context
      : undefined
  const item = model?.name || draft.hardware.trim()
  const details = draft.description.trim()
  const evidence = draft.reference.trim()
  const outcome = draft.outcome.trim()
  const fields: string[] = []
  const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join('\n')
  let title = details
  switch (kind) {
    case 'request':
      title = item
      fields.push(
        draft.fullBuild ? 'Complete build · 整机装配' : 'One component · 单件模型',
        join(
          item,
          !draft.fullBuild && category ? msgText('shell.requestOrigin', category) : undefined,
          build?.url,
        ),
        evidence,
        details,
      )
      break
    case 'fix':
      title = [item, details].filter(Boolean).join(' / ')
      fields.push(join(item, model?.version, model?.part, model?.url), details, evidence)
      break
    case 'fit':
      title = [msgText('builder.buildChecks'), build?.name, details].filter(Boolean).join(' / ')
      fields.push(environment, join(msgText('builder.buildChecks'), build?.url, outcome), details, evidence)
      break
    case 'bug':
      fields.push(environment, details, outcome, evidence)
      break
    case 'feature':
      fields.push(details, outcome, evidence)
      break
  }
  title = prefix + ' ' + Array.from(title.replace(/\s+/g, ' ')).slice(0, 96).join('')
  const text = join(title, ...fields.filter(Boolean).map((v) => '\n' + v))
  const url = new URL(repo + '/issues/new')
  url.searchParams.set('template', template)
  url.searchParams.set('title', title)
  fields.forEach((v, i) => {
    if (v) url.searchParams.set('field-' + (i + 1), v)
  })
  // Fall back to an explicit copy step. Never truncate a reproduction link or the report.
  const needsCopy = url.href.length > 6500
  if (needsCopy) fields.forEach((_, i) => url.searchParams.delete('field-' + (i + 1)))
  return { title, text, href: url.href, needsCopy }
}
