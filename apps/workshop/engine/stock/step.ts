import type { Color, Occt } from 'occt-import-js'
import type { SurfaceStyle } from './shape.ts'
import { at } from '../coordinates.ts'
import { Worker } from 'node:worker_threads'
import { need, Problem } from '../util.ts'
import { StockMesh, names } from './shape.ts'

function surface(color: Color | undefined, group: string): [string, SurfaceStyle] {
  const [r, g, b] = color || [0.24, 0.25, 0.26]
  const tag = [r, g, b].map((x) => Math.round(x * 255)).join('_')
  const stock = {
    '165_163_146': 'nickel',
    '181_129_54': 'gold',
    '198_196_160': 'white',
    '111_102_81': 'mark',
    '5_5_5': 'polymer',
    '2_2_2': 'dark',
    '15_15_15': 'ferrite',
    '30_15_10': 'body',
  }[tag]
  if (stock && names[stock] && group !== 'custom') return [stock, names[stock]]
  return ['CAD_' + tag, [[r, g, b].map((k) => Math.max(0.008, Math.min(1, k))), 0.14, 0.465]]
}
export function checkSTEP(bytes: Buffer) {
  need(bytes.length >= 150 && bytes.length <= 24 * 1024 * 1024, 'STEP 仅支持 24 MB 以内的单件模型')
  need(
    bytes.toString('ascii', 0, 74).trimStart().startsWith('ISO-10303-21;') &&
      /END-ISO-10303-21;/i.test(bytes.toString('ascii', Math.max(0, bytes.length - 4096))),
    'STEP 内容或结束标志不完整',
  )
}
// For the pinned distribution only. User imports run in an isolated short-lived worker.
export async function tessellate(oc: Occt, bytes: Buffer, group = 'custom') {
  checkSTEP(bytes)
  const q = oc.ReadStepFile(new Uint8Array(bytes), {
    linearUnit: 'millimeter',
    linearDeflectionType: 'absolute_value',
    linearDeflection: 0.014,
    angularDeflection: /resistor|capacitor|inductor/.test(group) ? 0.54 : 0.38,
  })
  need(q.success && q.meshes?.length, '未读到可用 STEP 实体')
  const result = new StockMesh()
  let count = 0
  for (const m of q.meshes) {
    const p = m.attributes.position.array,
      n = m.attributes.normal?.array,
      idx = m.index.array
    count += idx.length / 3
    need(count < 650000 && n?.length === p.length, 'STEP 过于复杂或法向数据不完整')
    const faces = m.brep_faces?.length ? m.brep_faces : [{ first: 0, last: idx.length / 3 - 1 }]
    const groups = new Map<string, { i: number[]; style: SurfaceStyle }>()
    for (const f of faces) {
      const [key, style] = surface(f.color || m.color, group)
      const section = groups.get(key) ?? { i: [], style }
      groups.set(key, section)
      const bucket = section.i
      for (let k = 3 * f.first; k < 3 * (f.last + 1); k++) bucket.push(at(idx, k))
    }
    for (const [key, { i, style }] of groups) result.add(key, p, n, i, style)
  }
  need(count >= 4, '未读到可用 STEP 实体')
  return result.write()
}
export function readSTEP(bytes: Buffer, group: string) {
  checkSTEP(bytes)
  type Asset = Awaited<ReturnType<typeof tessellate>>
  return new Promise<Asset>((ok, fail) => {
    const task = new Worker(new URL('./step-worker.ts', import.meta.url), {
      workerData: { bytes, group },
      execArgv: [],
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 576, stackSizeMb: 8 },
    })
    const timer = setTimeout(() => finish(null, 'STEP 解析超过 48 秒，请检查是否误传了整块装配体'), 48000)
    let done = false
    function finish(asset: Asset | null, error?: string) {
      if (done) return
      done = true
      clearTimeout(timer)
      task.terminate()
      if (error || !asset) fail(new Problem(error || 'Missing STEP output'))
      else ok({ ...asset, bytes: Buffer.from(asset.bytes) })
    }
    task.stdout.resume()
    task.stderr.resume()
    task.once('message', (q: { asset?: Asset; error?: string }) => finish(q.asset ?? null, q.error))
    task.once('error', () => finish(null, 'STEP 转换器未能完成计算'))
    task.once('exit', () => finish(null, 'STEP 转换中断，请检查输入文件'))
  })
}
