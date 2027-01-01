import type { Project, FitReport } from './project-types.ts'
import { policy } from '../rules/contract.ts'
import { hash, need } from './util.ts'

// Only the local assembly exporter creates these certificates. GLB extras,
// inventory imports and client-submitted exemptions cannot populate them.
// Changing even one footprint, the mesh or the tolerance invalidates the
// entire record. In that case the generic part-box check remains in force.
export const method = 'partscope-instance-columns-1'
function key(doc: Project, record: FitReport) {
  need(doc.model, 'Missing model')
  const { width, height, depth } = doc.identity
  return hash({
    method,
    asset: doc.model.hash,
    inspection: doc.model.data,
    width,
    height,
    depth,
    ...(record.passages
      ? {
          zones: doc.bom.zones.map((z) => [
            z.id,
            z.kind,
            z.x,
            z.y,
            z.z,
            z.d,
            z.w,
            z.h,
            z.r,
            z.angle,
            z.allowed,
          ]),
        }
      : {}),
    parts: doc.bom.parts.map((p) => [p.id, p.physical, p.x, p.y, p.z, p.w, p.h, p.d, p.angle]),
    record,
  })
}
export function bindFit(doc: Project, report: FitReport) {
  need(report.method === method && report.tolerance === policy.maxCollisionMM, '装配校验方法不匹配')
  need(report.candidates === report.separated.length + report.intersections.length, '装配校验记录不完整')
  need(doc.model, 'Missing model')
  doc.model.clearance = { digest: key(doc, report), report }
}
export function validFit(doc: Project) {
  const c = doc.model?.clearance,
    r = c?.report
  if (!c || r?.method !== method || r.tolerance !== policy.maxCollisionMM || c.digest !== key(doc, r))
    return null
  return r
}
