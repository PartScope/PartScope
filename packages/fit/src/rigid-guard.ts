import type { Matrix4 } from 'three'
import type { CaseFit } from './fit-state.ts'
import type { Selection, FitContext, Bounds, Triple } from './types.ts'
import { CardLayout } from './specs-storage.ts'
// Optional direct-mount checks. A chassis declares the solid keepouts that can be
// compared with installed components. Uncalibrated cases and risers stay untouched.
import { Box3, Vector3 } from 'three'
import { parkedHardware } from './case-fit.ts'
import { caseMatrices } from './placement.ts'
import { storageHidden } from './storage.ts'
import { replacedFans } from './liquid.ts'

type Solid = Bounds & { id?: string; owner?: string }
const xyz = (a: unknown): a is Triple => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const valid = (b: Bounds) => xyz(b?.min) && xyz(b?.max) && b.max.every((v, i) => v > b.min[i]!)
const shifted = (b: Solid, t?: Matrix4) => {
  if (!t) return b
  const q = new Box3(new Vector3(...b.min), new Vector3(...b.max)).applyMatrix4(t)
  return { ...b, min: q.min.toArray(), max: q.max.toArray() }
}

// The PCI insertion lift is already included in rearLocks.gpu.at.
function installedCard(v: Selection, c?: CaseFit) {
  const b = v.board,
    data = v.gpu?.cableBounds,
    tip = v.gpu?.edge?.tip,
    at = c?.rearLocks?.gpu?.at
  if (!b) return []
  const seat =
    b.rules?.frame?.seats?.[b.expansionSlots?.find((s) => s.primary)?.id ?? b.mount?.peg?.id ?? b.peg ?? '']
  const axis = seat?.axis || [1, 0, 0]
  if (
    !seat ||
    !xyz(axis) ||
    Math.hypot(axis[0] - 1, axis[1], axis[2]) > 0.0001 ||
    !xyz(at) ||
    !xyz(tip) ||
    data?.version !== 1 ||
    data.frame?.base !== 'edge.tip' ||
    !xyz(data.frame.tip) ||
    data.frame.tip.some((n, i) => Math.abs(n - tip[i]!) > 0.001) ||
    data.frame.unit !== 'mm' ||
    data.frame.axes?.join?.() !== 'tail,awayFromBoard,fanSide' ||
    !Array.isArray(data.boxes) ||
    data.boxes.length > 128 ||
    !data.boxes.every(valid)
  )
    return []
  const [x, y, z] = at
  return data.boxes.map(({ id, min: a, max: b }): Solid => ({
    id,
    label: '显卡',
    min: [x + a[0], y - b[2], z + a[1]],
    max: [x + b[0], y - a[2], z + b[1]],
  }))
}

// The smallest side of an AABB intersection ranks candidate witnesses. It
// does not give penetration distance into the underlying triangulated solid.
export function witness(A: Solid[], B: Solid[], tolerance: number) {
  let best:
      | { a?: string; b?: string; label?: string; other?: string; overlap: number[]; depth: number }
      | undefined,
    rank = tolerance
  for (const a of A)
    for (const b of B) {
      const overlap = a.min.map((n, i) => Math.min(a.max[i]!, b.max[i]!) - Math.max(n, b.min[i]!))
      const depth = Math.min(...overlap)
      if (depth <= rank + 1e-8) continue
      rank = depth
      best = {
        a: a.id,
        b: b.id || b.owner,
        label: a.label || a.id,
        other: b.label || b.id,
        overlap: overlap.map((n) => +n.toFixed(3)),
        depth: +depth.toFixed(3),
      }
    }
  return best
}

export function checkRigid({ v, fit, unplaced, add }: Pick<FitContext, 'v' | 'fit' | 'unplaced' | 'add'>) {
  const h = v.chassis,
    c = fit.case,
    b = v.board,
    spec = h?.rigidGuards
  if (
    !CardLayout.is(h?.layout, CardLayout.DIRECT) ||
    !h?.mounts ||
    c?.riser ||
    spec?.version !== 1 ||
    !c ||
    !xyz(c.origin) ||
    !b ||
    unplaced.has('board') ||
    unplaced.has('chassis') ||
    (b.rules?.frame?.turns && b.rules.frame.pciSpace !== 'installed')
  )
    return
  const moves = caseMatrices(c, unplaced, false)
  const hidden = parkedHardware(h, c.powerMount, !!v.psu && !unplaced.has('psu'))
  for (const k of storageHidden(fit)) hidden.add(k)
  for (const k of replacedFans(h, fit, unplaced)) hidden.add(k)
  if (c.posts && 'hidden' in c.posts) for (const k of c.posts.hidden || []) hidden.add(k)
  if (c.removeSideBracket && !unplaced.has('cooler'))
    for (const k of h.groups?.sideBracket || []) hidden.add(k)
  const { width: w, height: d, thickness: t } = b.mount || {},
    [x, y, z] = c.origin
  const targets: Record<'board' | 'cooler' | 'gpu', Solid[]> = {
    board:
      w != null && d != null && t != null && [w, d, t].every((n) => Number.isFinite(n) && n > 0)
        ? [{ id: 'pcb', label: '主板 PCB', min: [x, y - d, z - t], max: [x + w, y, z] }]
        : [],
    cooler: !v.cooler || unplaced.has('cooler') ? [] : (c.coolerZones || []).filter(valid),
    gpu: !v.gpu || unplaced.has('gpu') ? [] : installedCard(v, c),
  }
  const report = (
    key: string,
    other: string,
    hit: ReturnType<typeof witness>,
    title: string,
    block: boolean,
  ) => {
    if (!hit) return
    fit.rigidContacts ??= []
    fit.rigidContacts.push({ key, peer: other, ...hit })
    const stop = block && key === 'cooler'
    const message =
      hit.label +
      '与' +
      hit.other +
      '的分段包络在 X、Y、Z 方向分别重叠 ' +
      hit.overlap.join(' / ') +
      ' mm。' +
      (stop ? '该散热器姿态未装入，请换向或更换散热器。' : '请核对支点、折边与实际孔位。')
    add(stop ? 'bad' : 'check', [key, other], title, message, h.manual)
    if (stop) unplaced.add(key)
  }
  const tol =
    spec.tolerance != null && Number.isFinite(spec.tolerance)
      ? Math.min(0.5, Math.max(0.01, spec.tolerance))
      : 0.1
  if (spec.coolerCard)
    report(
      'cooler',
      'gpu',
      witness(targets.cooler, targets.gpu, tol),
      '散热器与显卡包络相交',
      spec.coolerCard === 'block',
    )
  if (!Array.isArray(spec.rules)) return
  for (const rule of spec.rules.slice(0, 32)) {
    const { key, owners, title, mode, solids } = rule || {}
    if (
      !['board', 'gpu', 'cooler'].includes(key) ||
      !targets[key].length ||
      !Array.isArray(owners) ||
      typeof title !== 'string'
    )
      continue
    const shapes = solids || h.keepouts
    if (!Array.isArray(shapes)) continue
    const body = shapes
      .filter((q) => valid(q) && owners.includes(q.owner) && !hidden.has(q.owner))
      .map((q) => shifted(q, moves.get(q.owner)))
    report(key, 'chassis', witness(targets[key], body, tol), title, mode === 'block')
  }
}
