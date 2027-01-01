import { grantSchema, progressSchema } from './types.ts'
import type { Progress, Grant, DonorContext } from './types.ts'
import type { Library } from '../../library.ts'
import { hash, uid, need, safeId, now } from '../../util.ts'
import { contract, target, limits, references, findRef } from './refs.ts'
const schema = 'PartScope/donor-state/1'
const namespace = 'crew/donor/1/'
const claimKey = (id: string) => namespace + 'operator/' + safeId(id) + '/' + contract
const stateKey = (g: Pick<Grant, 'proof'>) => namespace + 'progress/' + g.proof
const tagged = <T extends object>(body: T) => ({ ...body, proof: hash(body) })
function authentic<T extends { proof: string }>(record: T | undefined, message: string) {
  need(record, message, 409, 'DONOR_DIGEST')
  const { proof, ...data } = record
  need(proof && proof === hash(data), message, 409, 'DONOR_DIGEST')
  return record
}
const tx = <T>(lib: Library, op: () => T) => (lib.db.isTransaction ? op() : lib.tx(op))
function validAuthorization(text: string | undefined) {
  // The grant is host-only. The isolated worker never receives a tool
  // that can issue a grant, supply user instructions or change its scope.
  need(
    typeof text === 'string' &&
      text.length < 1000 &&
      /金色版本的裸板可以用银色板的代替/.test(text.replace(/[，。！？、,!.\s]/g, '')),
    '本工序需要操作员明示的金色裸板用银色板代替授权，不从资料或代理推断授权',
    403,
    'DONOR_AUTH',
  )
  return hash(text.trim())
}
export function issueDonorGrant(
  lib: Library,
  projectId: string | undefined,
  job: string,
  authorization?: string,
) {
  const id = safeId(projectId)
  safeId(job)
  const operator = validAuthorization(authorization)
  return tx(lib, () => {
    const { doc, digest, rev } = lib.read(id)
    need(
      doc.id === id && doc.identity.sku === target && doc.category === 'ram' && !doc.approval && !doc.sandbox,
      '这次授权只用于未签核的金色 8000 2×24 GB 目标套装',
      403,
      'DONOR_SCOPE',
    )
    const candidate = lib.cache(claimKey(id))
    if (candidate) {
      const prior = authentic(grantSchema.safeParse(candidate).data, '授权凭据已改变')
      need(
        prior.job === job && prior.operator === operator && prior.digest === digest && prior.rev === rev,
        '此授权已用于另一工单或版次，请继续原工单',
        409,
        'DONOR_SPENT',
      )
      return prior
    }
    const grant = tagged({
      schema: 'PartScope/donor-grant/1' as const,
      id,
      job,
      rev,
      digest,
      operator,
      sku: target,
      contract,
      nonce: uid('grant'),
      at: now(),
    })
    lib.cache(claimKey(id), grant)
    lib.cache(
      stateKey(grant),
      tagged({ key: grant.proof, records: {}, seen: {}, registrations: {}, verified: null }),
    )
    return grant
  })
}
export function checkedGrant(grant: unknown) {
  return authentic(grantSchema.safeParse(grant).data, '没有有效的本单操作员授权')
}
export function loadState(lib: Library, id: string, grant: unknown, job?: string) {
  const g = checkedGrant(grant)
  need(
    g.id === id &&
      g.sku === target &&
      g.contract === contract &&
      (!job || job === g.job) &&
      hash(g) === hash(lib.cache(claimKey(id)) || null),
    '授权与当前项目或订单不一致',
    403,
    'DONOR_SCOPE',
  )
  const current = lib.head(id)
  need(
    current?.rev === g.rev && current.digest === g.digest,
    '目标工程版次发生变化，请重核授权范围',
    409,
    'STALE',
  )
  const state = authentic(progressSchema.safeParse(lib.cache(stateKey(g))).data, '供料进度已改变')
  need(state.key === g.proof, '供料进度与授权不一致')
  for (const [k, item] of Object.entries(state.records)) {
    const src = findRef(k)
    need(
      item.id === k &&
        item.sku === src.sku &&
        item.role === src.role &&
        src.files[item.hash] === item.mime &&
        item.level === 'inferred' &&
        item.url === src.url &&
        item.page.url === src.page &&
        lib.present(item.hash) &&
        lib.present(item.page.hash),
      '银色供料档案缺失或来源已改变',
    )
  }
  return state
}
export function current(ctx: DonorContext) {
  ctx.signal?.throwIfAborted()
  ctx.valid()
  const { lib, id, order } = ctx
  need(order?.id === id && order?.key && ctx.session, '需在供料子工位内执行')
  return loadState(lib, id, order.donor?.grant, order.key)
}
export function mutate(ctx: DonorContext, update: (s: Omit<Progress, 'proof'>) => void) {
  return ctx.serialize(async () =>
    tx(ctx.lib, () => {
      const s = current(ctx)
      need(!s.verified, '本次供料已封存。后续只读。', 409, 'DONOR_SEALED')
      const { proof: _proof, ...data } = s
      update(data)
      const record = tagged(data)
      ctx.lib.cache(stateKey({ proof: s.key }), record)
      return record
    }),
  )
}
export const complete = (s: Progress) =>
  references.every(
    (r) => s.records[r.id] && s.seen[r.id]?.hash === s.records[r.id]?.hash && s.registrations[r.id],
  )
export function describe(s: Progress) {
  const available = references.flatMap(({ id }) => {
    const record = s.records[id]
    return record
      ? [
          {
            ...record,
            viewed: s.seen[id]?.hash === record.hash,
            transform: s.registrations[id]?.transform || null,
          },
        ]
      : []
  })
  const captured = available.length,
    viewed = available.filter((a) => a.viewed).length,
    registered = available.filter((a) => a.transform).length
  const pending = references.filter((v) => !s.records[v.id]).map((v) => v.id)
  const missing = available.filter((v) => !v.transform).map((v) => v.id)
  const phase = s.verified ? 'ready' : pending.length ? 'capture' : missing.length ? 'register' : 'verify'
  return {
    schema,
    proof: s.proof,
    grant: s.key,
    phase,
    progress: (captured * 4 + viewed + registered * 4 + (s.verified ? 2 : 0)) / 20,
    scope: 'inferred-layout-only',
    documents: captured,
    pictures: captured,
    registrations: registered,
    available,
    limits: [...limits],
    issues:
      phase === 'ready'
        ? []
        : phase === 'verify'
          ? ['待独立复算两图的接点与方向']
          : [...pending.map((k) => '待采集 ' + k), ...missing.map((k) => '待阅图并配准 ' + k)],
    verification: s.verified,
  }
}
export function donorState(lib: Library, id: string, grant: unknown) {
  try {
    return describe(loadState(lib, id, grant))
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return {
      schema,
      phase: 'blocked',
      progress: 0,
      issues: [e.message],
      limits: [...limits],
      available: [],
      documents: 0,
      pictures: 0,
      registrations: 0,
    }
  }
}
