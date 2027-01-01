import type { BoardMap, BoardPart, BomPart } from '../engine/project-types.ts'
import { $t, msgText } from '@partscope/i18n'
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, CircuitBoard, ShieldCheck, Scan, CopyCheck } from 'lucide-react'
import {
  Modal,
  Select,
  SourceSelect,
  IconBtn,
  Input,
  Button,
  Note,
  SearchBox,
  Toggle,
  Pill,
  useDesk,
} from './common'
import { searchKey, nfmt } from './api'
import { dispositions, reconcile, independent, samePopulation, mechanical } from '../lib/reconciliation'
type InventoryRow = ReturnType<typeof reconcile>['states'][number]
const labels: Record<string, string> = {
  open: '待核对',
  part: '对应实体',
  hole: '对应孔位',
  dnp: '文件标未装',
  empty: '确认空焊',
  pad: '仅焊盘',
}
const side: Record<string, string> = { front: '正面', back: '背面', unknown: '未知面', both: '跨板' }
const size = 35

export default function Inventory({
  board,
  close,
  add,
  select,
}: {
  board: BoardMap
  close: () => void
  add: (item: BoardPart) => void
  select: (id: string, focus?: boolean) => void
}) {
  const { doc, run, policy, busy, go, notify } = useDesk()
  const { states, counts } = useMemo(() => reconcile(doc, board, policy.maxCenterErrorMM), [board, doc])
  const [filter, change] = useState(() => (counts.open ? 'open' : 'all')),
    [index, page] = useState(0)
  const [query, queryFor] = useState(''),
    [checks, check] = useState(new Set<string>())
  const [kind, act] = useState('repeat'),
    [sample, pick] = useState(''),
    [proof, setProof] = useState(''),
    [note, describe] = useState('')
  const [confirmed, allow] = useState(false),
    [working, work] = useState('')
  const templates = states.filter(
    (x): x is InventoryRow & { part: BomPart } =>
      !!x.part &&
      !x.part.repeat &&
      samePopulation(x.item, x.item) &&
      ['passive', 'power', 'ic', 'contact', 'socket', 'other'].includes(x.part.kind),
  )
  const template = templates.find((x) => x.part.id === sample)
  const find = searchKey(query)
  const visible = useMemo(
    () =>
      states.filter((x) => {
        if (filter === 'open' && x.status !== 'open' && !x.error) return false
        if (
          (filter === 'part' && !x.part) ||
          (filter === 'dnp' && x.status !== 'dnp') ||
          (filter === 'reviewed' && !x.choice) ||
          (filter === 'hole' && x.status !== 'hole') ||
          (filter === 'same' && !samePopulation(template?.item, x.item))
        )
          return false
        return (
          !find || searchKey([x.ref, x.item.footprint, x.item.value, x.part?.name].join(' ')).includes(find)
        )
      }),
    [states, find, filter, template],
  )
  const max = Math.max(0, Math.ceil(visible.length / size) - 1),
    current = Math.min(index, max)
  const rows = visible.slice(current * size, (current + 1) * size)
  const enabled = (x: InventoryRow) =>
    kind === 'clear'
      ? !!x.choice
      : !x.part && (kind !== 'repeat' || (x.status === 'open' && samePopulation(x.item, template?.item)))
  const pageRows = rows.filter(enabled),
    whole = pageRows.length > 0 && pageRows.every((x) => checks.has(x.ref))
  function tick(list: InventoryRow[], v: boolean) {
    check((prev) => {
      const next = new Set(prev)
      for (const x of list) {
        if (v) next.add(x.ref)
        else next.delete(x.ref)
      }
      return next
    })
    allow(false)
    work('')
  }
  function reset() {
    check(new Set())
    allow(false)
    page(0)
    work('')
  }
  function mode(v: string) {
    act(v)
    reset()
    if (filter === 'same') change('open')
    if (v === 'clear') change('reviewed')
  }
  async function submit() {
    work('')
    try {
      const r = await run('reconcile', { kind, refs: [...checks], seed: sample, note, proof }, null, {
        propagate: true,
        quiet: true,
      })
      if (r) {
        reset()
        describe('')
        if (r.message) notify(r.message)
      }
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      work(e.message)
    }
  }
  const missing =
    !checks.size ||
    checks.size > 1000 ||
    (kind !== 'clear' && (!proof || note.trim().length < 4 || !confirmed))
  return (
    <Modal
      title={msgText('workshop.verifyByPositionNumber')}
      className="wide ledger"
      onClose={close}
      footer={
        <>
          <span className="dim">
            {msgText('workshop.checked3')} {$t(checks.size)} {msgText('workshop.unitNumber')}
          </span>
          <span className="flex" />
          <Button onClick={close}>{msgText('builder.off')}</Button>
          <Button
            icon={kind === 'repeat' ? CopyCheck : ShieldCheck}
            kind="primary"
            onClick={submit}
            disabled={!!missing || !!busy}
          >
            {kind === 'repeat'
              ? msgText('workshop.checkAndPlace')
              : kind === 'clear'
                ? msgText('workshop.undoDetermination')
                : msgText('workshop.recordDetermination')}
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="ledgerSummary">
          <b>
            {$t(nfmt(counts.total))} {msgText('workshop.unitNumber')}
          </b>
          <span>
            {msgText('workshop.physicalEntity')} {$t(nfmt(counts.part))}
          </span>
          <span>
            {msgText('workshop.mechanicalHole')} {$t(counts.hole)}
          </span>
          <span>
            {msgText('workshop.notInstalledAndPads')} {$t(nfmt(counts.dnp + counts.empty + counts.pad))}
          </span>
          <Pill type={counts.open ? 'warn' : 'ok'}>
            {msgText('fit.check2')} {$t(nfmt(counts.open))}
          </Pill>
        </div>
        <div className="fields">
          <Select
            label={msgText('workshop.handlingMethod')}
            options={{
              repeat: msgText('workshop.placeInBatchBasedOnVerifiedSample'),
              ...dispositions,
              clear: msgText('workshop.undoIndividualJudgment'),
            }}
            value={kind}
            onChange={mode}
          />
          {kind === 'repeat' ? (
            <Select
              label={msgText('workshop.sameFaceSameModelSamePackageSample')}
              empty={msgText('workshop.selectVerifiedEntities')}
              value={sample}
              onChange={(k) => {
                pick(k)
                change(k ? 'same' : 'open')
                reset()
              }}
              options={templates.map((x) => [
                x.part.id,
                x.part.id + ' · ' + x.item.footprint + ' · ' + x.item.value,
              ])}
            />
          ) : (
            <p className="dim ledgerHelp">
              {kind === 'hole'
                ? msgText('workshop.mechanicalHolesMustHaveCircularNoPlace')
                : kind === 'clear'
                  ? msgText('workshop.clearsOnlyManualRecordsOfEmptySolder')
                  : msgText('workshop.mustVerifyPhysicalItemsAgainstCorrespondingBatches')}
            </p>
          )}
        </div>
        {kind === 'repeat' && !sample && <Note>{msgText('workshop.startByCreatingASampleFromThe')}</Note>}
        <div className="actions ledgerTools">
          <SearchBox
            value={query}
            onChange={(v) => {
              queryFor(v)
              page(0)
            }}
            placeholder={msgText('workshop.positionPackagingPartNumber')}
          />
          <Select
            aria-label={msgText('workshop.verifyStatus')}
            options={{
              open: msgText('fit.check2'),
              all: msgText('workshop.allPartNumbers'),
              part: msgText('workshop.correspondingPhysicalEntity'),
              hole: msgText('workshop.alreadyMatchedHolePositions'),
              dnp: msgText('workshop.fileMarkedNotAssembled'),
              reviewed: msgText('workshop.thereIsASeparateJudgment'),
              ...(template ? { same: msgText('workshop.meetsSamplePieceConditions') } : {}),
            }}
            value={filter}
            onChange={(v) => {
              change(v)
              page(0)
            }}
          />
          <span className="flex" />
          <small className="dim">
            {$t(nfmt(visible.length))} {msgText('workshop.item')}
          </small>
          <IconBtn
            icon={ChevronLeft}
            label={msgText('workshop.previousGroup')}
            disabled={!current}
            onClick={() => page(current - 1)}
          />
          <small>
            {$t(current + 1)} / {$t(max + 1)}
          </small>
          <IconBtn
            icon={ChevronRight}
            label={msgText('workshop.nextGroup')}
            disabled={current === max}
            onClick={() => page(current + 1)}
          />
        </div>
        <div className="ledgerRows">
          <div className="ledgerHead">
            <input
              type="checkbox"
              aria-label={msgText('workshop.selectAvailablePinNumbersOnThisPage')}
              disabled={!pageRows.length}
              checked={whole}
              onChange={(e) => tick(pageRows, e.target.checked)}
            />
            <span>{msgText('workshop.positionNumber')}</span>
            <span>{msgText('workshop.modelAndPackage')}</span>
            <span>{msgText('workshop.verifyStatus')}</span>
            <button className="link" onClick={() => reset()}>
              {msgText('workshop.clearSelection')}
            </button>
          </div>
          {!rows.length && <p className="dim pad">{msgText('workshop.noRecordsFoundInThisFilterRange')}</p>}
          {rows.map((x) => (
            <div key={x.ref} className={checks.has(x.ref) ? 'checked' : ''}>
              <input
                type="checkbox"
                aria-label={msgText('phrases.select3', x.ref)}
                disabled={!enabled(x)}
                checked={checks.has(x.ref)}
                onChange={(e) => tick([x], e.target.checked)}
              />
              <button
                className="link"
                title={msgText('workshop.locateInThePointMap')}
                onClick={() => go('board', x.ref)}
              >
                {$t(x.ref)}
              </button>
              <div>
                <b>{$t(x.item.value || msgText('workshop.missingPartNumber'))}</b>
                <small>
                  {$t(side[x.item.side])} · {$t(x.item.footprint || msgText('workshop.missingEncapsulation'))}{' '}
                  · {x.item.pins.length} {msgText('workshop.foot')}
                </small>
              </div>
              <div>
                <span>{$t(labels[x.status])}</span>
                <small className={x.error ? 'bad' : ''}>
                  {$t(x.error || x.choice?.note || x.part?.name || x.hole?.name)}
                </small>
              </div>
              <div className="actions">
                <IconBtn
                  icon={CircuitBoard}
                  label={msgText('workshop.viewFootprint', x.ref)}
                  onClick={() => go('board', x.ref)}
                />
                {x.part || x.hole ? (
                  <IconBtn
                    icon={Scan}
                    label={msgText('phrases.locate', x.ref)}
                    onClick={() => {
                      close()
                      const item = x.part || x.hole
                      if (item) select(item.id, true)
                    }}
                  />
                ) : (
                  x.status === 'open' && (
                    <IconBtn
                      icon={Plus}
                      label={
                        (mechanical(x.item)
                          ? msgText('workshop.newHolePrefix')
                          : msgText('workshop.newSolidPrefix')) + x.ref
                      }
                      disabled={x.item.dnp || x.item.side === 'unknown'}
                      onClick={() => add(x.item)}
                    />
                  )
                )}
              </div>
            </div>
          ))}
        </div>
        {kind !== 'clear' && (
          <>
            <div className="fields">
              <SourceSelect
                label={msgText('workshop.implementationReviewEvidence')}
                filter={independent}
                value={proof}
                onChange={(v) => {
                  setProof(v)
                  allow(false)
                }}
                required
              />
              <Input
                label={msgText('workshop.positionInTheDiagramAndReasoning')}
                value={note}
                onChange={(v) => {
                  describe(v)
                  allow(false)
                }}
                maxLength={300}
                required
              />
            </div>
            <Toggle checked={confirmed} onChange={allow}>
              {msgText('workshop.iHaveVerifiedTheStatusAndInstallation')}
            </Toggle>
          </>
        )}
        {working && <Note type="warn">{$t(working)}</Note>}
        {checks.size > 1000 && <Note type="warn">{msgText('workshop.pleaseGroupProcessUpTo1000Item')}</Note>}
      </div>
    </Modal>
  )
}
