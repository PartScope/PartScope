import type { PlaneView, PlaneApi, PlaneBox } from './Canvas.tsx'
import type { AuditIssue } from './desk.ts'
type GeometricKey = 'x' | 'y' | 'z' | 'w' | 'h' | 'd' | 'angle' | 'r'
type Draft = Pick<BomPart, 'id' | 'name' | 'kind' | 'proof'> &
  Partial<Omit<BomPart, GeometricKey | 'explode'>> & {
    x: number | string
    y: number | string
    z: number | string
    w?: number | string
    h?: number | string
    d: number | string
    angle: number | string
    r?: number | string
    explode?: (number | string)[]
    allowed?: string[]
    reason?: string
  }
type EditRequest = { kind: 'part'; zone?: boolean; id?: string; initial?: Partial<Draft> }
type Dialog = EditRequest | { kind: 'inventory' | 'exceptions' | 'csv' }
type Item = BomPart | Zone
type Circle = Extract<Zone, { kind: 'bore' | 'sweep' }>
function isCircle(t: Item): t is Circle {
  return 'allowed' in t && (t.kind === 'bore' || t.kind === 'sweep')
}
function outlineOf(t: Item) {
  return isCircle(t) ? circlePoints(t) : rectCorners(t)
}
function surfaceArea(t: Item) {
  return isCircle(t) ? t.r ** 2 * 3 : t.w * t.h
}

import type {
  Project,
  BomPart,
  Zone,
  BoardPart,
  BillOfMaterials,
  XY,
  BoardMap,
} from '../engine/project-types.ts'
import { $t, msgText } from '@partscope/i18n'
import { recipeFor } from '../rules/contract.ts'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  CircuitBoard,
  Eye,
  EyeOff,
  Plus,
  Ruler,
  Trash2,
  PenLine,
  TriangleAlert,
  MoreHorizontal,
  Check,
  Settings2,
  FileSpreadsheet,
} from 'lucide-react'
import {
  caption,
  useDesk,
  Button,
  Tabs,
  Select as Menu,
  SourceSelect,
  Input,
  Numeric,
  Toggle,
  Pill,
  Section,
  Issues,
  KeyVal,
  Note,
  Empty,
  Main,
  Inspector,
  Modal,
  IconBtn,
  Next,
  DownloadBtn,
  SearchBox,
  useLoad,
  fields,
} from './common'
import { get, fmt, nfmt, projectUrl, docImage, searchKey } from './api'
import { Plane, grid, atText, useBitmap } from './Canvas'
import { group, mechanic } from './boardPaint'
import Inventory from './Inventory'
import { AnnotationGate } from './Annotations'
import { reconcile } from '../lib/reconciliation'
import { bounds, project, rectCorners, orientedBox } from '../lib/spatial'
export { Align } from './Align'
const kinds: Record<string, string> = { bore: '固定孔', plug: '插拔区', sweep: '扫掠区', keepout: '矩形禁区' }
const sideLabels: Record<string, string> = { front: '正面', back: '背面', both: '跨板' }
const geomKeys = [
  ['x', '中心 X'],
  ['y', '中心 Y'],
  ['z', '中心 Z'],
  ['w', '宽 X'],
  ['h', '高 Y'],
  ['d', '厚 Z'],
  ['angle', '角度 °'],
] as const
const colors: Record<string, string> = {
  ic: '#ffc377',
  base: '#56b9ae',
  passive: '#d7b68f',
  power: '#cb93df',
  contact: '#9ec4d1',
  socket: '#6fcfd7',
  spreader: '#8aafe0',
  other: '#91bbc0',
}
const round = (v: number) => +Number(v).toFixed(4)
function nextId(arr: (BomPart | Zone)[], stem: string) {
  const ids = new Set(arr.map((a) => a.id))
  for (let i = 1; i < 40000; i++) if (!ids.has(stem + i)) return stem + i
  throw new Error('No available part identifier')
}
function anchor(doc: Project) {
  const { width, height } = doc.identity
  return { x: width / 2, y: height / 2, z: 0, w: '', h: '', d: '', angle: 0 }
}
function init(doc: Project, zone: boolean, defaults: Partial<Draft> = {}): Draft {
  return {
    id: nextId([...doc.bom.parts, ...doc.bom.zones], zone ? 'H' : 'P'),
    name: '',
    ...anchor(doc),
    ...(zone
      ? { kind: 'bore', allowed: [], reason: '', r: '', proof: '' }
      : {
          kind: 'ic',
          side: 'front',
          material: 'resin',
          hotspot: true,
          description: '',
          explode: [0, 0, 0],
          parent: '',
          ref: '',
          proof: '',
          level: 'observed',
          detail: '',
          physical: true,
          marking: '',
          role: '',
        }),
    ...defaults,
  }
}
function normalized(p: Draft, zone: boolean) {
  const v = { ...p }
  for (const k of ['x', 'y', 'z', 'w', 'h', 'd', 'angle', 'r'] as const) {
    if (zone && (['bore', 'sweep'].includes(v.kind) ? ['w', 'h'].includes(k) : k === 'r')) {
      if (k === 'w' || k === 'h' || k === 'r') delete v[k]
    } else if (k in v) v[k] = Number(v[k])
  }
  if (!zone && v.explode) v.explode = v.explode.map(Number)
  return v
}
function EditPart({
  info,
  close,
  after,
}: {
  info: EditRequest
  close: () => void
  after: (id: string, focus?: boolean, next?: BillOfMaterials) => void
}) {
  const { doc, run, policy, busy, notify } = useDesk()
  const { zone = false, id, initial } = info
  const c = doc.bom,
    items: Item[] = zone ? c.zones : c.parts
  const [v, set] = useState<Draft>(() => {
    if (!id) return init(doc, zone, initial)
    const item = items.find((p) => p.id === id)
    if (!item) throw new Error('Selected item no longer exists')
    return item
  })
  const [del, arm] = useState(false),
    bind = fields(v, set)
  const proof = doc.sources.find((s) => s.id === v.proof)
  const circular = zone && ['bore', 'sweep'].includes(v.kind)
  const [allow, setAllow] = useState(() => v.allowed?.join(', ') || '')
  const copyList = (part: (Draft | Item)[]) => ({ ...c, [zone ? 'zones' : 'parts']: part })
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const item = normalized(v, zone)
    if (zone)
      item.allowed = allow
        .split(/[,，\s]+/)
        .map((x) => x.trim())
        .filter(Boolean)
    if (!zone && proof?.format !== 'image') delete item.sourceBox
    const next = id ? items.map((p) => (p.id === id ? item : p)) : [...items, item]
    const r = await run('bom', { bom: copyList(next) })
    if (r) {
      after(item.id, false, r.doc.bom)
      close()
    }
  }
  async function remove() {
    const used =
      id &&
      !zone &&
      (c.parts.some((p) => p.parent === id || p.repeat?.seed === id) ||
        c.exemptions.some((e) => e.a === id || e.b === id) ||
        c.zones.some((z) => z.allowed.includes(id)))
    if (used) {
      notify('此零件被子件或豁免引用，请先解除关联', 'error')
      return
    }
    if (!del) {
      arm(true)
      return
    }
    const r = await run('bom', { bom: copyList(items.filter((q) => q.id !== id)) })
    if (r) {
      after('')
      close()
    }
  }
  function explode(i: number, n: string) {
    const a = [...(v.explode ?? [])]
    a[i] = n
    set({ ...v, explode: a })
  }
  return (
    <Modal
      className="wide editPart"
      title={$t(
        (id ? msgText('workshop.modify') : msgText('builder.add')) +
          (zone ? msgText('workshop.prohibitedArea2') : msgText('workshop.parts')),
      )}
      onClose={close}
      footer={
        <>
          {id && (
            <Button kind={del ? 'danger' : 'plain'} onClick={remove} icon={Trash2}>
              {del ? msgText('workshop.confirmRemoval') : msgText('shell.remove')}
            </Button>
          )}
          <span className="flex" />
          <Button onClick={close}>{msgText('workshop.cancel')}</Button>
          <Button type="submit" form="part-details" kind="primary" disabled={!!busy} icon={Check}>
            {msgText('workshop.save')}
            {zone ? msgText('workshop.area') : msgText('workshop.parts')}
          </Button>
        </>
      }
    >
      <form id="part-details" className="stack" onSubmit={save}>
        <div className="fields triple">
          <Input label={msgText('workshop.uniqueId')} required disabled={!!id} {...bind('id')} />
          <Input required label={msgText('workshop.name')} {...bind('name')} />
          <Menu
            label={msgText('workshop.category2')}
            options={zone ? kinds : policy.parts}
            {...bind('kind')}
          />
          {!zone && (
            <>
              <Menu label={msgText('workshop.assemblySurface')} options={sideLabels} {...bind('side')} />
              <Menu
                label={msgText('workshop.primaryMaterial')}
                options={policy.surfaces}
                {...bind('material')}
              />
              <Menu
                label={msgText('workshop.parentComponent')}
                empty={msgText('workshop.rootComponent')}
                options={doc.bom.parts.filter((p) => p.id !== v.id).map((p) => [p.id, p.id + ' · ' + p.name])}
                {...bind('parent')}
              />
            </>
          )}
        </div>
        {v.repeat && (
          <Note>
            {msgText('builder.using')} {$t(v.repeat.seed)} {msgText('workshop.placeTogetherInTheSamePackage')}
            {$t(v.repeat.note)}{' '}
            <button
              type="button"
              className="link"
              onClick={() => set({ ...v, repeat: undefined, proof: '', detail: '', level: 'unknown' })}
            >
              {msgText('workshop.changeToIndependentVerification')}
            </button>
          </Note>
        )}
        <div className="formTitle">
          {msgText('workshop.shapeAndPosition')}{' '}
          <span>{msgText('workshop.millimeterFrontPublicCoordinate')}</span>
        </div>
        {initial?.ref && <Note>{msgText('workshop.centerTakenFromVerifiedPositionNumberShape')}</Note>}
        <div className="fields triple">
          {geomKeys
            .filter(([k]) => !circular || !['w', 'h', 'angle'].includes(k))
            .map(([k, label]) => (
              <Numeric
                key={k}
                label={label}
                required
                min={['w', 'h', 'd'].includes(k) ? 0.001 : k === 'angle' ? -360 : -5000}
                max={k === 'angle' ? 360 : 5000}
                {...bind(k)}
              />
            ))}
          {circular && <Numeric label={msgText('workshop.radius')} required min=".001" {...bind('r')} />}
          {!zone && (
            <>
              <Input
                label={msgText('workshop.associatedPartNumber')}
                placeholder={msgText('workshop.onlyForBoundLocationMaps')}
                {...bind('ref')}
              />
              <Input
                label={msgText('workshop.smdOrPartNumber')}
                placeholder={msgText('workshop.unknownEmptySpace')}
                {...bind('marking')}
              />
            </>
          )}
        </div>
        <div className="formTitle">{msgText('workshop.evidenceAndApplicabilityScope')}</div>
        <div className="fields">
          <SourceSelect
            label={msgText('workshop.locationBasedOn')}
            wide={zone}
            disabled={!!v.sourceBox}
            filter={(s) => s.format !== 'report'}
            {...bind('proof')}
          />
          {!zone && (
            <Menu
              label={msgText('workshop.evidenceLevel')}
              options={Object.entries(policy.levels).filter((v) => v[0] !== 'corroborated')}
              {...bind('level')}
            />
          )}
          {zone ? (
            <>
              <Input
                wide
                label={msgText('workshop.allowedPartIdsToEnterThisArea')}
                placeholder={msgText('workshop.forExamplePcbJ1')}
                value={allow}
                onChange={setAllow}
              />
              <Input
                label={msgText('workshop.reasonForExemptionOrAreaDescription')}
                required={!!allow}
                wide
                {...bind('reason')}
              />
            </>
          ) : (
            <Input
              label={msgText('workshop.evidenceLocationOrMeasurementInstructions')}
              wide
              placeholder={msgText('workshop.pageNumberPackageDiagramOrPhysicalMarking')}
              {...bind('detail')}
            />
          )}
        </div>
        {!zone && v.sourceBox && (
          <Note>
            {msgText('workshop.originalBoundingBox')}　{$t(v.sourceBox.map((x) => fmt(x, 1)).join(' , '))}{' '}
            {msgText('workshop.pxMoveToADifferentAreaAnd')}
          </Note>
        )}
        {!zone && proof?.format === 'image' && !v.sourceBox && (
          <Note type="warn">{msgText('workshop.selectionOfComponentsIsRequiredOnThe')}</Note>
        )}
        {!zone && (
          <>
            <div className="formTitle">
              {msgText('workshop.interactionAndDecomposition')}{' '}
              <span>{msgText('workshop.displacementRelativeToParentComponentMm')}</span>
            </div>
            <div className="fields triple">
              {['X', 'Y', 'Z'].map((k, i) => (
                <Numeric
                  key={k}
                  label={msgText('workshop.explodeDelta', k)}
                  value={v.explode?.[i]}
                  onChange={(n) => explode(i, n)}
                />
              ))}
            </div>
            <div className="actions wrap">
              <Toggle checked={v.physical} onChange={(physical) => set({ ...v, physical })}>
                {msgText('workshop.buildPhysicalUnit')}
              </Toggle>
              <Toggle checked={v.hotspot} onChange={(hotspot) => set({ ...v, hotspot })}>
                {msgText('workshop.clickToView')}
              </Toggle>
            </div>
            {v.hotspot && (
              <Input
                label={msgText('workshop.publicComponentSpecifications')}
                placeholder={msgText('workshop.clarifyFunctionUsageLimitationsAndPresumedBasis')}
                textarea
                {...bind('description')}
              />
            )}
          </>
        )}
      </form>
    </Modal>
  )
}
function Exceptions({ close }: { close: () => void }) {
  const { doc, run, base, policy } = useDesk()
  const [v, set] = useState(doc.bom.exemptions),
    [note, update] = useState(doc.zoneNote),
    [exc, E] = useState({ ...doc.exceptions })
  const parts = doc.bom.parts.map((p) => [p.id, p.id + ' · ' + p.name])
  const gaps = recipeFor(doc.category, base.recipes).parts.filter(
    (k) => !['base', 'ic', 'rotor'].includes(k) && !doc.bom.parts.some((p) => p.kind === k && p.physical),
  )
  const change = (i: number, k: string, s: string) => set(v.map((o, j) => (j === i ? { ...o, [k]: s } : o)))
  return (
    <Modal title={msgText('workshop.assemblyContactAndInapplicableItems')} onClose={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          const ok = await run('bom', { bom: { ...doc.bom, exemptions: v }, zoneNote: note, exceptions: exc })
          if (ok) close()
        }}
      >
        <Note>{msgText('workshop.onlyAllowOverlappingOfSolidBodiesWith')}</Note>
        {v.map((q, i) => (
          <div className="paper stack tight" key={i}>
            <div className="fields">
              {(['a', 'b'] as const).map((k) => (
                <Menu
                  label={msgText('workshop.partNumbered', k.toUpperCase())}
                  key={k}
                  value={q[k]}
                  empty={msgText('workshop.selectComponents')}
                  options={parts}
                  required
                  onChange={(s) => change(i, k, s)}
                />
              ))}
            </div>
            <SourceSelect required value={q.proof} onChange={(s) => change(i, 'proof', s)} />
            <Input
              label={msgText('builder.mountingSource')}
              required
              minLength={4}
              value={q.reason}
              onChange={(s) => change(i, 'reason', s)}
            />
            <button type="button" className="link" onClick={() => set(v.filter((_v, j) => j !== i))}>
              {msgText('workshop.removeThisItem')}
            </button>
          </div>
        ))}
        <Button icon={Plus} onClick={() => set([...v, { a: '', b: '', proof: '', reason: '' }])}>
          {msgText('workshop.registerContactRelationships')}
        </Button>
        <Input
          label={msgText('workshop.reasonForNoRestrictedZoneIfApplicable')}
          value={note}
          onChange={update}
        />
        {!!gaps.length && <h3>{msgText('workshop.confirmComponentsNotApplicableByVersion')}</h3>}
        {gaps.map((k) => (
          <div key={k} className="stack tight">
            <Toggle
              checked={!!exc[k]}
              onChange={(yes) => {
                const a = { ...exc }
                if (yes) a[k] = { reason: '', proof: '' }
                else delete a[k]
                E(a)
              }}
            >
              {$t(caption(policy.parts, k))}
              {msgText('workshop.notApplicable')}
            </Toggle>
            {exc[k] && (
              <>
                <SourceSelect
                  required
                  value={exc[k].proof}
                  onChange={(p) => E({ ...exc, [k]: { reason: exc[k]?.reason ?? '', proof: p } })}
                />
                <Input
                  label={msgText('workshop.exclusionEvidence')}
                  required
                  value={exc[k].reason}
                  onChange={(p) => E({ ...exc, [k]: { proof: exc[k]?.proof ?? '', reason: p } })}
                />
              </>
            )}
          </div>
        ))}
        <Button type="submit" kind="primary">
          {msgText('workshop.saveVerificationRecord')}
        </Button>
      </form>
    </Modal>
  )
}
function ImportCSV({ close }: { close: () => void }) {
  const { run, doc } = useDesk()
  const [file, select] = useState<undefined | File>()
  return (
    <Modal title={msgText('workshop.additionalPartsList')} onClose={close}>
      <div className="stack">
        <Note>{msgText('workshop.csvUsesUtf8WithDimensionsIn')}</Note>
        <div className="actions wrap">
          <a className="btn" href="/api/sample/bom.csv" download>
            {msgText('workshop.csvTemplate')}
          </a>
          <DownloadBtn name={doc.id + '-parts.csv'} url={projectUrl(doc.id, 'parts')}>
            {msgText('workshop.currentList')}
          </DownloadBtn>
        </div>
        <details className="details">
          <summary>{msgText('workshop.lookupAtlasId')}</summary>
          <div className="stack tight">
            {doc.sources.map((s) => (
              <KeyVal k={s.label.slice(0, 18)} key={s.id}>
                <code className="selectable">{s.id}</code>
              </KeyVal>
            ))}
          </div>
        </details>
        <input type="file" accept=".csv" onChange={(e) => select(e.target.files?.[0])} />
        <Button
          disabled={!file}
          kind="primary"
          onClick={async () => {
            if (await run('bomCsv', {}, file)) close()
          }}
        >
          {msgText('workshop.importAndVerify')}
        </Button>
      </div>
    </Modal>
  )
}
function circlePoints(p: Circle) {
  return Array.from({ length: 48 }, (_, i): XY => [
    p.x + p.r * Math.cos((i * Math.PI) / 24),
    p.y + p.r * Math.sin((i * Math.PI) / 24),
  ])
}
function path(c: CanvasRenderingContext2D, vs: XY[]) {
  c.beginPath()
  vs.forEach((q, i) => (i ? c.lineTo(...q) : c.moveTo(...q)))
  c.closePath()
}
export function Assembly() {
  return <AnnotationGate Manual={ManualAssembly} />
}
function ManualAssembly({
  annotationControls,
  keepManual,
}: {
  annotationControls?: React.ReactNode
  keepManual?: () => void
}) {
  const { doc, target, go, snap, setDrawer, notify, policy } = useDesk()
  const { width: W, height: H, depth: D } = doc.identity
  const { parts, zones } = doc.bom
  const refs = doc.sources.filter((s) => s.format === 'image' && doc.align[s.id])
  const [view, setView] = useState(refs.find((s) => s.id === target)?.id || 'plan')
  const [side, face] = useState('front'),
    [mode, setMode] = useState('move'),
    [q, setQ] = useState(''),
    [which, choose] = useState('parts')
  const [selected, setSel] = useState(''),
    [info, edit] = useState<Dialog | null>(null),
    [hidden, hide] = useState(false)
  const [more, showMore] = useState(false),
    [all, expand] = useState(false)
  const [alpha, opacity] = useState(0.76)
  const [draft, drawing] = useState<PlaneBox | null>(null)
  // A first worker snapshot must never replace a manual edit in progress.
  useEffect(() => {
    if (info || mode !== 'move') keepManual?.()
  }, [info, mode])
  const plane = useRef<PlaneApi>(null),
    coords = useRef<HTMLDivElement>(null),
    handled = useRef('')
  const original = refs.find((s) => s.id === view),
    a = original && doc.align[original.id]
  const { img } = useBitmap(original ? docImage(doc.id, original) : '')
  const bsrc = doc.board.mode === 'bound' ? doc.sources.find((s) => s.id === doc.board.source) : null
  const boardReg = bsrc && doc.align[bsrc.id]
  const hasMap =
    bsrc &&
    boardReg &&
    !snap.audit.issues.some((i) => i.stage === 'board' || (i.stage === 'align' && i.target === bsrc.id))
  const { value: board } = useLoad(
    (sig) => (hasMap ? get<BoardMap>('projects/' + doc.id + '/source/' + bsrc.id + '/board', sig) : null),
    [bsrc?.data, !!hasMap],
  )
  const z = zones.find((v) => v.id === selected),
    p = parts.find((v) => v.id === selected),
    active = z || p
  const list: Item[] = which === 'parts' ? parts : zones
  const msgs = snap.audit.issues.filter((i) => i.stage === 'bom')
  const marks = useMemo(() => new Set(msgs.flatMap((x) => x.ids)), [snap.audit])
  const inventory = useMemo(() => reconcile(doc, board, policy.maxCenterErrorMM), [doc, board])
  const filtered = useMemo(
    () =>
      list.filter((x) =>
        searchKey(
          x.id + ' ' + x.name + ' ' + ('ref' in x ? x.ref : '') + ' ' + ('marking' in x ? x.marking : ''),
        ).includes(searchKey(q)),
      ),
    [list, q],
  )
  const plank = { x: 0, y: 0, w: W || 100, h: H || 72 }
  const rect = original ? { x: 0, y: 0, w: original.width || 1, h: original.height || 1 } : plank
  const front = a?.side || side
  const toXY = (point: XY): XY => (a ? project(a.H, point) : point)
  const fromXY = (point: XY): XY => (a?.inverse ? project(a.inverse, point) : point)
  const include = (t: Item) => !('side' in t) || !t.side || t.side === 'both' || t.side === front
  const [refQ, lookup] = useState('')
  const candidates = useMemo(
    () =>
      inventory.states
        .filter((x) => x.status === 'open' && searchKey(x.ref + ' ' + x.item.value).includes(searchKey(refQ)))
        .map((x) => x.item),
    [inventory, refQ],
  )
  function useRefPart(o: BoardPart) {
    if (!hasMap || !o || !boardReg || !bsrc) return
    const row = inventory.byRef.get(o.ref)
    const hit = row?.part || row?.hole
    if (hit) {
      select(hit.id, true)
      return
    }
    if (row?.choice) {
      edit({ kind: 'inventory' })
      return
    }
    const [px, py] = project(boardReg.H, [o.x, o.y]),
      x = round(px),
      y = round(py)
    if (o.side === 'unknown' || o.dnp) {
      notify('面别未知或标记未装，请先查证', 'error')
      return
    }
    const base = { x, y, z: 0, proof: bsrc.id }
    if (mechanic(o))
      edit({
        kind: 'part',
        zone: true,
        initial: { ...base, id: o.ref, name: '机械位置 ' + o.ref, d: D || 1, kind: 'bore' },
      })
    else {
      const categories: Partial<Record<ReturnType<typeof group>, string>> = {
        bga: 'ic',
        chip: 'ic',
        io: 'socket',
      }
      const kind = categories[group(o)] || 'other'
      edit({
        kind: 'part',
        initial: {
          ...base,
          id: o.ref,
          ref: o.ref,
          name: o.ref,
          kind,
          side: o.side,
          marking: o.value.slice(0, 185),
          detail: '位号 ' + o.ref + '，焊盘中心已映射。需复核封装与实装。',
        },
      })
    }
  }
  useEffect(() => {
    if (target?.startsWith('ref:') && board && handled.current !== target) {
      handled.current = target
      const o = board.parts.find((p) => p.ref === target.slice(4))
      if (o) useRefPart(o)
    } else if (target === 'inventory' && board && handled.current !== target) {
      handled.current = target
      edit({ kind: 'inventory' })
    } else if ((target && parts.some((p) => p.id === target)) || zones.some((z) => z.id === target))
      select(target)
    else if (refs.some((s) => s.id === target)) setView(target)
  }, [target, board])
  function select(id: string, focus = false, next = doc.bom) {
    const t = next.parts.find((q) => q.id === id) || next.zones.find((q) => q.id === id)
    setSel(id)
    if (!t) return
    choose('side' in t ? 'parts' : 'zones')
    if ('side' in t && t.side && t.side !== 'both' && t.side !== front) {
      face(t.side)
      setView('plan')
      return
    }
    if (focus && plane.current) {
      const box = bounds(outlineOf(t).map(fromXY)),
        m = Math.max(box.w, box.h, rect.w * 0.065)
      plane.current.fit(
        { x: box.x - m * 0.3, y: box.y - m * 0.3, w: box.w + m * 0.6, h: box.h + m * 0.6 },
        40,
      )
    }
  }
  function selectFrom(p: XY) {
    const [x, y] = toXY(p)
    const found = [...parts, ...zones]
      .filter((t) => {
        if (!include(t)) return false
        if (isCircle(t)) return Math.hypot(x - t.x, y - t.y) < t.r
        const a = ((t.angle || 0) * Math.PI) / 180,
          dx = x - t.x,
          dy = y - t.y
        return (
          Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) <= t.w / 2 &&
          Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) <= t.h / 2
        )
      })
      .sort((t, u) => surfaceArea(t) - surfaceArea(u))[0]
    select(found?.id || '')
    if (found && window.innerWidth <= 1010) setDrawer('right')
  }
  function drag(start: XY, end: XY, phase: string, scale: number) {
    if (mode === 'move' || phase === 'start') {
      drawing(null)
      return
    }
    const box = bounds([start, end])
    if (phase === 'move') {
      drawing(box)
      return
    }
    drawing(null)
    if (box.w * scale < 4 || box.h * scale < 4) return
    const { x, y, w, h } = box
    const corners: XY[] = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ]
    const shape = orientedBox(corners.map(toXY))
    const work = {
      x: round(shape.x),
      y: round(shape.y),
      w: round(shape.w),
      h: round(shape.h),
      angle: round(shape.angle),
    }
    if (x < 0 || y < 0 || x + w > rect.w + 0.001 || y + h > rect.h + 0.001) {
      notify('请在原始图像或工程范围内框选', 'error')
      return
    }
    if (mode === 'part') {
      const base =
        a && original
          ? { proof: original.id, sourceBox: [x, y, w, h], detail: '已标定原图框，中心和尺寸需再核对' }
          : {}
      edit({ kind: 'part', initial: { ...work, ...base, side: front } })
    } else {
      const circle = mode === 'bore'
      edit({
        kind: 'part',
        zone: true,
        initial: {
          ...work,
          r: round(Math.max(work.w, work.h) / 2),
          d: D || 1,
          kind: circle ? 'bore' : 'keepout',
          proof: original?.id || '',
        },
      })
    }
  }
  function draw(c: CanvasRenderingContext2D, v: PlaneView) {
    if (!a) grid(c, v)
    if (img && a) {
      c.globalAlpha = alpha
      c.drawImage(img, 0, 0)
      c.globalAlpha = 1
    }
    const boundary: XY[] = [
      [0, 0],
      [plank.w, 0],
      [plank.w, plank.h],
      [0, plank.h],
    ]
    const outline = boundary.map(fromXY)
    c.lineWidth = 1.4 / v.s
    path(c, outline)
    c.strokeStyle = '#587787'
    if (!a) {
      c.fillStyle = '#1a3540bc'
      c.fill()
    }
    c.stroke()
    function piece(g: Item, zone: boolean) {
      if (!include(g)) return
      const pts = outlineOf(g).map(fromXY),
        [x, y] = fromXY([g.x, g.y])
      const q = bounds(pts)
      if (
        q.x > v.bounds.x + v.bounds.w ||
        q.y > v.bounds.y + v.bounds.h ||
        q.x + q.w < v.bounds.x ||
        q.y + q.h < v.bounds.y
      )
        return
      const bad = marks.has(g.id),
        hit = g.id === selected
      const color = hit ? '#fff8da' : bad ? '#ff756b' : zone ? '#ee9368' : colors[g.kind] || '#91bbc0'
      path(c, pts)
      c.fillStyle = color + (hit ? '45' : zone ? '32' : g.kind === 'base' ? '09' : '21')
      c.fill()
      c.lineWidth = (hit ? 2.35 : bad ? 1.8 : 1.25) / v.s
      if (zone || !('physical' in g) || !g.physical) c.setLineDash([4 / v.s, 3 / v.s])
      c.strokeStyle = color
      c.stroke()
      c.setLineDash([])
      if (isCircle(g)) {
        c.beginPath()
        c.moveTo(x - 4 / v.s, y)
        c.lineTo(x + 4 / v.s, y)
        c.moveTo(x, y - 4 / v.s)
        c.lineTo(x, y + 4 / v.s)
        c.stroke()
      }
      if ((q.w * v.s > g.id.length * 8 && q.h * v.s > 14 && g.kind !== 'base') || hit)
        atText(c, v, g.id, x, y, { color, bg: '#102431e9', dy: zone ? -15 : 0 })
    }
    if (!hidden) {
      for (const p of parts) if (p.kind === 'base' && p.id !== selected) piece(p, false)
      for (const p of parts) if (p.kind !== 'base' && p.id !== selected) piece(p, false)
      for (const p of zones) if (p.id !== selected) piece(p, true)
      if (active) piece(active, !!z)
    }
    if (draft) {
      c.strokeStyle = mode === 'part' ? '#85efe5' : '#ffab79'
      c.lineWidth = 2 / v.s
      c.fillStyle = '#8cd9d227'
      const { x, y, w, h } = draft
      c.fillRect(x, y, w, h)
      c.strokeRect(x, y, w, h)
    }
  }
  const open = (zone: boolean) => edit({ kind: 'part', zone })
  function fix(m: AuditIssue) {
    if (m.ids?.[0]) select(m.ids[0], true)
    else if (m.code === 'unaccounted' && board) edit({ kind: 'inventory' })
    else if (m.code === 'role') edit({ kind: 'part', initial: { kind: m.target } })
    else if (m.code === 'keepout_missing') open(true)
  }
  const tools = { move: '选择', part: '框零件', bore: '标孔位', zone: '禁放区' }
  return (
    <>
      <Main className="assemblyWork">
        <header className={'mapBar assemblyBar' + (annotationControls ? ' hasAnnotations' : '')}>
          {$t(annotationControls)}
          <Menu
            aria-label={msgText('workshop.assemblyBaseMap')}
            value={view}
            onChange={setView}
            options={[['plan', msgText('workshop.millimeterBaseMap')], ...refs.map((q) => [q.id, q.label])]}
          />
          {!original && (
            <Tabs
              options={{ front: msgText('atlas.front'), back: msgText('builder.back') }}
              onChange={face}
              value={side}
            />
          )}
          {original && (
            <input
              type="range"
              min=".1"
              max="1"
              step=".05"
              title={msgText('workshop.baseMapTransparency')}
              value={alpha}
              onChange={(e) => opacity(+e.target.value)}
            />
          )}
          <span className="flex" />
          <IconBtn
            label={hidden ? msgText('workshop.showOutline') : msgText('workshop.hideOutline')}
            icon={hidden ? EyeOff : Eye}
            onClick={() => hide(!hidden)}
          />
          <div className="layerTools">
            <IconBtn
              icon={MoreHorizontal}
              label={msgText('workshop.partListTool')}
              onClick={() => showMore(!more)}
            />
            {more && (
              <div className="pop stack tight">
                <Button
                  icon={FileSpreadsheet}
                  onClick={() => {
                    edit({ kind: 'csv' })
                    showMore(false)
                  }}
                >
                  {msgText('workshop.importCsv')}
                </Button>
                <Button
                  icon={Settings2}
                  onClick={() => {
                    edit({ kind: 'exceptions' })
                    showMore(false)
                  }}
                >
                  {msgText('workshop.contactAndExceptions')}
                </Button>
                <DownloadBtn url={projectUrl(doc.id, 'parts')} name={doc.id + '-parts.csv'}>
                  {msgText('builder.export')}
                </DownloadBtn>
              </div>
            )}
          </div>
        </header>
        {W && H ? (
          <>
            <div className="mapSurface">
              <Plane
                draw={draw}
                rect={rect}
                ref={plane}
                resetKey={view}
                mirror={!a && front === 'back'}
                pad={50}
                onTap={selectFrom}
                onDrag={drag}
                onHover={(p) => {
                  if (!p || !coords.current) return
                  const [x, y] = toXY(p)
                  coords.current.textContent = fmt(x) + ' , ' + fmt(y) + ' mm'
                }}
                mode={mode}
              >
                <div className="calBadge">
                  {msgText('builder.front')} {$t(fmt(W))} × {$t(fmt(H))} mm　·　{$t(sideLabels[front])}
                  {$t(mode !== 'move' && msgText('workshop.drawBoundsHint'))}
                </div>
                <div className="coords" ref={coords} />
              </Plane>
            </div>
            <div className="planFooter">
              <Tabs options={tools} value={mode} onChange={setMode} />
              <span className="flex" />
              <Pill type={msgs.length ? 'sand' : 'ok'}>
                {msgs.length
                  ? msgText('workshop.awaitingInspection', msgs.length)
                  : msgText('workshop.assemblyCheckPassed')}
              </Pill>
            </div>
          </>
        ) : (
          <Empty
            icon={Ruler}
            title={msgText('workshop.firstDetermineTheProductSMillimeterCoordinates')}
            desc={msgText('workshop.addFrontViewDimensionsOrFirstEnter')}
          >
            <Button kind="primary" onClick={() => go('identity')}>
              {msgText('workshop.enterDimensions')}
            </Button>
          </Empty>
        )}
      </Main>
      <Inspector
        title={msgText('workshop.assemblyList')}
        tag={
          <IconBtn label={msgText('workshop.addEntry')} icon={Plus} onClick={() => open(which === 'zones')} />
        }
        footer={
          <div className="stack tight">
            <DownloadBtn
              kind="primary"
              disabled={!parts.length || !D || !W || !H}
              name={doc.id + '-制作工单.zip'}
              url={projectUrl(doc.id, 'order')}
            >
              {msgText('workshop.exportBlenderWorkOrder')}
            </DownloadBtn>
            <Next />
          </div>
        }
      >
        <Section>
          <Tabs
            value={which}
            onChange={(v) => {
              choose(v)
              setSel('')
              setQ('')
              expand(false)
            }}
            options={{
              parts: msgText('workshop.partNumbered', parts.length),
              zones: msgText('workshop.keepOutNumbered', zones.length),
            }}
          />
          {!!list.length && (
            <SearchBox
              value={q}
              onChange={setQ}
              placeholder={msgText('workshop.filterByIdNameOrPositionNumber')}
            />
          )}
          <div className="bomList">
            {filtered.slice(0, all ? filtered.length : 130).map((q) => (
              <button key={q.id} onClick={() => select(q.id)} className={q.id === selected ? 'on' : ''}>
                <i style={{ background: marks.has(q.id) ? '#ce4e31' : colors[q.kind] || '#6e93a1' }} />
                <b>{q.id}</b>
                <span>{$t(q.name)}</span>
                {marks.has(q.id) ? (
                  <TriangleAlert size={13} />
                ) : (
                  <small>{$t('side' in q ? sideLabels[q.side] : kinds[q.kind])}</small>
                )}
              </button>
            ))}
            {filtered.length > 130 && !all && (
              <button className="link" onClick={() => expand(true)}>
                {msgText('workshop.expandAll')} {filtered.length} {msgText('workshop.oneResult')}
              </button>
            )}
            {!filtered.length && (
              <p className="dim">
                {q
                  ? msgText('workshop.noMatchesFound')
                  : msgText('workshop.dragToSelectRangeOrManuallyEnter')}
              </p>
            )}
          </div>
          <Button icon={Plus} onClick={() => open(which === 'zones')}>
            {which === 'zones' ? msgText('workshop.addRestrictedZone') : msgText('workshop.addPart')}
          </Button>
        </Section>
        {active && (
          <Section
            title={$t(active.id + ' · ' + active.name)}
            action={
              <IconBtn
                icon={PenLine}
                label={msgText('workshop.modifySelectedEntry')}
                onClick={() => edit({ kind: 'part', zone: !!z, id: active.id })}
              />
            }
          >
            <KeyVal k={msgText('workshop.center')} mono>
              {$t([active.x, active.y, active.z].join(' , '))} mm
            </KeyVal>
            <KeyVal k={msgText('shell.formFactor')} mono>
              {$t(isCircle(active) ? 'R ' + active.r : [active.w, active.h, active.d].join(' × '))} mm
            </KeyVal>
            {p && (
              <KeyVal k={msgText('workshop.material')}>{$t(caption(policy.surfaces, p.material))}</KeyVal>
            )}
            <div className="actions">
              <button className="link" onClick={() => select(active.id, true)}>
                {msgText('shell.locate')}
              </button>
              <button className="link" onClick={() => edit({ kind: 'part', zone: !!z, id: active.id })}>
                {msgText('workshop.modify')}
              </button>
              {p?.physical && (
                <button className="link" onClick={() => go('stock', p.id)}>
                  {msgText('workshop.componentAgent')}
                </button>
              )}
              {p && (
                <button
                  className="link"
                  onClick={() =>
                    edit({
                      kind: 'part',
                      initial: {
                        ...p,
                        id: nextId(parts, 'P'),
                        ref: '',
                        sourceBox: undefined,
                        repeat: undefined,
                        proof: '',
                        detail: '',
                      },
                    })
                  }
                >
                  {msgText('workshop.copyDraft')}
                </button>
              )}
            </div>
          </Section>
        )}
        {hasMap && board && (
          <Section
            title={msgText(
              'workshop.referenceCheck2',
              nfmt(inventory.counts.total - inventory.counts.open),
              nfmt(inventory.counts.total),
            )}
          >
            <Button icon={CircuitBoard} onClick={() => edit({ kind: 'inventory' })}>
              {msgText('workshop.verifyBitByBitAndBatchPlace')}
            </Button>
            {!!inventory.counts.open && (
              <SearchBox
                value={refQ}
                onChange={lookup}
                placeholder={msgText('workshop.toBeVerifiedPartNumbersOrModels')}
              />
            )}
            <div className="netList">
              {candidates.slice(0, 25).map((o) => (
                <button key={o.ref} onClick={() => useRefPart(o)}>
                  <b>{$t(o.ref)}</b>
                  <small>
                    {mechanic(o)
                      ? msgText('workshop.mechanicalPosition')
                      : o.dnp
                        ? msgText('workshop.notInstalled')
                        : $t(sideLabels[o.side] || msgText('workshop.pendingReview9'))}
                  </small>
                  <Plus size={14} />
                </button>
              ))}
            </div>
          </Section>
        )}
        <Section title={msgText('workshop.assemblyInspection2')}>
          <Issues onFix={fix} />
          <button className="link" onClick={() => edit({ kind: 'exceptions' })}>
            {msgText('workshop.contactAndExceptions')}
          </button>
        </Section>
      </Inspector>
      {info?.kind === 'part' && <EditPart info={info} close={() => edit(null)} after={select} />}
      {info?.kind === 'exceptions' && <Exceptions close={() => edit(null)} />}
      {info?.kind === 'csv' && <ImportCSV close={() => edit(null)} />}
      {info?.kind === 'inventory' && board && (
        <Inventory board={board} add={useRefPart} select={select} close={() => edit(null)} />
      )}
    </>
  )
}
