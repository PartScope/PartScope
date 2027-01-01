import type { FactoryPlan, FactoryFamily } from './types.ts'
import type { ArtSheet } from './press.ts'
import type { XY } from '../project-types.ts'
import { sample, checked, axisMap } from './mesh.ts'
import type { Document, Scene, Mesh, Texture, Material } from '@gltf-transform/core'
import type { Library } from '../library.ts'
import { z } from 'zod'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { coatPackages, checkCoatings } from './coating.ts'
import { artType, redraw, upsample } from './press.ts'
import { sha, hash, need } from '../util.ts'
import { object, ident, sha256, planType } from './contract.ts'
import { readGLB, io } from '../stock/shape.ts'
import { inspectModel } from '../glb.ts'

export const printOrder = object({
  format: z.literal('PartScope/print/1'),
  project: ident,
  assembly: sha256,
  sheets: z.array(artType).min(1).max(160),
})
function images(plan: FactoryPlan, scene: Scene) {
  const families = new Map(plan.parts.map((q) => [q.id, q.family])),
    out = new Map<string, Texture[]>()
  scene.traverse((node) => {
    const mesh = node.getMesh(),
      owner = node.getExtras().partscopeId
    if (!mesh || typeof owner !== 'string') return
    const family = families.get(owner)
    if (!family || out.has(family)) return
    const textures = mesh
      .listPrimitives()
      .map((q) => q.getMaterial()?.getBaseColorTexture())
      .filter((t) => t != null)
    out.set(family, [...new Set(textures)])
  })
  return out
}
// Draw only onto existing UVs. Reread the result and compare the complete
// transform tree, index and vertex buffers (including UVs) with the receipt.
function shapeStamp(scene: Scene) {
  const items: [object, number[], string][] = [],
    seen = new Map<Mesh, string>()
  scene.traverse((n) => {
    const mesh = n.getMesh()
    if (!mesh) return
    if (!seen.has(mesh))
      seen.set(
        mesh,
        hash(
          mesh.listPrimitives().map((p) => {
            const a = [
              p.getIndices(),
              ...p
                .listSemantics()
                .sort()
                .map((k) => p.getAttribute(k)),
            ]
            return a.map((v) => {
              if (!v) return null
              const data = checked(v.getArray())
              return sha(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
            })
          }),
        ),
      )
    items.push([n.getExtras(), n.getWorldMatrix(), checked(seen.get(mesh))])
  })
  return hash(items)
}
async function context(lib: Library, id: string, rev: number) {
  const { doc } = lib.read(id)
  lib.compare(id, rev)
  const asset = doc.factory?.receipt?.asset
  need(doc.factory && asset && doc.model?.hash === asset, '请在已检入的装配版本上重绘丝印')
  const p = planType.parse(lib.data(doc.factory.plan))
  const { scene, doc: g } = await readGLB(lib.get(asset))
  return { doc, g, asset, p, scene, maps: images(p, scene) }
}
// Deposit an independently filtered metallic/roughness layer only where
// the layout specifies a metal foil separation. Unprinted areas and colour
// inks retain their own reflection, including around antialiased glyphs.
async function foilFinish(
  g: Document,
  scene: Scene,
  texture: Texture,
  image: Buffer,
  spec: Pick<ArtSheet, 'family'> & { foil: string },
) {
  const { data, info } = await sharp(image)
    .removeAlpha()
    .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true })
  const metal = axisMap((i) => parseInt(spec.foil.slice(i * 2 + 1, i * 2 + 3), 16))
  const control = Buffer.alloc(info.width * info.height * 3)
  let count = 0
  for (let i = 0; i < control.length; i += 3) {
    const dist = Math.hypot(
      sample(data, i) - metal[0],
      sample(data, i + 1) - metal[1],
      sample(data, i + 2) - metal[2],
    )
    const mask = Math.max(0, Math.min(1, 1.031 - dist / 230))
    if (mask > 0.95) count++
    control[i] = 255
    control[i + 1] = Math.round(116 - 42 * mask)
    control[i + 2] = Math.round(9 + 208 * mask)
  }
  need(
    count > info.width * info.height * 0.001 && count < info.width * info.height * 0.98,
    '需核实局部烫印分色 ' + spec.family,
  )
  const bytes = await sharp(control, { raw: { width: info.width, height: info.height, channels: 3 } })
    .png()
    .toBuffer()
  const map = g.createTexture('foil response').setImage(bytes).setMimeType('image/png')
  const seen = new Set<Material>()
  scene.traverse((o) => {
    for (const p of o.getMesh()?.listPrimitives() || []) {
      const m = p.getMaterial()
      if (!m || m.getBaseColorTexture() !== texture || seen.has(m)) continue
      need(!m.getMetallicRoughnessTexture(), '不可覆盖已有的光学测量贴图')
      m.setName('PartScope.brushedFoil')
        .setMetallicRoughnessTexture(map)
        .setRoughnessFactor(1)
        .setMetallicFactor(1)
      seen.add(m)
    }
  })
  need(seen.size > 0, '烫印分色没有匹配表面')
  return sha(bytes)
}
export async function printCatalog(lib: Library, id: string, rev: number) {
  const { asset, p, maps } = await context(lib, id, rev)
  const catalog: {
    family: string
    map: number
    sha256: string
    width: number
    height: number
    evidence: FactoryFamily['evidence']
  }[] = []
  for (const [family, textures] of maps)
    for (const [map, t] of textures.entries()) {
      const image = checked(t.getImage())
      const { width, height } = await sharp(image).metadata()
      const f = p.families.find((f) => f.id === family)
      catalog.push({ family, map, sha256: sha(image), width, height, evidence: checked(f).evidence })
    }
  return { project: id, rev, assembly: asset, catalog }
}
interface PrintOptions {
  directory?: string
  write?: boolean
  expected?: string
  onTexture?: (family: string, map: number, image: Buffer) => Promise<void>
}
interface PrintTexture {
  family: string
  map: number
  foil?: string
  reference: string
  sha256: string
  from: XY
  to: XY
  lettering: string[]
  redrawn: boolean
}
export async function buildPrint(
  lib: Library,
  rev: number,
  order: unknown,
  { directory, write = false, expected, onTexture }: PrintOptions = {},
) {
  const input = printOrder.parse(order),
    id = input.project
  const { doc, g, asset, p, scene, maps } = await context(lib, id, rev)
  need(asset === input.assembly, '装配版本已变化，需重核字位', 409, 'VERSION')
  need(!write || !doc.approval, '签核后不能修改贴图')
  if (directory) mkdirSync(directory, { recursive: true })
  const original = shapeStamp(scene),
    work = new Map<Texture, ArtSheet>(),
    register: PrintTexture[] = []
  for (const t of input.sheets) {
    const texture = maps.get(t.family)?.[t.map]
    need(
      texture && sha(checked(texture.getImage())) === t.sha256,
      '丝印与原材质不匹配 ' + t.family,
      409,
      'VERSION',
    )
    const fact = p.families.find((f) => f.id === t.family)?.evidence[t.proof]
    const ref = fact && p.sources.find((s) => s.id === fact.source)
    need(
      fact?.box &&
        ref &&
        doc.sources.some((x) => x.hash === ref.hash && x.format === 'image' && !x.quarantine),
      '需引用同批次照片与字位 ' + t.family,
    )
    need(!work.has(texture), '同一表面不能重复绘制')
    work.set(texture, t)
  }
  let px = 0
  for (const [family, textures] of maps)
    for (const [map, t] of textures.entries()) {
      const source = Buffer.from(checked(t.getImage())),
        digest = sha(source)
      const spec = work.get(t)
      const { width, height } = await sharp(source).metadata()
      const edge = Math.max(width, height)
      const budget = spec?.span || Math.min(4096, Math.max(512, edge * 2))
      px += Math.floor((Math.min(width, height) / edge) * budget * budget)
      need(px <= 84000000, '贴图总量超过本批次预算，请缩小没有文本的底图')
      const image = spec
        ? (await redraw(source, spec)).bytes
        : await upsample(source, { max: 4096, goal: Math.max(2, 512 / edge) })
      const size = await sharp(image).metadata()
      if (directory) writeFileSync(join(directory, family + '-' + map + '.png'), image)
      if (onTexture) await onTexture(family, map, image)
      t.setImage(image).setMimeType('image/png')
      let foil: string | undefined
      if (spec?.foil) {
        need(!spec.wrap && p.families.find((f) => f.id === family)?.kind === 'label', '局部金属箔仅用于标签')
        foil = await foilFinish(g, scene, t, image, { family: spec.family, foil: spec.foil })
      }
      register.push({
        family,
        map,
        foil,
        reference: digest,
        sha256: sha(image),
        from: [width, height],
        to: [size.width, size.height],
        lettering: spec?.marks.filter((t) => t.type === 'legend').map((t) => checked(t.label)) || [],
        redrawn: !!spec,
      })
    }
  const coatings = coatPackages(lib, doc, p, scene, work)
  const bytes = Buffer.from(await io().writeBinary(g))
  const after = await readGLB(bytes)
  need(shapeStamp(after.scene) === original, '丝印合成改变装配坐标或网格，停止登记')
  checkCoatings(after.scene, coatings)
  await inspectModel(bytes)
  const report = {
    id,
    rev,
    asset,
    geometry: original,
    model: sha(bytes),
    bytes: bytes.length,
    textures: register,
    coatings,
    recipe: hash(input),
  }
  if (directory) writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2))
  if (expected) need(report.model === expected, '排印成品与已核验的预览不一致', 409, 'MISMATCH')
  if (write) {
    need(doc.factory, 'Missing print order')
    const old = doc.factory.imprint
    if (old?.asset === asset && old.model === report.model && old.recipe === report.recipe)
      return { ...report, unchanged: true }
    doc.factory.imprint = {
      asset,
      geometry: original,
      model: lib.put(bytes),
      order: lib.putJSON(input),
      recipe: report.recipe,
      textures: register,
      coatings,
    }
    report.rev = lib.commit(doc, rev, '复核装配网格不变，登记矢量丝印及升采样材质').rev
  }
  return report
}
export async function runPrint(
  lib: Library,
  args: string[],
  flags: { rev?: number | string; out?: string; checkin?: boolean; expected?: string },
) {
  need(args[1], 'Missing print input')
  const rev = Number(flags.rev)
  if (args[0] === 'print-catalog') return printCatalog(lib, args[1], rev)
  const order: unknown = JSON.parse(readFileSync(args[1], 'utf8').replace(/^\uFEFF/, ''))
  return buildPrint(lib, rev, order, { directory: flags.out, write: flags.checkin, expected: flags.expected })
}
