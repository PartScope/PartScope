import type { BoardProfile } from '@partscope/fit/types'
import type { Project, Vector } from './project-types.ts'
// Production boards share the renderer and interaction contract. A profile
// references geometry and finite configuration data. No board-specific scripts.
import type { Library } from './library.ts'
import { validateProfile, format, routePlan, sessionFor } from '../standard/board.ts'
import { need, hash, normalize } from './util.ts'

export const profileRequired = (doc: Project) => doc.category === 'board' && !doc.sandbox
const fingerprint = (doc: Project) =>
  hash({
    id: doc.id,
    model: doc.model?.hash,
    parts: doc.bom.parts.filter((p) => p.physical),
    identity: doc.identity,
    facts: doc.facts,
  })
function link(value: string) {
  try {
    const u = new URL(value)
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) &&
      !/(?:\.local|\.internal|\.lan)$/i.test(u.hostname) &&
      !/(?:token|secret|signature|authorization|key)=/i.test(u.search)
    )
  } catch {
    return false
  }
}
function clean(value: unknown, depth = 0) {
  need(depth < 26, '交互定义的层级过深')
  if (typeof value === 'string') {
    if (link(value)) return
    need(
      !/(?:[a-z]:[\\/]|\\\\|file:\/\/|\/(?:Users|home|private|tmp)\/|https?:\/\/|javascript:|data:[^ ]*,|[\w.+-]+@[\w.-]+\.\w{2,}|access_token=|[a-f0-9]{64}|\b(?:serial\s*number|S\/N|SN)\s*[:=]|序列号\s*[：:])/i.test(
        value,
      ),
      '交互定义中存在非公开字段或不适合分发的来源',
    )
  } else if (value && typeof value === 'object') {
    const entries: [string, unknown][] = Object.entries(value)
    for (const [k, v] of entries) {
      need(!['__proto__', 'constructor', 'prototype'].includes(k), '无效属性')
      clean(v, depth + 1)
    }
  }
}
export interface RegisteredBoard extends BoardProfile {
  catalog: {
    type: number
    name: string
    url: string
    tags: string[]
    specs: [string, [string, string, number?][]][]
  }
  references: [string, string][]
  storageRef: [string, string]
}
function validate(doc: Project, value: unknown): asserts value is RegisteredBoard {
  need(value && typeof value === 'object', '缺少主板交互定义')
  const d = value as RegisteredBoard
  need(profileRequired(doc) && doc.model, '请先检入对应的主板模型')
  need(d?.format === format && d.engine === 'glb' && d.id === doc.id, '交互标准、板型或渲染类型不符')
  const panel = d.catalog
  need(
    panel && panel.type === 0 && link(panel.url) && normalize(panel.name) === normalize(doc.identity.name),
    '交互清单必须带有对应产品的型号与官方来源',
  )
  need(
    Array.isArray(d.parts) && d.parts.length <= 20000 && d.variants?.length > 0 && d.variants.length <= 512,
    '缺少交互分件或通道模式',
  )
  clean(d)
  const components = doc.bom.parts
    .filter((q) => q.physical)
    .map((q) => ({ ...q, center: [q.x, q.y, q.z] as Vector, size: [q.w, q.h, q.d] as Vector }))
  const issues = validateProfile(d, { id: doc.id, components })
  need(
    !issues.length,
    '交互检查失败 ' +
      issues
        .slice(0, 3)
        .map((e) => e.message)
        .join(' / '),
    422,
    'UX_INVALID',
  )
  const byId = new Map(components.map((c) => [c.id, c]))
  for (const p of d.parts) {
    if (p.source) need(link(p.source), '分件资料链接无效 ' + p.id)
    const part = byId.get(p.id)
    if (p.anchor && part)
      need(
        p.anchor.every((v, i) => part.center[i] != null && Math.abs(v - part.center[i]) < 0.02),
        '交互锚点已偏离模型 ' + p.id,
      )
  }
  for (const [title, url] of [...d.references, ...(d.evidence || []), d.storageRef])
    need(title && link(url), '缺少有效的公开资料来源 ' + title)
  for (const [, rows] of panel.specs)
    for (const [, value, target] of rows) {
      need(value != null && (target == null || !!d.parts[target]), '规格指向未建模的零件')
    }
  need(panel.tags?.length && d.usb?.every((k) => d.parts.some((p) => p.id === k)), '缺少平台标签或 USB 端点')
  for (const mode of d.variants) {
    for (const memoryMode of d.memory.topologies) {
      const s = sessionFor(d, { values: mode.when, memoryMode })
      for (const k of Object.keys(d.routes)) routePlan(s, k)
    }
  }
}
export function setProfile(lib: Pick<Library, 'putJSON'>, doc: Project, bytes: Buffer) {
  need(Buffer.isBuffer(bytes) && bytes.length < 10 * 1024 * 1024, '请选择交互板型 JSON（10 MB 以内）')
  const d: unknown = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
  validate(doc, d)
  return (doc.profile = {
    format,
    blob: lib.putJSON(d),
    model: fingerprint(doc),
    parts: d.parts.length,
    modes: d.variants.length,
    paths: Object.keys(d.routes).length,
    muxes: Object.keys(d.muxes || {}).length,
  })
}
export function profileIssue(lib: Library, doc: Project) {
  if (!profileRequired(doc) || !doc.model) return ''
  if (!doc.profile) return '请关联 BoardUX 交互定义，核对特写、I/O 与通道追踪'
  if (doc.profile.model !== fingerprint(doc)) return '板型、清单或几何已更改，请重新核对交互定义'
  try {
    validate(doc, lib.data(doc.profile.blob))
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return e.message
  }
  return ''
}
