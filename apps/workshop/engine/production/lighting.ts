import type { Project } from '../project-types.ts'
import type { Library } from '../library.ts'
import { z } from 'zod'
import { readHeader } from '../glb.ts'
import { Vector3, Quaternion } from 'three'
import { hash, need } from '../util.ts'
import { object, ident, sha256, planType } from './contract.ts'
import { finishTable } from './finish-map.ts'
import { lightProfile } from '../installed.ts'

const kind = z.enum(['led', 'bar', 'impeller', 'hubRing', 'hubMirror', 'rim', 'sideGuide', 'sideMirror'])
const surface = object({
  part: ident,
  group: ident,
  primitive: z.number().int().min(0).max(63),
  kind,
  index: z.number().int().min(0).max(199).optional(),
})
export const lightingOrder = object({
  format: z.literal('PartScope/lighting/1'),
  project: ident,
  assembly: sha256,
  sku: z.string().trim().min(1).max(145),
  profile: ident,
  evidence: z.array(ident).min(1).max(25),
  note: z.string().trim().min(12).max(540),
  surfaces: z.array(surface).min(1).max(256),
})
export type FactoryLighting = Omit<z.output<typeof lightingOrder>, 'format' | 'project' | 'surfaces'> & {
  digest: string
  surfaces: (z.output<typeof surface> & { model: string; x: number; side: string })[]
}
const role = {
  led: 'frosted',
  bar: 'frosted',
  impeller: 'blade',
  hubRing: 'frosted',
  hubMirror: 'smoke',
  rim: 'frosted',
  sideGuide: 'frosted',
  sideMirror: 'smoke',
}
// Each emitter is a real BOM part with a model and a material primitive.
// Mirrors and diffusers are only illuminated surfaces, never additional LEDs.
export function bindLight(
  lib: Library,
  rev: number,
  order: unknown,
  { write = false, expected }: { write?: boolean; expected?: string } = {},
) {
  const value = lightingOrder.parse(order),
    { project: id, assembly, sku, profile, evidence, surfaces, note } = value
  lib.compare(id, rev)
  const { doc } = lib.read(id)
  need(
    doc.factory?.receipt?.asset === assembly && doc.model?.hash === assembly && doc.identity.sku === sku,
    '灯组未对应此工单的装配与型号',
    409,
    'VERSION',
  )
  const p = planType.parse(lib.data(doc.factory.plan))
  const atlas = lightProfile(profile)
  need(atlas, '尚无此产品的灯控描述')
  for (const key of evidence) {
    const source = p.sources.find((t) => t.id === key)
    need(
      source && doc.sources.some((s) => s.hash === source.hash && !s.quarantine),
      '灯组缺少参考证据 ' + key,
    )
  }
  const finishes = finishTable(lib, doc)
  const groups = new Map(atlas.groups.map((g) => [g.id, g]))
  const { desc } = readHeader(lib.get(assembly))
  const nodes = new Map(
    (desc.nodes || []).flatMap((n) => {
      const owner = n.extras?.partscopeId
      return typeof owner === 'string' ? [[owner, n] as const] : []
    }),
  )
  const seen = new Set<string>(),
    members = new Map<string, number[]>()
  const parts = new Map(doc.bom.parts.map((q) => [q.id, q]))
  need(doc.stock, 'Missing locked stock')
  const ledger = new Map(doc.stock.locks.map((s) => [s.key, s.model]))
  const bound = surfaces.map((s) => {
    const { part, primitive, kind, group, index } = s,
      key = part + '/' + primitive
    const g = groups.get(group),
      node = p.parts.find((q) => q.id === part)
    need(g && node && parts.has(part), '未知的灯区或物料 ' + part)
    need(!seen.has(key), '发光面重复 ' + key)
    seen.add(key)
    const n = nodes.get(part),
      version = n?.extras?.stockVersion
    const model = typeof version === 'string' ? ledger.get(version) : undefined
    need(n && model && model === n.extras?.stockModel, '光窗未绑定实际装配物料 ' + part)
    need(finishes[model]?.[primitive] === role[kind], '物料发光面未通过材质复核 ' + key + ' ' + kind)
    if (kind === 'led') {
      need(
        index != null && Number.isInteger(index) && g.count != null && index < g.count,
        '灯珠逻辑地址不在灯控描述内',
      )
      need(evidence.includes(node.proof), '缺少灯珠所在照片 ' + part)
      const indices = members.get(group)
      if (indices) indices.push(index)
      else members.set(group, [index])
    } else need(index == null, '导光件不能作为单颗灯珠登记')
    const position =
      n.mesh == null ? undefined : desc.meshes?.[n.mesh]?.primitives[primitive]?.attributes.POSITION
    const pos = position == null ? undefined : desc.accessors?.[position]
    need(pos?.min && pos.max, 'Missing emitter bounds')
    const center = new Vector3().fromArray(pos.min).add(new Vector3().fromArray(pos.max)).multiplyScalar(500)
    if (n.rotation) center.applyQuaternion(new Quaternion().fromArray(n.rotation))
    const axis = n.translation?.[0] || 0
    const x = Math.round((p.size[0] / 2 + axis * 1000 + center.x) * 1000) / 1000
    need(x >= 0 && x <= p.size[0], '灯区中心超出产品边界')
    return { ...s, model, x, side: node.side }
  })
  for (const g of atlas.groups) {
    need(
      bound.some((b) => b.group === g.id),
      '未绑定 ' + g.name,
    )
    if (members.has(g.id))
      need(new Set(members.get(g.id)).size === g.count, '透镜地址与实际逻辑分区未完全对应')
  }
  const def = { assembly, profile, sku, evidence, note, surfaces: bound },
    digest = hash(def)
  if (expected) need(digest === expected, '发光面与预览不一致', 409, 'STALE')
  const result = {
    id,
    rev,
    digest,
    profile,
    groups: atlas.groups.length,
    leds: bound.filter((s) => s.kind === 'led').length,
    windows: bound.filter((s) => s.kind !== 'led').length,
  }
  if (write) {
    if (doc.factory.lighting?.digest === digest) return { ...result, unchanged: true }
    need(!doc.approval, '签核后不能改变灯组')
    doc.factory.lighting = { ...def, digest }
    result.rev = lib.commit(doc, rev, '按锁定的实物、光窗及控制区登记灯控模拟').rev
  }
  return result
}
export function lightView(doc: Project) {
  const l = doc.factory?.lighting
  if (!l || l.assembly !== doc.model?.hash || l.assembly !== doc.factory?.receipt?.asset) return
  const { digest, ...def } = l
  if (hash(def) !== digest) return
  return l
}
