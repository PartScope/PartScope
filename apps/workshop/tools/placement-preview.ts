import { existsSync } from 'node:fs'
import { z } from 'zod'
import { at } from '../engine/coordinates.ts'
const drillCenters = z.array(z.tuple([z.number(), z.number()]))
const dimensions = z.object({
  W: z.number().positive(),
  H: z.number().positive(),
  thick: z.number().positive(),
  holes: drillCenters,
  cpuHoles: drillCenters,
})
// Send a measured PCB drilling template or validated stock article to an
// isolated build stream, before the full assembly is available.
import { Library } from '../engine/library.ts'
import { beginStream, liveFrame, endStream } from '../engine/live.ts'
import { stored } from '../engine/stock/registry.ts'
import { solids } from '../engine/production/solids.ts'
import { Shape, Path } from 'three'
import { need } from '../engine/util.ts'
const [base, id, ...keys] = process.argv.slice(2)
need(base && id, 'Missing library or project id')
const lib = new Library(base)
async function drill() {
  const isIce = id === 'tachyon-ice'
  need(isIce || id === 'edition-20', '请指定受支持的主板标定文件')
  const dir = new URL(isIce ? '../ice/' : '../edition/', import.meta.url)
  const target = new URL('dimensions.ts', dir)
  const { W, H, holes, thick, cpuHoles } = dimensions.parse(
    await import(existsSync(target) ? target.href : new URL('dimensions.mjs', dir).href),
  )
  const plate = new Shape()
  plate.moveTo(0, 0)
  plate.lineTo(W, 0)
  plate.lineTo(W, -H)
  plate.lineTo(0, -H)
  plate.closePath()
  const part = solids()
  for (const [x, y, r] of [
    ...holes.map((p) => [...p, 1.99] as const),
    ...cpuHoles.map((p) => [...p, 2.02] as const),
  ] as const) {
    const bore = new Path().absarc(x, -y, r, 0, Math.PI * 2)
    plate.holes.push(bore)
    const ring = new Shape().absarc(x, -y, r + 1.41, 0, Math.PI * 2)
    ring.holes.push(bore)
    for (const s of [-1, 1]) part.solid('nickel', ring, 0.044, s * (thick / 2 + 0.021))
  }
  part.solid(
    'soldermask',
    plate,
    thick,
    0,
    isIce ? [[0.675, 0.708, 0.743], 0.08, 0.44] : [[0.022, 0.028, 0.037], 0.08, 0.42],
  )
  return {
    ...(await part.write()),
    label: 'PCB 孔位校准 · 9 个安装孔与 4 个散热器固定孔',
    name: '基板尺寸校对 · 外沿精修中',
  }
}
try {
  const { doc } = lib.read(id)
  need(!doc.model, '已有检入模型，不覆盖')
  const { job } = beginStream(lib, id, '核对基准')
  const frames = keys.length
    ? keys.map((k) => {
        const p = stored(lib, 'local.standard-' + k + '@1.0.0')
        return {
          bytes: lib.get(p.model),
          size: p.size,
          label: '公共件复测 · ' + (p.title || k),
          name: p.title || k,
        }
      })
    : [await drill()]
  for (const { bytes, size, label, name } of frames) {
    const q = await liveFrame(lib, id, job, bytes, {
      label,
      parts: [
        {
          id: 'body',
          name,
          size,
          center: [doc.identity.width / 2, doc.identity.height / 2, 0],
          kind: keys.length ? 'component' : 'pcb',
          role: 'part',
          hotspot: true,
        },
      ],
    })
    console.log(id, q.seq, q.label, q.model.triangles)
  }
  endStream(lib, id, job, false, at(frames, frames.length - 1).label)
} finally {
  lib.close()
}
