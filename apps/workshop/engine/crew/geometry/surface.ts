import type { GeometryState, LockedGroup, AssemblyRecipe, AssemblyChoice } from './types.ts'
import type { GeometryInputs } from './contract.ts'
import { Ray, Vector3 } from 'three'
import { need, requireValue, round } from '../../util.ts'
import { readGLB } from '../../stock/shape.ts'
import { build, localKey } from './build.ts'

// Local material measurements only. An installed legend may not support a
// second one, so compile the backing body without its supplementary ink.
export async function probeSurface(
  v: Pick<GeometryState, 'lib' | 'doc' | 'partById' | 'groups' | 'stamp'> & {
    recipe: AssemblyRecipe
    decisions: ReadonlyMap<string, AssemblyChoice>
  },
  q: GeometryInputs['geometry_surface'],
  signal?: AbortSignal,
) {
  const p = requireValue(v.partById.get(q.owner), '找不到实体 ' + q.owner)
  const choice = requireValue(v.decisions.get(p.id), '先锁定当前封装和安装姿态')
  let groups: LockedGroup[] = []
  if (choice.item.mode === 'custom') {
    const g = requireValue(v.groups.get(p.id), '先定义此零件的实体结构')
    const segments = g.segments.filter((s) => !s.text)
    groups = [{ ...g, segments, pose: localKey(v.doc, p, choice, segments) }]
  }
  const recipe = { ...v.recipe, groups }
  const bytes = await build(v.lib, v.doc, recipe, [p], signal)
  const { scene } = await readGLB(bytes)
  const mesh = requireValue(scene.listChildren()[0]?.getMesh(), 'Missing surface mesh')
  const sign = q.face === 'upper' ? 1 : -1
  const probes: {
    ray: Ray
    point: number[]
    best: null | { z: number; surface: string; normal: number[] }
  }[] = q.points.map(([x, y]) => ({
    ray: new Ray(new Vector3(x, -y, sign * (p.d / 2 + 1)), new Vector3(0, 0, -sign)),
    point: [x, y],
    best: null,
  }))
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3(),
    s = new Vector3(),
    u = new Vector3()
  let triangles = 0
  for (const prim of mesh.listPrimitives()) {
    signal?.throwIfAborted()
    const pos = requireValue(prim.getAttribute('POSITION')?.getArray(), 'Missing positions')
    const index = prim.getIndices()?.getArray()
    const n = index?.length || pos.length / 3
    const label = prim.getMaterial()?.getName() || 'surface'
    const vertex = (out: Vector3, k: number) =>
      out.fromArray(pos, (index ? index[k]! : k) * 3).multiplyScalar(1000)
    triangles += n / 3
    need(triangles * probes.length <= 60e6, '模型较大，请分批读取表面点')
    for (let j = 0; j < n; j += 3) {
      vertex(a, j)
      vertex(b, j + 1)
      vertex(c, j + 2)
      const x = Math.min(a.x, b.x, c.x),
        X = Math.max(a.x, b.x, c.x)
      const y = Math.min(a.y, b.y, c.y),
        Y = Math.max(a.y, b.y, c.y)
      for (const row of probes) {
        const o = row.ray.origin
        if (o.x < x || o.x > X || o.y < y || o.y > Y || !row.ray.intersectTriangle(a, b, c, true, hit))
          continue
        if (row.best && sign * row.best.z >= sign * hit.z) continue
        const normal = s.subVectors(b, a).cross(u.subVectors(c, a)).normalize()
        row.best = {
          z: hit.z,
          surface: label,
          normal: [normal.x, -normal.y, normal.z].map((t) => round(t, 5)),
        }
      }
    }
  }
  const points = probes.map(({ point, best }) =>
    best
      ? {
          point,
          ...best,
          z: round(best.z, 5),
          textAt:
            best.normal[2]! * sign > 0.999
              ? ([point[0]!, point[1]!, round(best.z + sign * 0.006, 5)] as [number, number, number])
              : null,
        }
      : { point, z: null, textAt: null },
  )
  return {
    owner: p.id,
    stamp: v.stamp,
    face: q.face,
    triangles,
    points,
    note: '原始封装中心局部坐标。textAt 仅表示该采样点的平面高度，不证明字样或实装。下表面贴字须翻转法向。',
  }
}
