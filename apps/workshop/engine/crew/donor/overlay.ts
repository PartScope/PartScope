import { at } from '../../coordinates.ts'
import type { GrantRef } from './types.ts'
import type { XY } from '../../project-types.ts'
import type { Board } from './annotation-frame.ts'
// The authorized image has its own registration. Do not add its source,
// marked positions or keepouts to the target BOM or target image list.
import type { Library } from '../../library.ts'
import { hash, need, round, safeId } from '../../util.ts'
import { sample } from './annotation-frame.ts'
import { donorAnnotationState } from './annotation.ts'

type Marker = {
  id: string
  proof: string
  sourceHash: string
  sourceBox: number[]
  category: string
  kind?: string
  level: string
  x: number
  y: number
  z: number
  d: number | null
  angle?: number
  side?: string
  detail?: string
  uncertainty?: { xy: number; z: number | null; height: number | null }
} & (
  | { name: string; w: number; h: number; r?: never }
  | { r: number; name?: never; w?: number; h?: number }
  | { w: number; h: number; name?: never; r?: number }
)
interface Layer {
  source: {
    id: string
    hash: string
    width: number
    height: number
    role: string
    level: string
    title?: string
    transform: { usage: string; mmToPX: number[]; rms?: number; maxCheck?: number } | null
  }
  frame: Pick<Board, 'edgeX' | 'pcbWidth' | 'bottom'> & { face: string }
  level: string
  registration: string
  proof: string
  phase: string
  progress: number
  inventory: object
  parts: Marker[]
  zones: Marker[]
  limits: string[]
  unresolved: { region: string; detail: string }[]
  issues: string[]
}
const zoneNames: Record<string, string> = {
  hole: '安装孔',
  key: '键槽',
  contact: '触点净空',
  latch: '锁扣净空',
}
export function donorLayer(key: string, m: Layer) {
  safeId(key)
  const s = m.source
  need(
    s?.role === 'layout' &&
      s.level === 'inferred' &&
      s.transform?.usage === 'layout' &&
      m.level === 'inferred' &&
      m.frame?.face === 'back' &&
      m.registration &&
      m.proof,
    '授权布局缺少独立标定',
  )
  const fit = s.transform
  const src = {
    id: s.id,
    width: s.width,
    height: s.height,
    label: s.title || '银色参照板 · 可见布局',
    side: 'back',
    hash: s.hash,
    category: 'teardown',
    role: 'teardown',
    mode: 'native',
    registered: true,
    canProject: false,
    view: 'bare',
    level: 'inferred',
    rms: s.transform.rms,
    maxCheck: s.transform.maxCheck,
    image: '/api/crew/' + key + '/donor-image?' + new URLSearchParams({ source: s.id, hash: s.hash }),
  }
  function marker(p: Marker, zone: boolean) {
    need(
      p.proof === src.id &&
        p.sourceHash === src.hash &&
        p.level === 'inferred' &&
        (zone || p.side === 'back'),
      '实测来源或贴装面已更新',
    )
    const mm: XY = [p.x, p.y],
      [u, v] = sample(m.frame, fit, mm),
      px: XY = [round(u, 3), round(v, 3)]
    const x = at(p.sourceBox, 0),
      y = at(p.sourceBox, 1),
      w = at(p.sourceBox, 2),
      h = at(p.sourceBox, 3)
    need(
      [...mm, ...px, x, y, w, h].every(Number.isFinite) &&
        w > 0 &&
        h > 0 &&
        x >= 0 &&
        y >= 0 &&
        x + w <= s.width + 0.01 &&
        y + h <= s.height + 0.01 &&
        px[0] >= x - 0.1 &&
        px[0] <= x + w + 0.1 &&
        px[1] >= y - 0.1 &&
        px[1] <= y + h + 0.1,
      '标注不在该份实拍范围内 ' + p.id,
    )
    let size: XY | null = null
    if (!p.r) {
      need(p.w !== undefined && p.h !== undefined, 'Missing overlay dimensions')
      size = [p.w, p.h]
    }
    return {
      id: p.id,
      label: zone ? zoneNames[p.category] || '避让区' : p.name || p.id,
      category: zone ? 'zone' : 'part',
      family: p.category,
      kind: p.kind,
      level: 'inferred',
      side: 'back',
      source: s.id,
      sourceHash: s.hash,
      mode: 'native',
      mm,
      px,
      box: p.sourceBox,
      size,
      rotation: p.angle ?? null,
      radius: p.r ?? null,
      z: p.z,
      depth: p.d ?? null,
      note: p.detail || '沿用实拍机械基准，仅显示已标注的避让范围。',
      uncertainty: p.uncertainty || null,
    }
  }
  const data = {
    kind: 'donor',
    state: 'draft',
    phase: m.phase,
    level: 'inferred',
    registration: m.registration,
    proof: m.proof,
    digest: m.proof,
    progress: m.progress,
    inventory: m.inventory,
    sources: [src],
    parts: m.parts.map((p) => marker(p, false)),
    zones: m.zones.map((p) => marker(p, true)),
    observations: [],
    missing: [...m.limits, ...m.unresolved.map((u) => u.region + ' · ' + u.detail)],
    issues: m.issues || [],
  }
  return {
    ...data,
    version: hash({ key, proof: m.proof, registration: m.registration, source: s.hash, phase: m.phase }),
  }
}
export function donorOverlay(
  lib: Library,
  id: string,
  job: { order: { key: string }; donor?: { grant: GrantRef } },
) {
  const grant = job.donor?.grant
  if (!grant) return
  try {
    need(grant.job === job.order.key && grant.id === id, '参照授权与当前工单不符')
    const m = donorAnnotationState(lib, id, grant)
    need('source' in m && m.phase !== 'blocked', m.issues?.[0] || '参照版次已失效')
    lib.get(m.source.hash)
    return donorLayer(job.order.key, m)
  } catch (e) {
    const issues = [
      (e != null && typeof e === 'object' && 'code' in e ? e.code : undefined)
        ? e instanceof Error
          ? e.message
          : String(e)
        : '参照标注尚不可用',
    ]
    return {
      kind: 'donor',
      state: 'stale',
      level: 'inferred',
      issues,
      sources: [],
      parts: [],
      zones: [],
      missing: [],
      version: hash([id, job.order.key, issues]),
    }
  }
}
