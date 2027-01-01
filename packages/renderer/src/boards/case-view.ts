import type { AtlasScene, AtlasParts, CaseInsert, Triple, CasePose, ChassisInfo } from '@partscope/fit/types'
import type { Matrix4 } from 'three'
import { Box3, Quaternion, Vector3 } from 'three'
import { caseEditions, caseProfiles, profileMatrices, selectCaseProfile } from '@partscope/fit/case-profiles'
import { emptyCaseHidden } from '@partscope/fit/case-fit'
import { chassisMarkers } from './chassis-markers.ts'

// The BOM and the shot anchors use top-left, downward-positive millimetres.
// Only owner moves belong here. The chassis-to-board basis is a fit transform.
export function caseView(
  h: ChassisInfo,
  id: string,
  scene: AtlasScene,
  parts: AtlasParts,
  { width, height }: { width: number; height: number },
  insert?: CaseInsert | null,
  editionId?: string,
) {
  const options = caseProfiles(h)
  if (!options.length) return
  const spec = selectCaseProfile(h, id, editionId)
  // A loose spacer can be installed by an optional PSU mount. It must
  // remain off the empty chassis even when the active profile allows it.
  const hidden = emptyCaseHidden(spec)
  // Swap the seat on the very first frame too. Keep other profile and manual
  // visibility constraints independent of this purely visual choice.
  const swap = insert && insert.chosen.every((k) => parts.has(k))
  if (swap) {
    for (const owner of insert.stock) hidden.add(owner)
    for (const owner of insert.chosen) hidden.delete(owner)
  }
  const atSeat = (ids: string[]) => {
    if (!swap || !ids?.length) return ids
    const members = new Set(ids)
    const included = insert.stock.some((k) => members.has(k))
    for (const owner of insert.chosen) {
      if (included) members.add(owner)
      else members.delete(owner)
    }
    return [...members]
  }
  const moves: CasePose['moves'] = new Map()
  const alternatives = new Set([...options, ...caseEditions(h)].flatMap((o) => o.hide || []))
  const matrices = profileMatrices(spec)
  const local = ([x, y, z]: Triple) => new Vector3(x - width / 2, height / 2 - y, z)
  const drawing = ({ x, y, z }: Vector3): Triple => [x + width / 2, height / 2 - y, z]
  const vector = (v: number[], m: Matrix4) => new Vector3(...v).transformDirection(m).toArray()
  const shots = { ...scene.shots }
  for (const [key, matrix] of matrices) {
    const part = parts.get(key)
    if (!part) continue
    const box = new Box3()
      .setFromCenterAndSize(local(part.center), new Vector3(...part.size))
      .applyMatrix4(matrix)
    // Worker-safe values. Scale translations only, leaving rotations unscaled.
    const transform = matrix.toArray()
    for (let i = 12; i < 15; i++) transform[i]! *= 0.001
    moves.set(key, {
      transform,
      center: drawing(box.getCenter(new Vector3())),
      size: box.getSize(new Vector3()).toArray(),
    })
    const main = shots[key]?.main
    if (main) {
      const shot = { ...main }
      if (main.center) shot.center = drawing(local(main.center).applyMatrix4(matrix))
      if (main.direction) {
        shot.direction = vector(main.direction, matrix)
        shot.up = vector(main.up || [0, 1, 0], matrix)
      }
      shots[key] = { ...shots[key], main: shot }
    }
  }
  if (swap) {
    for (const [key, shot] of Object.entries(shots)) {
      if (!shot.main?.hidden?.length || insert.chosen.includes(key)) continue
      shots[key] = { ...shot, main: { ...shot.main, hidden: atSeat(shot.main.hidden) } }
    }
  }
  const views = { ...scene.views }
  for (const [view, group] of [
    ['inside', 'open'],
    ['frame', 'frame'],
  ] as const) {
    if (!views[view] || !spec.groups?.[group]) continue
    const extras = (views[view].hidden || []).filter((k) => !h.groups?.[group]?.includes(k))
    views[view] = { ...views[view], hidden: [...new Set([...extras, ...spec.groups[group]])] }
  }
  if (swap) {
    for (const [key, view] of Object.entries(views))
      if (view.hidden?.length) views[key] = { ...view, hidden: atSeat(view.hidden) }
  }
  if (!spec.groups || !spec.activeProfile) return
  const groups = { ...spec.groups }
  for (const [key, ids] of Object.entries(groups) as [keyof typeof groups, string[]][])
    if (Array.isArray(ids)) groups[key] = atSeat(ids).filter((k) => !hidden.has(k))
  const markers = chassisMarkers(parts, { ...spec, groups })
    .filter((mark) => !hidden.has(mark.owner))
    .map((mark) => {
      const matrix = matrices.get(mark.owner)
      if (!matrix) return mark
      return {
        ...mark,
        origin: drawing(local(mark.origin).applyMatrix4(matrix)),
        toLocal: new Quaternion().setFromRotationMatrix(matrix).invert(),
      }
    })
  return {
    def: { ...scene, shots, views },
    markers,
    pose: {
      id: spec.activeProfile.id + (spec.activeEdition ? '/' + spec.activeEdition.id : ''),
      moves,
      hidden,
      alternatives,
    },
  }
}
