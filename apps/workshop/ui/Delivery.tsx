import { $t, msgText } from '@partscope/i18n'
import { useState } from 'react'
import {
  ChevronRight,
  ShieldCheck,
  PackageCheck,
  Package,
  History,
  FileCheck2,
  CircleDashed,
  Files,
  BookOpen,
} from 'lucide-react'
import {
  Main,
  Inspector,
  Section,
  Note,
  Pill,
  Button,
  Input,
  Toggle,
  DownloadBtn,
  KeyVal,
  Modal,
  Ext,
  useDesk,
} from './common'
import { get, projectUrl, when } from './api'
function nextVersion(v?: string) {
  if (!v) return '1.0.0'
  const [x, y, z = 0] = v.split('.').map(Number)
  return [x, y, z + 1].join('.')
}
function Handoff() {
  const { snap, go, setModal } = useDesk()
  const blocked = snap.audit.stages.filter((s) => s.id !== 'release' && s.count)
  return (
    <Section
      title={msgText('workshop.preDeliveryCheck')}
      action={
        <button type="button" className="link" onClick={() => setModal('checks')}>
          {msgText('workshop.reviewAllItems')} <ChevronRight size={14} />
        </button>
      }
    >
      {blocked.length ? (
        <div className="handoff">
          {blocked.map((s) => {
            const issue = snap.audit.issues.find((i) => i.stage === s.id)
            return (
              <button key={s.id} type="button" onClick={() => go(s.id, issue?.target)}>
                <CircleDashed size={16} />
                <b>{$t(s.label)}</b>
                <span>{$t(s.first)}</span>
                <Pill type="warn">
                  {$t(s.count)} {msgText('workshop.item')}
                </Pill>
                <ChevronRight size={16} />
              </button>
            )
          })}
        </div>
      ) : (
        <Note type="ok">{msgText('workshop.fromModelToPerViewAcceptanceThe')}</Note>
      )}
      {blocked.length > 0 && <p className="dim">{msgText('workshop.clickAnItemToReturnToThe')}</p>}
    </Section>
  )
}
function Approval() {
  const { doc, policy, snap, run, busy } = useDesk()
  const a = snap.audit,
    prev = doc.approval
  const [by, setBy] = useState(''),
    [note, setNote] = useState(''),
    [checks, setChecks] = useState<Record<string, boolean>>({})
  const valid = by.trim() && note.trim() && Object.keys(policy.reviews).every((k) => checks[k])
  if (a.ready && prev)
    return (
      <Section
        title={msgText('workshop.currentRevisionHasBeenApproved')}
        action={<Pill type="ok">r{$t(snap.rev)}</Pill>}
      >
        <div className="signLine">
          <ShieldCheck size={22} />
          <strong>{$t(prev.by)}</strong>
          <span className="dim">{$t(when(prev.at))}</span>
        </div>
        <p className="releaseMemo">{$t(prev.note)}</p>
        <small className="dim">{msgText('workshop.whenChangesOccurToDocumentationPhysicalInventory')}</small>
      </Section>
    )
  return (
    <Section
      title={msgText('workshop.manualSignOff')}
      action={
        <Pill>
          {Object.values(checks).filter(Boolean).length} / {Object.keys(policy.reviews).length}
        </Pill>
      }
    >
      {prev && <Note type="warn">{msgText('workshop.lastSignOffHasExpiredPleaseUse')}</Note>}
      <div className="releaseChecks">
        {Object.entries(policy.reviews).map(([key, label]) => (
          <Toggle key={key} checked={checks[key]} onChange={(v) => setChecks((c) => ({ ...c, [key]: v }))}>
            {$t(label)}
          </Toggle>
        ))}
      </div>
      <Input
        label={msgText('workshop.signOffPerson')}
        value={by}
        onChange={setBy}
        required
        placeholder={msgText('workshop.nameOrDesignation')}
        maxLength={90}
      />
      <Input
        label={msgText('workshop.acceptanceNotes')}
        value={note}
        onChange={setNote}
        required
        textarea
        rows={3}
        placeholder={msgText('workshop.recordTheScopeOfThisVersionS')}
        maxLength={800}
      />
      <div className="actions wrap">
        <Button
          kind="primary"
          icon={ShieldCheck}
          disabled={!valid || !!busy}
          onClick={() => run('sign', { by, note, digest: a.stamp, checklist: checks })}
        >
          {doc.sandbox ? msgText('workshop.signOffExerciseResults') : msgText('workshop.confirmAndSignOff')}
        </Button>
        <small className="dim">{msgText('workshop.recordedToLocalDatabase')}</small>
      </div>
    </Section>
  )
}
function CreatePackage() {
  const { doc, snap, run, busy } = useDesk()
  const versions = snap.releases.versions
  const [v, setV] = useState(() => nextVersion(versions[0]?.version))
  const exists = versions.some((x) => x.version === v)
  const valid = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(v)
  return (
    <Section
      title={
        doc.sandbox
          ? msgText('workshop.generateDrillPack')
          : msgText('workshop.generateStandaloneDisplayPackage')
      }
    >
      <p className="dim">{msgText('workshop.generateAStaticSiteContainingAViewer')}</p>
      <div className="packForm">
        <Input
          label={msgText('workshop.versionNumber')}
          value={v}
          onChange={setV}
          placeholder="1.0.0"
          maxLength={20}
          required
        />
        <Button
          kind="primary"
          icon={Package}
          disabled={!!busy || exists || !valid}
          onClick={async () => {
            const result = await run('publish', { version: v })
            if (result) setV(nextVersion(v))
          }}
        >
          {msgText('workshop.generateVersion')}
        </Button>
      </div>
      {exists ? (
        <Note type="warn">{msgText('workshop.versionAlreadyExistsPleaseUseANew')}</Note>
      ) : !valid ? (
        <small>{msgText('workshop.enterThreeDigitsSuchAs10')}</small>
      ) : null}
    </Section>
  )
}
function Versions() {
  const { doc, snap, notify, busy, run } = useDesk()
  const { versions, active, log } = snap.releases
  const [confirm, setConfirm] = useState<string | null>(null),
    [checks, set] = useState<Record<string, string>>({})
  async function verify(v: string) {
    set((c) => ({ ...c, [v]: '校验中…' }))
    try {
      const result = await get<{ count: number }>('projects/' + doc.id + '/verify/' + v)
      set((c) => ({ ...c, [v]: result.count + ' 份文件一致' }))
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      notify(e.message, 'error')
      set((c) => ({ ...c, [v]: '校验失败' }))
    }
  }
  return (
    <Section
      title={msgText('workshop.localVersion')}
      action={
        active && <Ext url={'/preview/' + doc.id + '/active/'}>{msgText('workshop.openActiveVersion')}</Ext>
      }
    >
      {!versions.length ? (
        <p className="dim">{msgText('workshop.noVersionGeneratedYetAfterGenerationYou')}</p>
      ) : (
        versions.map((v) => {
          const on = active?.version === v.version
          return (
            <div key={v.version} className="releaseRow">
              <header>
                <PackageCheck size={18} />
                <b>v{v.version}</b>
                {on ? (
                  <Pill type="ok">{msgText('workshop.currentActivity')}</Pill>
                ) : doc.sandbox ? (
                  <Pill type="sand">{msgText('workshop.drill')}</Pill>
                ) : null}
                <span className="dim">
                  r{$t(v.rev)} · {$t(when(v.at))}
                </span>
              </header>
              <span className="mono dim hash" title={v.digest}>
                SHA-256 · {v.digest}
              </span>
              <div className="actions wrap">
                <Ext className="btn small" url={'/preview/' + doc.id + '/' + v.version + '/'}>
                  {msgText('shell.preview')}
                </Ext>
                <DownloadBtn
                  kind="small"
                  url={projectUrl(doc.id, 'zip/' + v.version)}
                  name={doc.id + '-' + v.version + (doc.sandbox ? '-sample' : '') + '.zip'}
                >
                  {msgText('workshop.downloadZip')}
                </DownloadBtn>
                <Button kind="plain small" icon={FileCheck2} onClick={() => verify(v.version)}>
                  {$t(checks[v.version] || msgText('workshop.verify2'))}
                </Button>
                {!doc.sandbox && !on && (
                  <Button kind="plain small" onClick={() => setConfirm(v.version)}>
                    {active ? msgText('workshop.switchToThisVersion') : msgText('workshop.enableVersion')}
                  </Button>
                )}
              </div>
            </div>
          )
        })
      )}
      {log.length > 0 && (
        <details className="releaseLog">
          <summary>{msgText('workshop.operationLog')}</summary>
          {log.map((x, i) => (
            <KeyVal k={x.action + ' · ' + x.target} key={i}>
              {$t(when(x.at))}
            </KeyVal>
          ))}
        </details>
      )}
      {confirm && (
        <Modal
          narrow
          title={msgText('workshop.switchActiveVersion')}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button onClick={() => setConfirm(null)}>{msgText('workshop.cancel')}</Button>
              <Button
                kind="primary"
                disabled={!!busy}
                onClick={async () => {
                  if (await run('activate', { version: confirm, expected: active?.version || '' }))
                    setConfirm(null)
                }}
              >
                {msgText('workshop.confirmEnableV')}
                {$t(confirm)}
              </Button>
            </>
          }
        >
          <p>
            {msgText('workshop.thisMachineSFixedPreviewAddressWill')}
            {$t(confirm)}。{$t(active && msgText('workshop.versionAvailable', active.version))}
            {msgText('workshop.filesHostedExternallyWillNotChange')}
          </p>
        </Modal>
      )}
    </Section>
  )
}
export function Release() {
  const { doc, snap, policy, setModal, go } = useDesk()
  const a = snap.audit
  const previewFacts = doc.facts.filter(
    (x) => x.status === 'accepted' && (!x.batch || x.batch === doc.identity.batch),
  )
  return (
    <>
      <Main
        title={msgText('workshop.delivery')}
        subtitle={doc.identity.name}
        actions={
          <Button kind="small" icon={History} onClick={() => setModal('history')}>
            {msgText('workshop.revisionHistory')}
          </Button>
        }
      >
        <div className="pageContent releaseContent">
          {doc.sandbox && <Note>{msgText('workshop.simulationProjectsGenerateTestPacksWithLabels')}</Note>}
          {!a.ready && <Handoff />}
          {a.warnings.some((w) => w.stage !== 'release') && (
            <Section title={msgText('workshop.requiresManualAttention')}>
              {a.warnings
                .filter((w) => w.stage !== 'release')
                .slice(0, 16)
                .map((w, i) => (
                  <button type="button" key={i} className="releaseWarn" onClick={() => go(w.stage, w.target)}>
                    {$t(w.message)}
                    <ChevronRight size={14} />
                  </button>
                ))}
            </Section>
          )}
          {a.canSign && <Approval key={a.stamp} />}
          {a.ready && <CreatePackage />}
          <Versions />
        </div>
      </Main>
      <Inspector
        title={msgText('workshop.deliveryScope')}
        tag={
          <Pill type={a.ready ? 'ok' : 'warn'}>
            {a.ready
              ? msgText('workshop.canPackage')
              : a.canSign
                ? msgText('workshop.pendingReview5')
                : msgText('workshop.pendingProcessing')}
          </Pill>
        }
      >
        <Section title={msgText('workshop.includedWithPackage')}>
          <KeyVal k={msgText('workshop.specificationDisplay')}>
            {msgText('workshop.acceptedRecords', previewFacts.length)}
          </KeyVal>
          <KeyVal k={msgText('workshop.modelEntity')}>{msgText('workshop.items2', a.metrics.parts)}</KeyVal>
          <KeyVal k={msgText('workshop.optionalComponents')}>
            {msgText('workshop.items2', doc.bom.parts.filter((p) => p.physical && p.hotspot).length)}
          </KeyVal>
          <p className="dim">{msgText('workshop.includeProductNameSkuHardwareVersionDimensions')}</p>
        </Section>
        <Section title={msgText('workshop.stayOnThisMachine')}>
          <p className="dim">{msgText('workshop.originalItemsOriginalLocationsAndNetworksReports')}</p>
          <Button icon={Files} kind="small" onClick={() => setModal('tools')}>
            {msgText('workshop.backupLocalDatabase')}
          </Button>
        </Section>
        <Section title={msgText('workshop.reviewEvidence')}>
          <KeyVal k={msgText('workshop.rules')}>{policy.version}</KeyVal>
          <KeyVal k={msgText('workshop.signOffSummary')} mono>
            {$t(a.stamp.slice(0, 14))}
          </KeyVal>
          <button type="button" className="link" onClick={() => setModal('guide')}>
            <BookOpen size={15} />
            {msgText('workshop.deliverySpecification')}
          </button>
        </Section>
      </Inspector>
    </>
  )
}
