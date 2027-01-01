import type {
  AtlasScene,
  AtlasView,
  Triple,
  ProfilePart,
  AtlasMarker,
  AtlasShot,
  AssemblyProduct,
  ModelComponent,
  AtlasAssembly,
} from '@partscope/fit/types'
import { m2ContactShot } from '../recipes/drive-stock.ts'
// Projection into the same camera contract as the motherboard packages.
// Coordinates and ownership always come from the locked BOM.
type AssemblyArea = Pick<AtlasAssembly['areas'][number], 'id' | 'part' | 'hide' | 'direction'> & {
  marker?: unknown
}
interface ProjectionData extends Pick<AssemblyProduct, 'selector'> {
  data: { components: Pick<ModelComponent, 'id' | 'role' | 'kind' | 'side' | 'size' | 'center'>[] }
  assembly: Pick<AtlasAssembly, 'lighting' | 'receipt'> & {
    areas: AssemblyArea[]
    width?: number
    height?: number
  }
}
export function assemblyProfile(p: ProjectionData): AtlasScene & { markers: AtlasMarker[] } {
  const { areas } = p.assembly,
    members = p.data.components,
    byId = new Map(members.map((q) => [q.id, q]))
  const ids = (list: string[] = []) =>
    members.filter((q) => !!q.role && list.includes(q.role)).map((q) => q.id)
  const covers = members.filter(
    (q) => q.side === 'front' && ['spreader', 'guard', 'label', 'shroud'].includes(q.kind ?? ''),
  )
  const hidden = [
    ...new Set([
      ...covers.map((q) => q.id),
      ...ids(
        areas
          .flatMap((q) => q.hide ?? [])
          .filter((id) => areas.find((a) => a.id === id)?.direction === 'front'),
      ),
    ]),
  ]
  const views: Record<string, AtlasView> = {
    normal: { view: 'angle', direction: [0.23, -0.58, 1], tilt: -0.12, hidden: [] },
    inside: { view: 'inside', direction: [0, -0.08, 1], fit: 1.107, hidden },
    explode: { view: 'explode', direction: [0.42, -1, 0.63], amount: 1, fit: 1.105, hidden: [] },
    back: { view: 'back', direction: [0, -0.08, -1], fit: 1.104, hidden: [] },
  }
  const shots: Record<string, AtlasShot> = Object.create(null),
    pick: Record<string, string> = Object.create(null),
    markers: AtlasMarker[] = [],
    parts: ProfilePart[] = []
  for (const a of areas) {
    const part = byId.get(a.part)
    const owners = ids([a.id])
    for (const key of owners) pick[key] = a.id
    parts.push({ id: a.id })
    if (!part) continue
    const reverse = a.direction === 'back'
    const edge = a.direction === 'edge'
    const sub = owners.length > 1
    const direction: Triple = reverse ? [0, -0.095, -1] : edge ? [0.84, -0.22, 1] : [0.078, -0.21, 1]
    const frame = sub && owners.length <= 8 ? owners : part.id
    const fit = Array.isArray(frame) ? 1.38 : Math.max(...part.size) < 3 ? 2.36 : 1.27
    shots[a.id] = {
      main: { view: 'detail', target: part.id, frame, direction, fit, hidden: ids(a.hide), lit: [] },
    }
    const shot = shots[a.id]!.main!
    if (
      p.assembly.width != null &&
      p.assembly.height != null &&
      a.id === 'interface' &&
      p.assembly.receipt?.gauges?.some((g) => g.faces && ['m2-m', 'm2-bm'].includes(g.type))
    ) {
      const { width, height } = p.assembly
      const contact = (face: string) => ({ ...shot, ...m2ContactShot(width, height, face) })
      shots[a.id]!.contact = { front: contact('front'), back: contact('back') }
    }
    const sources = p.assembly.lighting?.surfaces.filter((s) => s.kind === 'led' && owners.includes(s.part))
    if (sources?.length) {
      Object.assign(shot, { frame: owners, direction: [0, 1, 0.13], up: [0, 0, 1], fit: 1.108 })
      shots[a.id]!.points = Object.fromEntries(
        sources.map((s): [string, AtlasView] => [
          s.part,
          {
            ...shot,
            frame: s.part,
            target: s.part,
            direction: [0, 0.47, s.side === 'back' ? -1 : 1],
            up: [0, 1, 0],
            fit: 2.18,
          },
        ]),
      )
    }
    if (
      p.assembly.width != null &&
      p.assembly.height != null &&
      a.part === 'side-mirrors' &&
      p.assembly.lighting?.profile === 'sl-inf'
    ) {
      Object.assign(shot, {
        frame: '@mirror',
        direction: [0.23, -1, 0.158],
        up: [0, 0, 1],
        center: [p.assembly.width / 2, p.assembly.height - 0.22, 0],
        width: p.assembly.width * 1.113,
        fitHeight: 43,
      })
    }
    if (p.assembly.width != null && a.part === p.selector?.selector) {
      Object.assign(shot, {
        frame: '@selector',
        center: [p.assembly.width / 2, part.center[1], part.center[2]],
        width: 46,
        fitHeight: 23,
        direction: [0.045, -0.197, -1],
      })
    }
    const [x, y, z] = part.center
    // A fan frame, connector or die carrier can be hollow at its centre.
    // A reviewed point uses the BOM's millimetre coordinates. An omitted
    // or invalid override leaves the pre-existing projection untouched.
    const marker = a.marker && typeof a.marker === 'object' ? a.marker : undefined
    const at = marker && 'origin' in marker ? marker.origin : undefined
    const measured = Array.isArray(at) && at.length === 3 && at.every(Number.isFinite)
    markers.push({
      part: a.id,
      owner: a.part,
      rear: reverse,
      covered:
        marker && 'covered' in marker && typeof marker.covered === 'boolean'
          ? marker.covered
          : !!a.hide?.length,
      cover:
        marker && 'cover' in marker && typeof marker.cover === 'boolean'
          ? marker.cover
          : hidden.includes(part.id),
      origin: measured ? [at[0], at[1], at[2]] : [x, y, z + (reverse ? -0.5 : 0.5) * part.size[2]],
    })
  }
  return { views, markers, parts, targets: { m2all: '@none' }, pick, shots, assembly: true }
}
