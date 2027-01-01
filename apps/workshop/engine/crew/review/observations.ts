import type { Observation } from './records.ts'
import type { Measurement } from './measure.ts'
import type { JobContext } from '../types.ts'
// Non-authorizing notes by the independent inspector. They only refer to
// probes and part records actually read in this turn. They cannot clear a
// rejection, set a decision, change the work order or supply missing proof.
import type { Library } from '../../library.ts'
import { need, requireValue, hash, now } from '../../util.ts'
import { unchanged, get, put } from './state.ts'
import { admission, measured } from './gates.ts'
export function inspectionNotes(lib: Library, id: string, stamp: string, token: string) {
  const notes = get(lib, id, 'notes', stamp) || []
  return notes.filter((n) => n.binding === stamp && n.admission === token)
}
export function inspectionJournal(ctx: JobContext) {
  const seen = new Set<string>(),
    lines = new Map<string, Map<string, Measurement>>()
  return {
    read(binding: string, ids: string[]) {
      for (const id of ids) seen.add(binding + '/' + id)
    },
    probe(binding: string, measurements: Measurement[]) {
      for (const q of measurements)
        for (const id of new Set(q.hits.map((p) => p.id))) {
          const key = binding + '/' + id
          if (!lines.has(key)) lines.set(key, new Map())
          const bag = lines.get(key)!
          if (bag.size < 24) bag.set(hash(q), q)
        }
    },
    log({ binding: stamp, part, observation, limit, source }: Observation) {
      const { doc, rev } = unchanged(ctx, stamp),
        { lib, id } = ctx
      const rec = get(lib, id, 'inspection', stamp),
        chain = admission(lib, doc)
      need(measured(rec, doc.model, stamp, chain), '请先调用 review_inspect 完成本版独立量测')
      const p = requireValue(
        doc.bom.parts.find((q) => q.id === part && q.physical),
        '需提供检入的实体编号',
      )
      const key = stamp + '/' + part
      need(seen.has(key), '请先在本轮调用 review_part 核实部件与装配说明')
      const hits = lines.get(key)
      need(hits?.size, '请先用 review_probe 实际命中这个部件')
      need(/\d/.test(observation), '请具体写明本次测线的读数和位置')
      if (source)
        need(
          doc.sources.some((s) => s.id === source && !s.quarantine && lib.present(s.hash)),
          '只能引用本版未隔离的原件',
        )
      const data = {
        part,
        name: p.name,
        observation,
        limit,
        source,
        binding: stamp,
        admission: rec.admission,
        model: rec.model,
      }
      const ticket = hash(data)
      const notes = get(lib, id, 'notes', stamp) || []
      if (!notes.some((n) => n.ticket === ticket)) {
        need(notes.length < 1024, '复测记录已达上限')
        const measurements = [...hits.values()],
          probes = hash(measurements)
        put(lib, id, ['rays', stamp, probes], measurements)
        put(
          lib,
          id,
          ['notes', stamp],
          [...notes, { ...data, ticket, probes, rays: hits.size, rev, at: now(), session: ctx.session }],
        )
        ctx.event?.({
          type: 'note',
          text: '复测 · ' + part + ' · ' + observation + (limit ? '　未核实范围 · ' + limit : ''),
        })
      }
      return {
        recorded: true,
        part,
        ticket,
        rays: hits.size,
        notice: '仅留存复测记录，未通过验收或关闭退回单。确认缺陷仍须调用 review_rework。',
      }
    },
  }
}
