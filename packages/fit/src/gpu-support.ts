import { map3 } from './axes.ts'
import type { ChassisInfo, FitContext, CaseFit, SupportInfo, Triple, Bounds, FitState } from './types.ts'
import { slideKeepouts } from './case-adjustments.ts'
import { CardLayout } from './specs-storage.ts'
import { fitToWorld } from './case-profiles.ts'
import { fanBounds } from './fan-pose.ts'
const overlap = (a: Bounds, b?: Bounds) =>
  a?.min && b?.min && a.min.every((n, i) => Math.min(a.max[i]!, b.max[i]!) - Math.max(n, b.min[i]!) > 0.05)

// A working range is not an installation plane. Search only surfaces registered
// in the active chassis pose, starting near the free end of the graphics card.
export function supportSeat(
  h: ChassisInfo,
  c: CaseFit | undefined,
  s: Pick<
    SupportInfo,
    'size' | 'footprint' | 'base' | 'pad' | 'bounds' | 'column' | 'maxHeight' | 'minHeight' | 'magneticOnly'
  >,
  extra: Bounds[] = [],
): FitState['support'] {
  const g = c?.gpu
  if (
    !g ||
    !CardLayout.is(h?.layout, CardLayout.DIRECT) ||
    c.riser ||
    c.rearDirect ||
    fitToWorld(h).elements[5] < 0.9999
  )
    return
  const obstacles = [
    ...slideKeepouts(h.keepouts || [], c.boardSlides),
    c.psu?.box,
    ...(c.fans || []).map((f) => f.box),
    ...extra,
  ]
  for (const f of h.mounts?.fans || []) {
    if (!f.installedThickness || !f.installed?.length) continue
    const thickness = f.installedThickness
    const center = map3(f.at, (n, i) => n + (f.into[i] * thickness) / 2)
    const size = fanBounds(f, undefined, f.size, f.installedThickness)
    obstacles.push({
      min: map3(center, (n, i) => n - size[i] / 2),
      max: map3(center, (n, i) => n + size[i] / 2),
    })
  }
  const [width, depth] = s.footprint ?? [s.size[0], s.size[2]]
  const local = s.bounds ?? {
    min: [s.base[0] - width / 2, s.base[1], s.base[2] - depth / 2],
    max: [s.base[0] + width / 2, s.base[1] + s.size[1], s.base[2] + depth / 2],
  }
  const placed = (box: Bounds, center: Triple): Bounds => ({
    min: map3(box.min, (n, i) => n - s.base[i] + center[i]),
    max: map3(box.max, (n, i) => n - s.base[i] + center[i]),
  })
  const dx = s.pad[0] - s.base[0],
    dz = s.pad[2] - s.base[2]
  for (const surface of h.supportSurfaces || []) {
    const y = surface.min[1],
      rise = g.min[1] - y
    if (rise < s.minHeight || rise > s.maxHeight || (surface.magnetic === false && s.magneticOnly)) continue
    const lowX = Math.max(surface.min[0] + width / 2, g.max[0] - (g.max[0] - g.min[0]) * 0.38 - dx)
    const highX = Math.min(surface.max[0] - width / 2, g.max[0] - 6 - dx)
    const lowZ = Math.max(surface.min[2] + depth / 2, g.min[2] + 6 - dz)
    const highZ = Math.min(
      surface.max[2] - depth / 2,
      g.max[2] - 4 - dz,
      (h.sideInnerZ?.positive ?? Infinity) - local.max[2] + s.base[2],
    )
    if (highX < lowX || highZ < lowZ) continue
    for (let x = highX; x >= lowX; x -= 2)
      for (let z = highZ; z >= lowZ; z -= 2) {
        const box = placed(local, [x, y, z])
        if (box.min[2] < (h.sideInnerZ?.negative ?? -Infinity)) continue
        if (obstacles.some((o) => overlap(box, o))) continue
        // Body and base have different footprints. The support pad is the
        // sole moving contact. The display column must clear the GPU shroud.
        const column = s.column ? placed(s.column, [x, y, z]) : box
        if (overlap(column, g)) continue
        return { surface: surface.label, base: [x, y, z], box, rise, delta: rise - s.pad[1] + s.base[1] }
      }
  }
}
export function fitSupport({
  v,
  fit,
  rows,
  unplaced,
  add,
}: Pick<FitContext, 'v' | 'fit' | 'rows' | 'unplaced' | 'add'>) {
  if (!v.support) return
  const h = v.chassis
  const pose =
    !!h &&
    !(['board', 'gpu', 'chassis'] as const).some((k) => !v[k] || unplaced.has(k)) &&
    supportSeat(h, fit.case, v.support)
  if (!pose) {
    unplaced.add('support')
    add(
      'check',
      ['support', 'gpu', 'chassis'],
      '显卡支架未定位',
      !h?.supportSurfaces?.length ? '缺少经核实的承重平面。' : '请核对显卡朝向、托臂行程和底座空间。',
      rows.support?.url,
    )
    return
  }
  fit.support = pose
  add(
    'check',
    ['support', 'gpu'],
    pose.surface + ' · ' + Number(pose.rise.toFixed(1)) + ' mm',
    '按显卡外廓估算，需核对吸附面、托点与风扇间距。' +
      (v.support.display ? '另核对屏幕供电和数据接口。' : ''),
    rows.support?.url,
  )
}
