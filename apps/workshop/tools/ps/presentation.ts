import type { StationProduct } from './station.ts'
import { readHeader } from '../../engine/glb.ts'
type Presentation = ReturnType<typeof describe> & {
  finishes?: NonNullable<import('@partscope/fit/types').HardwareProduct['rig']>['finishes']
  boardPoses?: ReturnType<typeof import('./socket-view.ts').socketPlans>
  packages?: Awaited<ReturnType<typeof import('../../engine/package-plates.ts').packagePlates>>['plates']
}
export function presentation(p: StationProduct, bytes: Buffer): Presentation {
  return describe(p, bytes)
}
function describe(p: StationProduct, bytes: Buffer) {
  const spec = p.lighting || {}
  const zones = new Set((spec.zones || []).map((q) => (typeof q === 'string' ? q : q.id)).filter(Boolean))
  let emitted = false
  for (const m of readHeader(bytes).desc.materials || []) {
    if (!m.emissiveFactor?.some((x) => x > 0)) continue
    emitted = true
    const zone = m.extras?.partscopeLight
    if (typeof zone === 'string' && zone) zones.add(zone)
  }
  if (emitted && !zones.size) zones.add('device')
  const lighting =
    !emitted || spec.fixed === true
      ? null
      : {
          zones: [...zones].map((id) => ({ id })),
          location: spec.location,
          shape: spec.shape,
          ...(spec.strips
            ? {
                strips: spec.strips,
                controller: spec.controller,
                summary: spec.summary,
                groupName: spec.groupName,
                inks: spec.inks,
              }
            : {}),
          basis:
            spec.layout === 'controller'
              ? 'controller'
              : spec.layout === 'observed'
                ? 'observed'
                : spec.layout === 'inferred'
                  ? 'inferred'
                  : 'window',
          notes:
            spec.notes || spec.note || '按模型发光区域模拟。分区数量和顺序不代表已经测得的灯珠或硬件地址。',
          sources: (spec.sources || [])
            .filter((s) => s?.title && /^https?:\/\//.test(s.url))
            .map((s) => ({ title: s.title, url: s.url })),
        }
  return {
    category: p.category,
    ...(p.evidenceKind === 'measurement' ? { evidenceKind: 'measurement' } : {}),
    scopeNote: p.scopeNote,
    hide: p.views?.hide || [],
    ...(p.views?.defaultHidden?.length ? { defaultHidden: p.views.defaultHidden } : {}),
    port: p.views?.port,
    focus: p.views?.focus || [],
    emitting: emitted && spec.fixed !== true,
    lighting,
    explodeSpace: p.explodeSpace || 'world',
  }
}
