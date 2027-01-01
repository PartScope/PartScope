import type { Project, Zone } from '../../project-types.ts'
// Optional visual aid for the builder and reviewer. Probe the actual assembly
// at the centre and two inner rings of each measured Z bore. A hit may be a
// screw, an intentional shoulder or a drafting error. Never gate on this.
import { Matrix4, Vector3, Ray } from 'three'
import { readGLB } from '../../stock/shape.ts'

const ring = (n: number, r: number) =>
  Array.from({ length: n }, (_, i): [number, number] => [
    r * Math.cos((i * 2 * Math.PI) / n),
    r * Math.sin((i * 2 * Math.PI) / n),
  ])
const points: [number, number][] = [[0, 0], ...ring(12, 0.5), ...ring(24, 0.9)]
const round = (n: number) => +n.toFixed(4)
export async function boreSamples(
  doc: Project,
  bytes: Buffer,
  { zones = [], owners = [], signal }: { zones?: string[]; owners?: string[]; signal?: AbortSignal } = {},
) {
  const { width, height } = doc.identity
  const rows = doc.bom.zones
    .filter(
      (z): z is Extract<Zone, { r: number }> =>
        z.kind === 'bore' && z.r > 0 && z.d > 0 && (!zones.length || zones.includes(z.id)),
    )
    .map((z) => {
      const x = z.x - width / 2,
        y = height / 2 - z.y,
        top = z.z + z.d / 2,
        bottom = z.z - z.d / 2
      return {
        z,
        x,
        y,
        top,
        bottom,
        hits: [] as { owner: string; node: string; sampleCount: number; pointMM: number[] }[],
        rays: points.map(
          ([u, v]: [number, number]) =>
            new Ray(new Vector3(x + z.r * u, y + z.r * v, top), new Vector3(0, 0, -1)),
        ),
      }
    })
  if (rows.length) {
    const { scene } = await readGLB(bytes)
    const a = new Vector3(),
      b = new Vector3(),
      c = new Vector3(),
      p = new Vector3()
    for (const root of scene.listChildren()) {
      const id = root.getName()
      if (owners.length && !owners.includes(id)) continue
      signal?.throwIfAborted()
      root.traverse((node) => {
        const mesh = node.getMesh()
        if (!mesh) return
        const mat = new Matrix4()
          .makeScale(1000, 1000, 1000)
          .multiply(new Matrix4().fromArray(node.getWorldMatrix()))
        for (const primitive of mesh.listPrimitives()) {
          const attr = primitive.getAttribute('POSITION')
          if (!attr) continue
          const v = attr.getArray(),
            idx = primitive.getIndices()?.getArray()
          // Reject nodes before testing faces. One local mesh can appear on many owners.
          if (!v) continue
          const min = attr.getMin([]),
            max = attr.getMax([])
          const near = rows.filter(({ x, y, z, top, bottom }) => {
            const e = mat.elements
            for (let k = 0; k < 3; k++) {
              let lo = e[12 + k]!,
                hi = lo
              for (let j = 0; j < 3; j++) {
                const l = min[j]! * e[4 * j + k]!,
                  h = max[j]! * e[4 * j + k]!
                lo += Math.min(l, h)
                hi += Math.max(l, h)
              }
              if (
                k === 0
                  ? hi < x - z.r || lo > x + z.r
                  : k === 1
                    ? hi < y - z.r || lo > y + z.r
                    : hi < bottom || lo > top
              )
                return false
            }
            return true
          })
          for (const { x, y, z, rays, bottom, top, hits } of near) {
            const seen = new Set<number>()
            let example: number[] | undefined
            for (let i = 0; i < (idx?.length || attr.getCount()) && seen.size < points.length; i += 3) {
              a.fromArray(v, 3 * (idx ? idx[i]! : i)).applyMatrix4(mat)
              b.fromArray(v, 3 * (idx ? idx[i + 1]! : i + 1)).applyMatrix4(mat)
              c.fromArray(v, 3 * (idx ? idx[i + 2]! : i + 2)).applyMatrix4(mat)
              if (
                Math.min(a.x, b.x, c.x) > x + z.r ||
                Math.max(a.x, b.x, c.x) < x - z.r ||
                Math.min(a.y, b.y, c.y) > y + z.r ||
                Math.max(a.y, b.y, c.y) < y - z.r ||
                Math.min(a.z, b.z, c.z) > top ||
                Math.max(a.z, b.z, c.z) < bottom
              )
                continue
              for (let j = 0; j < rays.length; j++) {
                if (
                  seen.has(j) ||
                  !rays[j]!.intersectTriangle(a, b, c, false, p) ||
                  p.z <= bottom + 0.0001 ||
                  p.z >= top - 0.0001
                )
                  continue
                seen.add(j)
                example ??= [p.x + width / 2, height / 2 - p.y, p.z].map(round)
              }
            }
            if (example)
              hits.push({ owner: id, node: node.getName(), sampleCount: seen.size, pointMM: example })
          }
        }
      })
    }
  }
  return {
    note: '沿孔轴在中心、半径 50% 和 90% 处取样。命中表示孔深范围内见到表面，请结合螺丝、台阶和照片判断。未命中不能保证全孔净空。',
    samplesPerBore: points.length,
    items: rows.map(({ z, hits }) => ({
      id: z.id,
      allowed: z.allowed,
      count: hits.length,
      hits: hits.slice(0, 12),
    })),
  }
}
