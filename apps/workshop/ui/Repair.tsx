import type { Step, Ticket, Phases, ProjectLink, CrewAction, StartFeedback } from './crewTypes.ts'
import type { FormEvent } from 'react'
import { $t, msgText } from '@partscope/i18n'
import { useState } from 'react'
import { currentTasks, fourStep, stageLink } from './crewWorkflow.ts'
import {
  CircleAlert,
  ArrowUpRight,
  MessageSquareText,
  RotateCw,
  Send,
  Layers3,
  Check,
  ChevronDown,
} from 'lucide-react'

// Include a concrete next action even if the remote worker returned no code.
const help: Record<string, [string, string?, string?, string?]> = {
  collect: ['提供同型号的规格页、机械图纸或实拍，注明需要补充的尺寸和版本。', 'sources', '证据库'],
  layout: ['在原图上指出配准偏移、缺失零件或开孔位置。', 'bom', '零件标注'],
  build: ['在预览中选中问题部件，说明它和实物在形状、尺寸或安装位置上的差异。', 'model', '模型'],
  deliver: ['查看交付记录，核对仍缺少的证据和需要返工的部件。', 'review', '验收对照'],
  identify: ['核对厂商、完整料号、颜色与容量。若名称有歧义，可在新工单中填写完整型号。', 'identity', '型号'],
  official: [
    '把原厂型号页、支持页或手册链接发给资料工位。已下载的原件也可以直接加入证据库。',
    'sources',
    '证据库',
  ],
  teardown: [
    '补充同料号、同版本的拆解链接或原片。把缺少的面拍完整，保留四角、接口和能核对型号的标签。',
    'sources',
    '证据库',
  ],
  boardview: ['核对板号和修订。可补交匹配的点位图，或提供没有找到对应版本的检索依据。', 'board', '点位图'],
  facts: [
    '核对标红的候选项，保留有原文依据的值。也可以把手册页码、数值和来源发给核对工位。',
    'facts',
    '规格核对',
  ],
  register: ['核对图像朝向与实物四角。缺少完整照片时先把原片交给拆解取证，再重新标定。', 'align', '图像配准'],
  verify: [
    '检查实物版本、原始资料、尺寸和独立校准点。修订后重试，工坊将重新比对前置依据。',
    'align',
    '图像配准',
  ],
  annotate: ['指出缺失的实物或禁区，注明原片编号和大致位置。更换资料后会重新核对定位。', 'bom', '零件清单'],
  stock: ['核对器件封装、针距、朝向和版本。可提供厂商型号或已入库的版本编号。', 'stock', '公共件'],
  model: ['在预览中选中问题部件，说明与实物的差异。也可以直接发给建模工位继续修整。', 'model', '模型'],
  inspection: ['核对失败项的零件号、量规或净空。先交回对应工位修正实体，再执行检验。', 'review', '检验记录'],
  visual: [
    '对照相同视角的实拍与模型。缺原图时补入证据库，几何缺陷可直接退回建模工位。',
    'review',
    '实拍对照',
  ],
  handoff: [
    '版本已更新时需重验当前依据和检查记录。所有检验通过后，工单会重新交给你复核。',
    'review',
    '检验记录',
  ],
}
const mapping: Record<string, string> = {
  prepVerify: 'verify',
  prepAnnotate: 'annotate',
  prepStock: 'stock',
  prepModel: 'model',
}
const name = (t: Step) => mapping[t.role] || t.role
function reason(t: Step) {
  const code = t.metrics?.code
  if (code === 'STALE_CELL')
    return [
      '主工单补证后，建模副本仍在用旧资料。同步只更新本单核验依据，保留建模文件和历史版本，再从零件标注继续。',
      'sources',
      '证据库',
      '同步副本并重试',
    ]
  if (code === 'AUTH' || code === 'PERMISSION')
    return ['请在本机 Codex 确认登录和当前工位的访问权限，恢复后重试这一工序。']
  if (code === 'STALE_SCOPE' || code === 'NO_WITNESS')
    return [
      '分件引用的实拍或规格已改变。请重新核对资料，点击「重验整单」重新划定可见范围。',
      'sources',
      '证据库',
    ]
  return help[name(t)] || ['检查原始记录、补充缺少的资料后再试。']
}
export function Repair({
  ticket: p,
  phases,
  project,
  action,
  busy,
  readable,
  feedback,
}: {
  ticket: Ticket
  phases: Phases
  project: ProjectLink
  action: CrewAction
  busy: boolean
  readable: (message: string) => string
  feedback: StartFeedback
}) {
  const [key, setKey] = useState(''),
    [form, show] = useState(''),
    [notes, edit] = useState<Record<string, string>>({})
  const known = currentTasks(p).filter((t) => t.state === 'blocked')
  const prep = !fourStep(p) && p.prefab ? p.tasks.prepModel : undefined
  const held = p.state === 'blocked'
  const last = p.events?.findLast?.((v) => v.kind === 'retryStep' || v.note?.includes('已同步 r'))
  if (!known.length || ['signed', 'cancelled'].includes(p.state)) {
    return last && ['running', 'queued'].includes(p.state) ? (
      <div className="cw-recovered">
        <Check />
        {$t(readable(last.note))}
      </div>
    ) : null
  }
  const current = known.find((t) => t.role === key) || known.find((t) => mapping[t.role]) || known[0]
  if (!current) return null
  const role = current.role,
    phase = phases[role]?.label || role
  const [detail, step, title, retry] = reason(current)
  const target = role === 'register' && p.tasks.teardown?.state === 'blocked' ? 'teardown' : role
  const label = phases[target]?.label || phase
  const custom = role === 'handoff' ? 'visual' : target
  const note = notes[role] || ''
  const open = form === role
  const eligible = held && !['STALE_SCOPE', 'NO_WITNESS'].includes(current.metrics?.code ?? '')
  const issues = [
    ...new Set(
      [...(current.issues || []), ...(current.metrics?.rework || []).map((q) => q.issue)]
        .filter(Boolean)
        .map(readable),
    ),
  ]
  const saved = p.delivery && p.halt && held
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (note.trim() && (await action('feedback', { role: custom, note: note.trim() }))) {
      show('')
      edit((v) => ({ ...v, [role]: '' }))
    }
  }
  const ahead = prep && !held
  return (
    <section className="cw-hold" data-parallel={!!ahead} aria-label={msgText('workshop.resolveBlockage')}>
      <div className="cw-hold-header">
        {ahead ? <Layers3 /> : <CircleAlert />}
        <strong>
          {ahead
            ? msgText('workshop.componentFirstFullSystemPendingEvidence')
            : prep?.state === 'done'
              ? msgText('workshop.preFabricatedVisibleComponentsFullSystemAwaiting')
              : msgText('workshop.resolveBlockage')}
        </strong>
        <span>
          {known.length} {msgText('workshop.aProcessStepAwaitingHandling')}
        </span>
      </div>
      {known.length > 1 && (
        <div className="cw-hold-picks">
          {known.map((t) => (
            <button type="button" key={t.role} aria-pressed={t.role === role} onClick={() => setKey(t.role)}>
              {$t(phases[t.role]?.label || t.role)}
            </button>
          ))}
        </div>
      )}
      {saved && p.halt && p.delivery && (
        <p>
          <strong>{$t(p.halt.reason)}</strong> ·{' '}
          {p.delivery.parts
            ? msgText('workshop.partsRetained', p.delivery.parts)
            : msgText('workshop.existingMaterialsHaveBeenRetained')}
        </p>
      )}
      <p>
        <b>
          {$t(known.length === 1 && phase + ' · ')}
          {$t(issues[0] || msgText('workshop.thisStepStillRequiresReview'))}
        </b>
      </p>
      <p>{$t(detail)}</p>
      {issues.length > 1 && (
        <details>
          <summary>
            {msgText('workshop.otherwise')} {issues.length - 1} {msgText('workshop.itemCheckResult')}
          </summary>
          {issues.slice(1).map((q) => (
            <p key={q}>{$t(q)}</p>
          ))}
        </details>
      )}
      <div className="cw-actions">
        {saved && stageLink(p, 'pack') && (
          <a className="cw-primary" download href={stageLink(p, 'pack')}>
            {msgText('workshop.downloadPhasePack')}
          </a>
        )}
        {eligible && (
          <button
            className={saved ? '' : 'cw-primary'}
            disabled={busy}
            type="button"
            onClick={() => action('retry', { role, session: current.session })}
          >
            <RotateCw />
            {$t(retry || (saved ? msgText('workshop.restartARound') : msgText('workshop.retryThisProcess')))}
          </button>
        )}
        {step && p.id && (
          <a href={project(p.id, step)}>
            {msgText('shell.open')}
            {$t(title)}
            <ArrowUpRight />
          </a>
        )}
        {fourStep(p) && feedback ? (
          <button type="button" disabled={busy} onClick={() => feedback(role)}>
            <MessageSquareText />
            {msgText('workshop.addToConversation')}
          </button>
        ) : (
          p.id &&
          role !== 'identify' && (
            <button type="button" disabled={busy} aria-expanded={open} onClick={() => show(open ? '' : role)}>
              <MessageSquareText />
              {msgText('workshop.addClue')}
              <ChevronDown />
            </button>
          )
        )}
      </div>
      {open && (
        <form onSubmit={submit} className="cw-feedback">
          <label htmlFor="cw-guidance">
            {msgText('workshop.handOver')}
            {$t(phases[custom]?.label || label)} Agent
          </label>
          <textarea
            id="cw-guidance"
            maxLength={1800}
            rows={3}
            placeholder={msgText('workshop.insertDataLinkOriginalImageNumberOr')}
            value={note}
            onChange={(e) => edit({ ...notes, [role]: e.target.value })}
          />
          <small>
            {ahead
              ? msgText('workshop.submitWillPauseCurrentAssemblyRetainExisting')
              : msgText('workshop.afterSubmissionItWillBeReReviewed')}
          </small>
          <button type="submit" className="cw-primary" disabled={busy || !note.trim()}>
            <Send />
            {msgText('workshop.submitAndReVerify')}
          </button>
        </form>
      )}
    </section>
  )
}
