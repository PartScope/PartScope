import { isMesh } from '@partscope/renderer/objects'
import { loadProducts } from './catalog.ts'
import type { AssemblyAsset, BuildConfig } from '@partscope/fit/types'
type Options = {
  ids: string[]
  compact?: boolean
  config: Omit<BuildConfig, 'rotors'> & { rotors?: [string, string, string, string, number][] }
}
type Flange = { k: string; name: string; extent: number[][] }
type Report = { face: string; parts: Record<string, number[][]>; flange: Flange[] } & (
  | { error?: never }
  | {
      error: number[]
      datum: number[]
      target: number[]
      position: number[]
      ref: number[][]
      edge: number[][]
      tip: number[]
    }
)
import type { Vector3 } from 'three'
import { readModel } from '@partscope/renderer/assembly/models'
import { inventory, resolveConfig } from '@partscope/fit/inventory'
import { evaluate, sanitize } from '@partscope/fit/selection'
import { plan } from '@partscope/fit/placement'
import { Vector3 as V, Box3, Matrix4 } from 'three'
const trim = (a: Vector3) => a.toArray().map((n) => +n.toFixed(4))
const ext = (b: Box3) => [trim(b.min), trim(b.max)]
export async function measure(options: Options) {
  const index = inventory(await loadProducts())
  const result: Record<string, Report> = {}
  for (const sku of options.ids) {
    const c = resolveConfig(index, sanitize({ ...options.config, gpu: sku })),
      r = evaluate(index, c)
    const source = r.rows.gpu?.product,
      b = r.rows.board?.product
    if (!source || !b?.viewerUrl) throw Error('Missing GPU or board viewer for ' + sku)
    const card = await readModel(source, new AbortController().signal, () => {}, {
      base: location.href,
      compact: !!options.compact,
    })
    try {
      const board: Pick<AssemblyAsset, 'profile' | 'data'> = await fetch(b.viewerUrl).then((r) => r.json())
      const assets = { board, gpu: card, psu: {}, cooler: {}, cpu: {}, memory: {}, chassis: {} }
      let pose = plan(r, assets, c)
      if (!pose.plan.gpu?.length) {
        const bench = { ...c, chassis: '' }
        pose = plan(evaluate(index, bench), assets, bench)
      }
      if (!pose.plan.gpu?.length) {
        result[sku] = { face: 'unplaced ' + [...r.unplaced], parts: {}, flange: [] }
        continue
      }
      const step = pose.plan.gpu[0]
      if (!step?.face || !step.rot || !step.center || !pose.b?.pegSeat || !pose.center)
        throw Error('Incomplete GPU placement for ' + sku)
      const datum: unknown = step.datum ?? Reflect.get(card.anchors, step.face)
      if (!(datum instanceof V)) throw Error('Missing GPU anchor ' + step.face + ' for ' + sku)
      const transform = new Matrix4()
        .makeRotationFromQuaternion(step.rot)
        .setPosition(step.center)
        .multiply(new Matrix4().makeTranslation(datum.clone().negate()))
      const center = pose.b.pegSeat.clone().add(pose.center)
      card.group.updateMatrixWorld(true)
      let edge = new Box3(),
        flange: Flange[] = [],
        parts: Record<string, number[][]> = {}
      const edgeNode = card.parts.get('x16') || card.parts.get('pcie-adapter-edge')
      if (!edgeNode) throw Error('Missing PCIe edge for ' + sku)
      const ref = new Box3().setFromObject(edgeNode, true)
      edgeNode.traverse((o) => {
        if (o.userData?.profile === 'pcie-x16') edge.union(new Box3().setFromObject(o, true))
      })
      if (edge.isEmpty()) edge = ref.clone()
      const tip = edge.getCenter(new V()).setY(edge.min.y)
      for (const [k, p] of card.parts) {
        if (!/bracket|ports|output|^io$|^x16$|io-plate|rear-i.o|shield/i.test(k)) continue
        parts[k] = ext(new Box3().setFromObject(p, true).applyMatrix4(transform))
        p.traverse((node) => {
          if (!isMesh(node)) return
          const bb = new Box3().setFromObject(node, true).applyMatrix4(transform)
          const d = bb.getSize(new V())
          if ((d.y > 17 && d.x < 1.5) || (d.x > 7 && d.y > 16 && d.z < 2))
            flange.push({ k, name: node.name, extent: ext(bb) })
        })
      }
      result[sku] = {
        face: step.face,
        datum: trim(datum),
        target: trim(center),
        position: trim(step.center),
        ref: ext(ref),
        edge: ext(edge),
        tip: trim(tip),
        error: trim(tip.applyMatrix4(transform).sub(center)),
        parts,
        flange: flange.slice(0, 12),
      }
    } finally {
      card.dispose()
    }
  }
  return result
}
