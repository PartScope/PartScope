import { sample, axisMap } from './mesh.ts'
import type { FactoryPlan } from './types.ts'
import type { ArtSheet } from './press.ts'
import type { Project } from '../project-types.ts'
import type { Library } from '../library.ts'
import type { Scene, Texture, Mesh } from '@gltf-transform/core'
import { finishTable } from './finish-map.ts'
import { need } from '../util.ts'
import { finishes } from '../../lib/finishes.ts'

const linear = (c: number) => {
  const x = c / 255
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
}
const rgb = (hex: string) => axisMap((i) => linear(parseInt(hex.slice(2 * i + 1, 2 * i + 3), 16)))
interface Coating {
  family: string
  stockModel: string
  material: 'mould' | 'lid'
  stock: string
  front: number
  shell: number[]
}

// The locked manufacturing mesh deliberately uses a split primitive to UV
// map inscriptions. The split is not a physical seam. Only the shell and
// its marked face share a coating. Never tint the substrate, solder or leads.
export function coatPackages(
  lib: Library,
  doc: Project,
  plan: FactoryPlan,
  scene: Scene,
  work: Map<Texture, ArtSheet>,
) {
  // A reprint always starts from the uncoated assembly. An earlier imprint
  // has already replaced the ink role on its own derivative, never on this mesh.
  const assignments = finishTable(lib, doc, { base: true })
  const families = new Map(plan.parts.map((p) => [p.id, p.family]))
  const requireCoat = new Set([...work.values()].filter((s) => s.wrap))
  const visited = new Set<Mesh>(),
    records: Coating[] = []
  scene.traverse((node) => {
    const mesh = node.getMesh(),
      { stockModel, partscopeId } = node.getExtras()
    if (typeof stockModel !== 'string' || typeof partscopeId !== 'string') return
    const roles = assignments[stockModel]
    if (!mesh || !roles || visited.has(mesh)) return
    visited.add(mesh)
    const family = families.get(partscopeId)
    const primitives = mesh.listPrimitives()
    const face = primitives.findIndex((p, i) => {
      const texture = p.getMaterial()?.getBaseColorTexture()
      return roles[i] === 'ink' && !!texture && work.has(texture)
    })
    if (face < 0) return
    const texture = primitives[face]?.getMaterial()?.getBaseColorTexture()
    const s = texture && work.get(texture)
    need(family && s, 'Missing coating artwork')
    const body = primitives.map((p, i) => i).filter((i) => roles[i] === 'mould' || roles[i] === 'lid')
    if (!body.length) return
    const material = s.wrap || (body.some((i) => roles[i] === 'lid') ? 'lid' : 'mould')
    const chosen = body.filter((i) => roles[i] === material || !roles.includes(material))
    const f = finishes[material]
    need(s.stock && f && chosen.length, '封装重绘应明确指定壳体底色 ' + family)
    const components = [face, ...chosen]
    for (const i of components) {
      const primitive = primitives[i],
        previous = primitive?.getMaterial()
      need(primitive && previous, 'Missing original material')
      need(i === face || !previous.getBaseColorTexture(), '不能覆盖另一块有独立表面证据的封装 ' + family)
      const next = previous.clone().setName('PartScope.' + material + '.' + (face === i ? 'face' : 'shell'))
      next
        .setBaseColorFactor(i === face ? [1, 1, 1, 1] : [...rgb(s.stock), 1])
        .setMetallicFactor(f.metalness)
        .setRoughnessFactor(f.roughness)
      primitive.setMaterial(next)
      if (!previous.listParents().some((p) => p.propertyType === 'Primitive')) previous.dispose()
    }
    requireCoat.delete(s)
    records.push({ family, stockModel, material, stock: s.stock, front: face, shell: chosen })
  })
  need(!requireCoat.size, '未找到与指定封装匹配的印刷面 ' + [...requireCoat].map((s) => s.family).join('、'))
  return records
}

export function checkCoatings(scene: Scene, records: Coating[]) {
  const seen = new Set<string>(),
    byKey = new Map(records.map((x) => [x.stockModel, x]))
  scene.traverse((node) => {
    const key = node.getExtras().stockModel
    const rec = typeof key === 'string' ? byKey.get(key) : undefined,
      mesh = node.getMesh()
    if (!rec || !mesh) return
    const primitives = mesh.listPrimitives()
    const front = primitives[rec.front]?.getMaterial()
    need(front && front.getBaseColorTexture(), '缺少丝印表面')
    for (const i of rec.shell) {
      const shell = primitives[i]?.getMaterial()
      need(
        shell &&
          !shell.getBaseColorTexture() &&
          rgb(rec.stock).every((x, c) => Math.abs(x - sample(shell.getBaseColorFactor(), c)) < 0.00001) &&
          front.getRoughnessFactor() === shell.getRoughnessFactor() &&
          front.getMetallicFactor() === shell.getMetallicFactor(),
        '封装正侧面拼接处光学属性不一致 ' + rec.family,
      )
    }
    seen.add(rec.stockModel)
  })
  need(seen.size === byKey.size, '未能回读所有封装')
}
