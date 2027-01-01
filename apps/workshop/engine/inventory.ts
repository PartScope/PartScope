import type { Project, ProjectChange } from './project-types.ts'
import type { Library } from './library.ts'
import { need, requireValue, oneOf, now, text, round } from './util.ts'
import { validateBom, placementChecks } from './assembly.ts'
import { compatible, alignmentProblems } from './audit.ts'
import {
  reconcile,
  independent,
  dispositions,
  samePopulation,
  projectedRotation,
} from '../lib/reconciliation.ts'
import { project } from '../lib/spatial.ts'
import { policy } from '../rules/contract.ts'

export function reconcileSelection(lib: Library, doc: Project, p: ProjectChange) {
  const s = doc.sources.find((x) => x.id === doc.board.source)
  const a = s && doc.align[s.id]
  need(
    doc.board.mode === 'bound' &&
      s?.board &&
      !s.quarantine &&
      compatible(doc.identity, s) &&
      !s.board.counts.conflicting,
    '先绑定同板号同版次点位图',
  )
  need(a && s.hash === a.hash && !alignmentProblems(a, doc.identity).length, '先完成带独立检查点的点位图配准')
  need(Array.isArray(p.refs) && p.refs.length > 0 && p.refs.length <= 1000, '每轮核对 1 至 1000 个位号')
  const board = lib.board(s),
    inv = reconcile(doc, board, policy.maxCenterErrorMM)
  const refs = new Set(p.refs)
  const chosen = [...refs].map((ref) =>
    requireValue(inv.byRef.get(ref), '本版点位中找不到 ' + text(ref, '位号', 100)),
  )
  const kind = oneOf(p.kind, ['empty', 'pad', 'hole', 'clear', 'repeat'], '位号处理方式')
  const trim = () => {
    doc.dispositions = (doc.dispositions || [])
      .map((e) => (e.board === s.id ? { ...e, refs: e.refs.filter((r) => !refs.has(r)) } : e))
      .filter((e) => e.refs.length)
  }
  if (kind === 'clear') {
    need(
      chosen.some((x) => x.choice),
      '选择的位号没有单独判定',
    )
    trim()
    return '撤销所选位号的单独判定'
  }
  const proof = doc.sources.find((q) => q.id === p.proof)
  need(independent(proof), '请选择独立照片、图纸或测量记录')
  const note = text(p.note, '核对依据', 300, true)
  need(note.length >= 4, '请说明实装核对区域与判断理由')
  need(!chosen.some((x) => x.part), '已关联实体的位号不能重复判定')
  if (kind !== 'repeat') {
    trim()
    ;(doc.dispositions ??= []).push({
      kind,
      note,
      proof: proof.id,
      board: s.id,
      data: s.data,
      refs: [...refs],
      at: now(),
    })
    const after = reconcile(doc, board, policy.maxCenterErrorMM)
    for (const ref of refs)
      need(after.byRef.get(ref)?.status === kind, ref + ' · ' + (after.byRef.get(ref)?.error || '请复核判定'))
    return dispositions[kind] + ' · ' + refs.size + ' 个位号'
  }
  const seed = doc.bom.parts.find((x) => x.id === p.seed && x.physical && x.ref && !x.repeat)
  need(seed, '选择已建立位号关联的独立样件')
  const original = requireValue(inv.byRef.get(seed.ref)?.item, '样件不在本版点位中')
  need(['passive', 'power', 'ic', 'contact', 'socket', 'other'].includes(seed.kind), '此种零件不支持成组放置')
  need(!placementChecks(doc, board).errors.some((x) => x.ids?.includes(seed.id)), '请先解决样件的装配问题')
  const offset = seed.angle - projectedRotation(a, original)
  const additions = chosen.map(({ item, status, ref }) => {
    need(
      status === 'open' && samePopulation(item, original),
      ref + ' 未满足同面、相同型号、封装和焊盘数要求，或已经核对',
    )
    const [x, y] = project(a.H, [item.x, item.y])
    const angle = round(((projectedRotation(a, item) + offset + 900) % 360) - 180)
    const { sourceBox: _sourceBox, ...base } = seed
    return {
      ...base,
      id: ref,
      name: seed.name.includes(seed.ref) ? seed.name.replaceAll(seed.ref, ref) : seed.name,
      ref,
      x: round(x),
      y: round(y),
      angle,
      description: seed.description.replaceAll(seed.ref, ref),
      level: 'observed',
      proof: s.id,
      detail: '对应 ' + ref + '，同封装样件 ' + seed.id + '。位置由核对过的点位图换算。',
      repeat: { seed: seed.id, proof: proof.id, note, data: s.data },
    }
  })
  doc.bom = validateBom({ ...doc.bom, parts: [...doc.bom.parts, ...additions] })
  const fail = placementChecks(doc, board).errors
  const collision = fail.find((x) => x.ids?.some((id) => refs.has(id)))
  need(!collision, '没有写入整组。' + (collision?.message || ''))
  need(fail.length < 250 && !fail.some((x) => x.code === 'density'), '请先解决积累的装配错误，再成组放置')
  return '按 ' + seed.id + ' 与实装依据放置 ' + additions.length + ' 个零件'
}
