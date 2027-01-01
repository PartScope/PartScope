import { checkComponents, standardView, validateFit, validateRegistration } from './view.ts'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import {
  manifestSchema,
  requireValid,
  parse,
  PackageError,
  categories,
  catalogSchema,
  assemblySchema,
  packageBase,
} from '@partscope/contract'
import type { Category, Manifest } from '@partscope/contract'
import { entries, glbHeader, gzipModel, jsonFile, picture } from './files.ts'

export type Product = Record<string, unknown>
export type Validated = { manifest: Manifest; product: Product; privateExtras: Product; size: number }
const isObject = (value: unknown): value is Product =>
  !!value && typeof value === 'object' && !Array.isArray(value)

// Bind trial measurements to the installed full model. A package may supply
// an assembly hash, a low-detail model or a catalog tag, none of which proves
// that the measured triangles are the ones in the manifest's geometry entry.
async function geometryDigest(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file) as AsyncIterable<unknown>) {
    requireValid(Buffer.isBuffer(chunk), 'Invalid model bytes')
    hash.update(chunk)
  }
  return hash.digest('hex')
}

export function projectLinks(
  value: unknown,
  manifest: Manifest,
  isPrivate = false,
  allowed = new Set(manifest.files.map((f) => f.path)),
  depth = 0,
  path = '',
): unknown {
  requireValid(depth < 90, '资料嵌套过深')
  if (Array.isArray(value))
    return value.map((x: unknown, i) =>
      projectLinks(x, manifest, isPrivate, allowed, depth + 1, path + '.' + i),
    )
  if (isObject(value)) {
    const result: Product = {}
    for (const [key, v] of Object.entries(value)) {
      requireValid(!['__proto__', 'constructor', 'prototype'].includes(key), path + ' · 模型包属性名无效')
      result[key] = projectLinks(v, manifest, isPrivate, allowed, depth + 1, path + '.' + key)
    }
    return result
  }
  if (typeof value !== 'string') return value
  if (value.startsWith('pkg:/')) {
    const link = value.slice(5)
    requireValid(allowed.has(link), path + ' · 未声明的包内引用 · ' + link)
    requireValid(isPrivate || !link.startsWith('private/'), path + ' · 公共数据不能依赖私有资源')
    return packageBase(manifest.id, manifest.version) + link
  }
  requireValid(
    !/^\s*(?:javascript|file|vbscript|data|blob):/i.test(value) &&
      !/^\.?\/(assets|api|models)\//i.test(value),
    path + ' · 发现未封装或危险的资源地址',
  )
  return value
}
function shape(a: unknown, name: string): Product {
  requireValid(isObject(a), name + ' 需要对象')
  return a
}
const allowedInputs: Partial<Record<Category, string[]>> = {
  cpu: [],
  gpu: ['kind', 'size', 'rotorViews', 'inkBook'],
  fan: ['kind', 'size', 'fan', 'rotorViews', 'castingUrl'],
}
function validateRecipe(geometry: Product, m: Manifest) {
  const allowed = allowedInputs[m.category]
  requireValid(allowed, '该品类需要带有实体模型的 GLB 交付包')
  const inputs = shape(geometry.inputs, '配方参数')
  requireValid(
    Object.keys(inputs).every((k) => allowed.includes(k)),
    '配方含有不属于该品类的字段',
  )
  const local = new Set(
    m.files.filter((q) => !q.path.startsWith('private/')).map((q) => packageBase(m.id, m.version) + q.path),
  )
  for (const key of ['stock', 'textures']) {
    const links = shape(geometry[key], key)
    for (const [part, path] of Object.entries(links)) {
      requireValid(
        typeof path === 'string' && local.has(path) && !Object.hasOwn(Object.prototype, part),
        '配方不能依赖包外资源',
      )
    }
  }
  requireValid(!inputs.castingUrl || local.has(String(inputs.castingUrl)), '外形文件需收入模型包')
  if (m.category !== 'cpu') {
    requireValid(
      inputs.kind === m.category &&
        Array.isArray(inputs.size) &&
        (inputs.size.length === 3 ||
          (m.category === 'fan' &&
            inputs.size.length === 2 &&
            Number(shape(inputs.fan, '风扇').depth) > 0)) &&
        inputs.size.every((n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0),
      '缺少配方的类别或实体尺寸',
    )
    shape(inputs[({ gpu: 'inkBook', fan: 'fan' } as Record<string, string>)[m.category]!], '器件配方')
  }
  return inputs
}
export async function inspect(dir: string): Promise<Validated> {
  const disk = await entries(dir)
  const sizes = new Map(disk.map((f) => [f.path, f.bytes]))
  requireValid(sizes.has('manifest.json'), '压缩包根目录缺少 manifest.json')
  const m = parse(manifestSchema, await jsonFile(join(dir, 'manifest.json')), 'manifest.json')
  const declared = new Set(m.files.map((f) => f.path))
  requireValid(
    !declared.has('manifest.json') && declared.size === m.files.length && declared.size + 1 === disk.length,
    '清单与包内文件数不匹配',
  )
  const e = m.entries
  let nodes = new Set<string>(),
    owners = new Set<string>()
  const physical = m.category === 'board' || m.category === 'chassis' || m.category === 'aic'
  let fitNodes: Set<string> | undefined
  const parts = new Map<string, unknown>()
  for (const [role, path] of Object.entries(e)) {
    requireValid(declared.has(path) && !path.startsWith('private/'), '缺少 ' + role + ' 对应文件')
  }
  const url = (file: string) => packageBase(m.id, m.version) + file
  for (const file of m.files) {
    const name = file.path
    requireValid(sizes.get(name) === file.bytes, '缺少文件或大小不一致 · ' + name)
    if (name.endsWith('.json')) {
      const data = projectLinks(
        await jsonFile(join(dir, name)),
        m,
        name.startsWith('private/'),
        declared,
        0,
        name,
      )
      if (Object.values(e).includes(name) || name === 'private/studio.json') parts.set(name, data)
    }
    if (name.endsWith('.glb.gz')) {
      const scene = await gzipModel(join(dir, name), physical && name === e.fit)
      if (name === e.fit) fitNodes = scene.owners
    }
    if (name.endsWith('.glb')) {
      const scene = await glbHeader(
        join(dir, name),
        file.bytes,
        physical && (name === e.fit || name === e.geometry),
      )
      if (name === e.geometry) {
        nodes = scene.names
        owners = scene.owners
      }
      if (name === e.fit) fitNodes = scene.owners
    }
  }
  await picture(join(dir, e.cover))
  const card = parse(catalogSchema, parts.get(e.catalog), '产品资料')
  requireValid(
    card.id === m.id &&
      card.type === categories.indexOf(m.category) &&
      card.brand === m.brand &&
      card.name === m.name,
    '型号、品类或品牌与清单不一致',
  )
  if (card.brandMark !== undefined) {
    const mark = shape(card.brandMark, '品牌标识')
    const path = String(mark.src).slice(packageBase(m.id, m.version).length)
    requireValid(
      mark.src === url(path) && declared.has(path) && !path.startsWith('private/'),
      '品牌标识必须来自本包的公开图片',
    )
    requireValid(
      mark.cn === undefined || (typeof mark.cn === 'string' && mark.cn.length < 96),
      '品牌名称格式错误',
    )
    requireValid(
      mark.width === undefined ||
        (typeof mark.width === 'number' &&
          Number.isInteger(mark.width) &&
          mark.width >= 16 &&
          mark.width <= 144),
      '品牌宽度需为 16 至 144 像素',
    )
    await picture(join(dir, path))
  }
  requireValid(card.url === undefined || /^https?:\/\//i.test(card.url), '官网地址格式有误')
  const assembly = parse(assemblySchema, parts.get(e.assembly), '装机资料')
  validateFit(assembly.info, m.category, card)
  const sources = shape(parts.get(e.sources), '取证信息')
  const product: Product = {
    ...card,
    _bundle: {
      version: m.version,
      scope: m.scope,
      adapter: m.adapter,
      source: url(e.sources),
      ...(declared.has('licenses/NOTICE.txt') ? { notice: url('licenses/NOTICE.txt') } : {}),
    },
    cover: url(e.cover),
    rig: assembly,
  }
  requireValid(!card.draft && !card.checking && !card.trial, '草稿不能作为成品包安装')
  requireValid(
    !card.modelUrl && !card.viewerUrl && !card.fitUrl && !card.portrait,
    '模型与封面入口应由 manifest.json 指定',
  )
  requireValid(Array.isArray(sources.links) && sources.links.length > 0, '请提供依据及来源')
  if (e.fit) {
    requireValid(e.fit.endsWith('.glb.gz') || e.fit.endsWith('.glb'), '试装模型入口无效')
    product.fitUrl = url(e.fit)
  }
  if (e.study) product.studyUrl = url(e.study)
  if (m.adapter === 'recipe') {
    const geometry = shape(parts.get(e.geometry), '参数化配方')
    requireValid(
      geometry.engine === 'partscope/recipe@1' && geometry.id === m.id && geometry.category === m.category,
      '不支持的模型配方',
    )
    const inputs = validateRecipe(geometry, m)
    if (m.category === 'fan') {
      // Measurements on a procedural fan depend on both the recipe and
      // its external mould. Hash the installed files, never a supplied tag.
      const cast = inputs.castingUrl
        ? String(inputs.castingUrl).slice(packageBase(m.id, m.version).length)
        : null
      const pair = await Promise.all([
        geometryDigest(join(dir, e.geometry)),
        cast ? geometryDigest(join(dir, cast)) : null,
      ])
      const bundle = shape(product._bundle, '模型版本')
      bundle.geometrySha256 = createHash('sha256').update(JSON.stringify(pair)).digest('hex')
    }
    Object.assign(product, inputs, {
      recipe: { engine: geometry.engine, stock: geometry.stock, textures: geometry.textures },
    })
  } else {
    requireValid(e.geometry.endsWith('.glb'), '缺少主模型 GLB')
    product.modelUrl = url(e.geometry)
    if (m.adapter === 'workbench') {
      requireValid(e.viewer, '工坊模型缺少分件说明')
      const view = shape(parts.get(e.viewer), '分件说明')
      const data = shape(view.data, '分件数据')
      checkComponents(data, m.id)
      const scene = shape(view.scene || view.profile, '交互场景')
      requireValid(
        Array.isArray(scene.parts) &&
          scene.parts.length === card.parts.length &&
          scene.pick &&
          scene.shots &&
          scene.targets &&
          scene.views,
        '缺失工坊场景分件',
      )
      product.viewerUrl = url(e.viewer)
    } else if (m.adapter === 'assembly') {
      requireValid(e.viewer && card.assembly, '样品包缺少装配详情')
      const detail = shape(parts.get(e.viewer), '装配说明')
      requireValid(detail.id === m.id && detail.ready === true, '装配说明与样品不匹配')
      product.assemblyUrl = url(e.viewer)
    } else if (m.adapter === 'glb') {
      Object.assign(product, standardView(card, m.id, card.parts, nodes))
    } else throw new PackageError('未支持的查看器类型')
  }
  requireValid(
    product.id === m.id && product.type === card.type && product.cover === url(e.cover),
    '配方不能替换产品信息',
  )
  const registered = await validateRegistration(
    m.category,
    product,
    assembly.info,
    assembly.example,
    owners,
    fitNodes,
    m.adapter === 'workbench' && e.viewer ? shape(parts.get(e.viewer), '分件说明') : undefined,
  )
  // External authors can omit legacy defaults (riser offset, first slot,
  // panel groups). Use the same parsed values as the workshop in the index.
  if (registered) {
    product.chassis = registered
    product.rig = { ...assembly, info: { ...assembly.info, ...registered } }
  }
  const privateExtras = parts.has('private/studio.json')
    ? shape(parts.get('private/studio.json'), '本机研究资料')
    : {}
  requireValid(
    Object.keys(privateExtras).every((k) => ['optics', 'opticsUrl', 'studyUrl', 'ink'].includes(k)),
    '扩展资料字段无效',
  )
  if (
    ['fan', 'cooler', 'psu', 'board', 'aic', 'gpu', 'support'].includes(m.category) &&
    m.adapter !== 'recipe'
  ) {
    const bundle = shape(product._bundle, '模型版本')
    bundle.geometrySha256 = await geometryDigest(join(dir, e.geometry))
  }
  return { manifest: m, product, privateExtras, size: disk.reduce((s, f) => s + f.bytes, 0) }
}
