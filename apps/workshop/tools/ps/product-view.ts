import type {
  AtlasMarker,
  AtlasScene,
  AtlasAssembly,
  AtlasShot,
  BoardProfile,
  HardwareProduct,
  ModelData,
  ModelComponent,
  ProfilePart,
  SpecGroup,
  Triple,
} from '@partscope/fit/types'
import type {
  CatalogFields,
  Citation,
  Dimensions,
  LensMedia,
  LensSource,
  LensStudy,
  SaveMedia,
  SourceCitation,
  StationBoard,
  StationProduct,
  StationRig,
  StationViews,
  View,
} from './station.ts'
import type { Project } from '../../engine/project-types.ts'
import type { RegisteredChassis } from '@partscope/contract/chassis'
import { at, vector as xyz } from '../../engine/coordinates.ts'

type ProductFields = Pick<StationProduct, 'id' | 'category'> &
  Partial<Omit<StationProduct, 'components'>> & { components: ScenePart[] }
interface ScenePart extends Partial<Omit<ModelComponent, 'size' | 'center'>> {
  id: string
  center?: number[]
  size?: number[]
  grade?: string
  evidenceKind?: string
}
interface DisplayPart extends ProfilePart {
  part?: string
  name?: string
  detail?: string
  gradeText?: string
}
type Board = Omit<StationBoard, 'parts'> & { parts: DisplayPart[] }
interface Die {
  id: string
  area: string
  name: string
  die: string
  relationship: string
  kind?: string
  architecture: boolean
  part?: number
}
interface Power {
  nodes: { id: string; label: string; parts: string[]; hide?: string[] }[]
  links: { from: string; to: string }[]
}
type ProjectionModel = Partial<Omit<ModelData, 'skill' | 'components'>> & {
  id: string
  dimensions: Dimensions
  components?: { id: string }[]
  inserts?: AtlasAssembly['inserts']
  skill?: {
    explodeSpace?: string
    boardPoses?: { explode: View; sockets: Record<string, Record<string, View>> }
  }
}
interface Input<M extends ProjectionModel, V extends string | number = string> {
  dir: string
  p: ProductFields
  model: M
  modelUrl?: string
  cover?: string
  save?: SaveMedia
  trial?: boolean
  version?: V
}
interface Scene extends AtlasScene {
  chassis?: boolean
  views: Record<string, View>
  markers: AtlasMarker[]
  shellOff?: { ids: string[]; length: number; stockLength?: number; note?: string }
}
type Projection<M extends ProjectionModel, V extends string | number = string> = Omit<
  HardwareProduct,
  '_bundle' | 'data' | 'scene' | 'profile' | 'assembly' | 'optics' | 'chassis'
> & {
  data: M & Pick<ModelData, 'brackets' | 'routingContours' | 'rotors' | 'spin'>
  keywords: string[]
  scripted: boolean
  rotating: boolean
  spin?: string[]
  coBrands?: string[]
  evidence: Citation[]
  insideBack?: boolean
  brandMark?: { src: string; cn?: string; width?: number }
  profile?: BoardProfile
  chassis?: RegisteredChassis
  optics?: { id: string; rev?: V; dies: Die[] }
  study?: LensStudy
  power?: Power
  scene?: Scene
  detail?: DisplayPart[]
  assembly?: {
    id: string
    sku?: string
    category: string
    rev?: V
    hash?: string
    areas: DisplayPart[]
    scope?: string
    missing: string[]
    dies: Die[]
    inserts?: AtlasAssembly['inserts']
  } & Dimensions
}
type SpecInfo = Parameters<typeof specSheet>[1]

import { specSheet } from '@partscope/fit/catalog-fields'
// One projection for a trial in the studio and an approved, static SPA release.
// It only consumes the product's own build directory. The workshop database
// and the old, mutable factory records are never queried by the static viewer.
import { readFileSync, existsSync, realpathSync } from 'node:fs'
import { resolve, relative, isAbsolute } from 'node:path'
import sharp from 'sharp'
import { readJSON } from './common.ts'
import { microType } from '../../engine/production/contract.ts'
import { need, safeId } from '../../engine/util.ts'
import { publicRoutes } from '../../standard/board.ts'

import { shafts, moduleOptions } from '@partscope/fit/cooling'
import { chassisFor } from './chassis.ts'

const order = [
  'board',
  'cpu',
  'gpu',
  'ram',
  'ssd',
  'fan',
  'psu',
  'chassis',
  'cooler',
  'bay',
  'aic',
  'support',
]
const names = [
  '主板',
  '处理器',
  '显卡',
  '内存',
  '固态硬盘',
  '散热风扇',
  '电源',
  '机箱',
  'CPU 散热器',
  '光驱扩展',
  '扩展卡',
  '显卡支架',
]
function read<T>(dir: string, key: string, alt: T): T
function read<T>(dir: string, key: string): T | undefined
function read<T>(dir: string, key: string, alt?: T) {
  return existsSync(resolve(dir, key + '.json')) ? readJSON<T>(resolve(dir, key + '.json')) : alt
}
const web = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^https?:\/\//i.test(s)) return false
  try {
    const u = new URL(s)
    return !u.username && !u.password
  } catch {
    return false
  }
}
const facets = [
  'chip',
  'socket',
  'form',
  'capacity',
  'bus',
  'cell',
  'memory',
  'pmic',
  'cooling',
  'grade',
  'maker',
  'rank',
  'generation',
  'die',
  'gpuModel',
  'memoryCode',
  'diameter',
  'bladeDepth',
  'bearing',
  'bladeCount',
  'orientation',
] as const
export function missingCatalogFields(entry: Parameters<typeof specSheet>[0], info: SpecInfo) {
  return specSheet(entry, info)
    .fields.filter((f) => f.required && f.missing)
    .map((f) => f.label)
}
export function reviewCatalog(dir: string, p: ProductFields, info: SpecInfo) {
  const catalog = read<CatalogFields | undefined>(dir, 'catalog', p.catalog)
  if (!catalog?.specs) return []
  const entry = { ...catalog, specs: catalog.specs, type: order.indexOf(p.category) }
  return missingCatalogFields(entry, info)
}
const factsFor = (d: Partial<Project>) => {
  const facts = new Map<string, string>(),
    conflicts = new Set<string>()
  for (const q of d.facts || []) {
    if (
      q.status !== 'accepted' ||
      !['observed', 'verified', 'corroborated', 'documented'].includes(q.level) ||
      !q.field ||
      !q.value
    )
      continue
    const key = q.field.trim(),
      v = String(q.value).trim()
    if (facts.has(key) && facts.get(key) !== v) conflicts.add(key)
    else facts.set(key, v)
  }
  for (const k of conflicts) facts.delete(k)
  return [...facts]
    .filter(
      ([k, v]) =>
        k.length <= 14 && v.length <= 64 && !/投影测量|合图|原图裁|图像坐标|像素|\d\s*px\b/i.test(k + v),
    )
    .slice(0, 22)
}
const linksFor = (list: SourceCitation[]) => {
  const items = new Map<string, Citation>()
  for (const entry of list) {
    if (!entry) continue
    const [label, url, note] = Array.isArray(entry)
      ? entry
      : typeof entry === 'string'
        ? [undefined, entry]
        : [entry.label || entry.title, entry.url, entry.note]
    if (web(url) && !items.has(url) && !/\b(?:search|query)\?/i.test(url))
      items.set(url, [label || new URL(url).hostname, url, note || ''])
  }
  return [...items.values()]
}
import { readInstalled } from '@partscope/store'
export function localAsset(dir: string, file: string) {
  if (file?.startsWith('./models/')) return readInstalled(file)
  const parent = realpathSync(dir),
    path = realpathSync(resolve(parent, file))
  const name = relative(parent, path)
  need(name && !isAbsolute(name) && !name.startsWith('..'), '图片路径应在当前工位内')
  return readFileSync(path)
}
export async function opticsFor(
  dir: string,
  p: Pick<ProductFields, 'components'>,
  save?: SaveMedia,
): Promise<LensStudy | undefined> {
  const study = read<{ sources: LensSource[]; microscopy: unknown[] }>(dir, 'optics')
  if (!study?.microscopy?.length) return
  const bindings = read<Record<string, { file: string; authored?: boolean }>>(dir, 'optics-media', {})
  const sources: LensStudy['sources'] = []
  for (const q of study.sources) {
    const { id, url, title, width, height } = q
    const local =
      !url &&
      ['own', 'measurement'].includes(q.owner) &&
      typeof q.origin === 'string' &&
      q.origin.trim().length >= 2 &&
      q.origin.length <= 300 &&
      !/(?:[a-z]:[\\/]|file:|\\\\|^\/)/i.test(q.origin)
    need((web(url) || local) && width > 0 && height > 0, '显微图缺少来源或尺寸')
    const entry = Object.hasOwn(bindings, id) ? bindings[id] : null
    const file = entry?.file || (!web(q.image) && q.image)
    if (local) need(file, '本机实测显微图需附原片')
    let media: LensMedia = {}
    if (file) {
      const bytes = localAsset(dir, file)
      const img = sharp(bytes, { limitInputPixels: 120000000 })
      const metadata = await img.metadata()
      need(metadata.width === width && metadata.height === height, '显微标注的分辨率与原片不符 ' + id)
      const redistributable =
        (entry?.authored === true && entry.file === q.image) ||
        (q.redistributable === true && (!entry || entry.file === q.image))
      need(save, 'Media writer required for microscope source ' + id)
      const stored = await save('lens-' + safeId(id), await img.webp({ quality: 96 }).toBuffer(), {
        ...q,
        redistributable,
      })
      media = typeof stored === 'string' ? { image: stored } : stored || {}
    }
    // Keep third-party URLs as citations. They are never image requests
    // under the local service's same-origin policy.
    sources.push({
      id: safeId(id),
      ...(local ? { origin: q.origin, owner: q.owner } : { url }),
      title,
      width,
      height,
      ...media,
    })
  }
  const ids = new Set(p.components.map((q) => q.id)),
    keys = new Set(sources.map((q) => q.id))
  const microscopy = study.microscopy.map((one) => {
    const v = microType.parse(one)
    need(ids.has(v.area), '显微图缺失对应分件 ' + v.area)
    for (const layer of v.layers) {
      need(
        keys.has(layer.source) && layer.regions.every((r) => keys.has(r.source)),
        '显微图缺少分区来源 ' + v.id,
      )
    }
    return v
  })
  return { microscopy, sources }
}
const makePart = (c: ScenePart) => ({
  id: c.id,
  part: c.id,
  label: c.label,
  name: c.label,
  subtitle: c.label,
  title: c.label,
  description: c.description || c.detail || c.label,
  grade: c.grade || c.level,
  ...(c.evidenceKind === 'design' ? { gradeText: '原创设计' } : {}),
  side: c.side,
  kind: c.kind,
})
// Parts removed for the PCB view include pads, adhesive, motor and fasteners.
// That list is not a list of surfaces visible with the case assembled.
const outerKinds = new Set([
  'cover',
  'shell',
  'heatsink',
  'spreader',
  'guard',
  'label',
  'trim',
  'chassis',
  'ihs',
  'grille',
  'rotor',
  'plate',
  'glass',
  'mount',
])
// A product can describe the populated side using a named workshop camera or
// a view vector. The atlas also needs that side before it fires its camera
// reset. A deliberate front/back choice and a dedicated camera take priority.
export function insideBackFor(views?: StationViews) {
  if (typeof views?.insideBack === 'boolean') return views.insideBack
  const vector = (v: unknown): v is Triple =>
    Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) && v.some((n: unknown) => n !== 0)
  const camera = views?.camera?.inside?.direction
  if (vector(camera)) return camera[2] < 0
  const side = views?.inside
  return side === 'bottom' || (vector(side) && side[2] < 0)
}
export function sceneFor(
  p: { category?: string; views?: StationViews; components: ScenePart[] },
  areas: { id: string }[],
  exposed = p.views?.exterior,
  chassis?: { groups: Pick<RegisteredChassis['groups'], 'open' | 'frame'> },
): Scene {
  const hide = p.views?.hide || [],
    removed = new Set(hide)
  const requested = Array.isArray(exposed) ? new Set(exposed) : null
  const exterior = new Set(
    p.components
      .filter((c) => removed.has(c.id) && (requested ? requested.has(c.id) : outerKinds.has(c.kind ?? '')))
      .map((c) => c.id),
  )
  const focus = new Set((p.views?.focus || []).slice(0, 8))
  const markers: AtlasMarker[] = [],
    shots: Record<string, AtlasShot> = {},
    pick: Record<string, string> = {},
    sides: [number, number] = [0, 0]
  for (const c of p.components) {
    const id = c.id,
      back = c.side === 'back',
      outer = exterior.has(id),
      side = back ? -1 : 1
    pick[id] = id
    const main: View = {
      view: 'detail',
      target: id,
      frame: [id],
      direction: [0.13, -0.22, side],
      yaw: back ? 170 : 0,
      fit: 1.42,
      lit: [],
    }
    main.hidden = outer ? [] : hide.filter((other) => other !== id)
    shots[id] = { main, ...p.views?.shots?.[id] }
    const sideIndex = back ? 1 : 0
    const shellLabel =
      outer && sides[sideIndex] < 3 && (requested || (c.size && at(c.size, 0) * at(c.size, 1) > 140))
    if (shellLabel) sides[sideIndex]++
    if (shellLabel || (focus.has(id) && !removed.has(id))) {
      // Product-space points keep labels clear of engravings and relief cuts.
      // Do not let a malformed anchor detach a leader from its component.
      need(c.center && c.size, 'Missing marker bounds for ' + id)
      const center = xyz(c.center),
        size = xyz(c.size),
        anchors = p.views?.anchors
      const point: unknown =
        anchors && typeof anchors === 'object' && Object.hasOwn(anchors, id)
          ? Reflect.get(anchors, id)
          : undefined
      const valid =
        Array.isArray(point) &&
        point.length === 3 &&
        point.every(
          (v: number, k) => Number.isFinite(v) && Math.abs(v - at(center, k)) <= at(size, k) / 2 + 0.01,
        )
      const origin: Triple = valid ? xyz(point) : [center[0], center[1], center[2] + (side * size[2]) / 2]
      markers.push({
        part: id,
        owner: id,
        origin,
        rear: back,
        covered: !outer && !!hide.length,
        cover: outer,
      })
    }
  }
  const scene: Scene = {
    assembly: true,
    parts: areas.map((q) => ({ id: q.id })),
    shots,
    pick,
    markers,
    targets: { m2all: '@none' },
    views: {
      normal: { view: 'angle', direction: [0.3, -0.6, 1] },
      back: { view: 'back', direction: [0, -0.13, -1], yaw: 170 },
      inside: {
        view: 'inside',
        hidden: hide,
        ...(insideBackFor(p.views)
          ? { direction: [0.08, -0.21, -1], yaw: 170 }
          : { direction: [0.08, -0.21, 1] }),
      },
      explode: { view: 'explode', direction: [0.46, -1, 0.73], amount: 1 },
      ...p.views?.camera,
    },
  }
  if (p.category === 'chassis' && chassis) {
    const { groups } = chassis
    scene.chassis = true
    scene.views = {
      ...scene.views,
      normal: { view: 'angle', direction: [0.69, 0.41, 1] },
      inside: { view: 'inside', direction: [0.32, 0.28, 1], hidden: groups.open },
      frame: { view: 'frame', direction: [-0.36, 0.33, 1], hidden: groups.frame },
      rear: { view: 'rear', direction: [-1, 0.08, 0.09] },
      explode: { view: 'explode', direction: [0.52, 0.54, 1], amount: 1 },
      ...p.views?.camera,
    }
  }
  return scene
}
function powerFor(dir: string, p: ProductFields) {
  const power = read<Power>(dir, 'power')
  if (!power?.nodes?.length) return
  const keys = new Set(p.components.map((q) => q.id)),
    ids = new Set(power.nodes.map((q) => q.id))
  need(
    ids.size === power.nodes.length &&
      power.nodes.every((q) => q.label && q.parts?.length && q.parts.every((k) => keys.has(k))),
    '功率拓扑节点缺对应分件',
  )
  need(
    power.links.every((q) => ids.has(q.from) && ids.has(q.to)),
    '功率连线端点缺失',
  )
  need(
    power.nodes.every((q) => !q.hide || q.hide.every((id) => keys.has(id))),
    '功率节点遮挡件缺少实体',
  )
  return power
}
// A stale findIndex() must not produce a clickable link to parts[-1].
// Check against final display order, including board profile overrides.
export function validateSpecTargets(specs: [string, [string, string, unknown?][]][], parts: string[][]) {
  for (const [group, rows] of specs)
    for (const [label, , target] of rows) {
      if (target == null) continue
      need(
        typeof target === 'number' &&
          Number.isInteger(target) &&
          target >= 0 &&
          target < parts.length &&
          !!parts[target]?.[0],
        '规格定位缺少分件 · ' + group + ' / ' + label + ' · ' + target,
      )
    }
}

export async function projectProduct<M extends ProjectionModel, V extends string | number = string>({
  dir,
  p,
  model,
  modelUrl,
  cover,
  save,
  trial = false,
  version,
}: Input<M, V>): Promise<Projection<M, V>> {
  const type = order.indexOf(p.category)
  need(type >= 0 && p.id === model.id, '模型与品类不一致')
  if (p.spin?.length) {
    const complete = p.spin.every(
      (id) =>
        p.components.some((q) => q.id === id) &&
        p.shafts?.[id]?.length === 2 &&
        p.shafts[id].every(Number.isFinite),
    )
    if (complete) model = { ...model, spin: p.spin, shafts: p.shafts }
  }
  // Published and trial scenes must both carry their mechanical pivots.
  // A shaft is expressed in final GLB millimetres, not image-space UVs.
  const info = read<StationRig>(dir, 'rig')?.info
  const rotors = shafts(info ?? {}, new Set(p.components.map((c) => c.id)))
  if (rotors.length)
    model = { ...model, spin: [...new Set([...(model.spin || []), ...rotors.flatMap((r) => r.ids)])], rotors }
  const inserts = info?.modules || p.modules
  if (!Array.isArray(inserts) && moduleOptions(inserts).length) model = { ...model, inserts }
  const file = read<Partial<Project>>(dir, 'input/document', {}),
    profile = type === 0 ? read<Board>(dir, 'board') : null
  const catalog = read(dir, 'catalog', profile?.catalog || p.catalog || {})
  if (type === 0) {
    need(profile?.parts?.length && profile.engine === 'glb' && profile.id === p.id, '缺少本帧主板交互配置')
    if (model.skill?.boardPoses) {
      profile.views.explode = model.skill.boardPoses.explode
      for (const [owner, plans] of Object.entries(model.skill.boardPoses.sockets))
        Object.assign((profile.shots[owner] ??= {}), plans)
    }
  }
  const areas: DisplayPart[] = profile ? profile.parts : p.components.map(makePart)
  if (p.evidenceKind === 'measurement')
    for (const part of areas) if (part.grade === 'observed' && !part.gradeText) part.gradeText = '工程可见'
  const parts = areas.map((q) => [
    q.label || q.name || q.id,
    q.title || q.label || q.id,
    q.description || q.detail || '',
  ])
  const original = [
    ...(file.sources || []).filter((s) => s.url && !s.quarantine),
    ...read<{ role: string; url: string; title?: string }[]>(dir, 'sources', []),
  ]
  // Curated references refer to the delivered revision. Keep other revisions,
  // purchase listings and search leads in the private workshop.
  const curated = Array.isArray(catalog.evidence)
  const refs = linksFor(
    curated
      ? (catalog.evidence ?? [])
      : [
          ...(Array.isArray(p.evidence) ? p.evidence : []),
          ...original.filter((s) => ['spec', 'manual', 'drawing'].includes(s.role)),
          ...(file.links || []),
          ...original,
        ],
  )
  const values = factsFor(file),
    name = catalog.name || p.name || file.identity?.name || p.sku || p.id
  const url =
    [
      catalog.url,
      p.url,
      ...(curated
        ? []
        : [
            file.links?.find((v) => web(v.url) && /官网|官方|规格|产品页面|原厂|product/i.test(v.title))?.url,
            file.links?.find((v) => web(v.url))?.url,
          ]),
      refs[0]?.[1],
      profile?.references?.[0]?.[1],
    ].find(web) || ''
  const { width, height, depth } = model.dimensions
  const groups: SpecGroup[1] = [
    ['型号', p.sku ?? ''],
    ['外形', [width, height, depth].map((x) => +x.toFixed(2)).join(' × ') + ' mm'],
    ...values,
  ]
  const specs: SpecGroup[] = catalog.specs || [
    ['基础规格', groups],
    [
      '结构与装配',
      (p.views?.focus || []).flatMap((id): SpecGroup[1] => {
        const n = areas.findIndex((q) => q.id === id)
        return n < 0
          ? []
          : [[at(areas, n).label ?? id, at(areas, n).grade === 'inferred' ? '结构推定' : '查看分件', n]]
      }),
    ],
  ]
  if (!trial) validateSpecTargets(specs, parts)
  const item: Projection<M, V> = {
    id: safeId(p.id),
    type,
    sku: p.sku,
    name,
    brand: catalog.brand || p.brand || file.identity?.manufacturer || '',
    cn: catalog.cn || names[type],
    url,
    ...(Array.isArray(catalog.coBrands ?? p.coBrands) ? { coBrands: catalog.coBrands ?? p.coBrands } : {}),
    ...Object.fromEntries(facets.filter((k) => catalog[k]).map((k) => [k, String(catalog[k])])),
    tags:
      catalog.tags ||
      [
        ...new Set(
          [
            p.variant,
            ...values
              .filter(
                ([s, t]) => /^(容量|接口|板型|速率|闪存|组织|插座|额定功率|格式)$/.test(s) && t.length < 26,
              )
              .map((q) => q[1]),
            names[type],
          ].filter((v): v is string => !!v && v.length < 28),
        ),
      ].slice(0, 5),
    specs,
    parts,
    note: p.scopeNote || catalog.note,
    evidence: refs.filter((q) => q[1] !== url),
    keywords: [p.sku, p.revision, p.boardNo].filter((v): v is string => !!v),
    scripted: true,
    trial,
    modelUrl,
    cover,
    data: model,
    rotating: !!model.spin?.length,
    spin: model.spin,
  }
  const study = await opticsFor(dir, p, save)
  const dies: Die[] =
    study?.microscopy.map((d) => ({
      id: d.id,
      area: d.area,
      name: d.name,
      die: d.die,
      relationship: d.relationship,
      kind: at(d.layers, 0).kind,
      architecture: d.layers.some((l) => l.kind === 'architecture'),
    })) || []
  // BoardUX owns camera plans, sockets and channel tracing. Independent
  // optical studies reference those same hit targets by their stable IDs.
  if (profile) {
    item.profile = publicRoutes(profile)
    if (dies.length) {
      for (const die of dies) {
        const direct = areas.findIndex((q) => q.id === die.area || q.part === die.area)
        die.part = direct >= 0 ? direct : areas.findIndex((q) => q.members?.includes(die.area))
        need(die.part >= 0, '主板显微图缺交互目标 ' + die.area)
      }
      item.optics = { id: p.id, rev: version, dies }
      item.study = study
    }
    return item
  }
  const assembly: NonNullable<Projection<M, V>['assembly']> = {
    id: p.id,
    sku: p.sku,
    category: p.category,
    rev: version,
    hash: model.hash,
    areas,
    scope: p.scopeNote,
    ...model.dimensions,
    missing: [],
    dies,
  }
  const power = powerFor(dir, p)
  if (p.category === 'chassis') {
    const { body } = chassisFor(dir, p)
    if (body) {
      item.chassis = body
      // The compact catalogue resolves part links before it fetches the full viewer.
      if (body.profiles && model.inserts) assembly.inserts = model.inserts
      item.keywords.push(...body.formats, ...body.power, body.revision)
    }
  }
  const scene = sceneFor(p, areas, catalog.exterior, item.chassis)
  // Keep atlas and assembly references on the same bracket datum.
  if (p.category === 'aic' && info?.shellOff) {
    const { ids, length, note } = info.shellOff
    scene.shellOff = { ids, length, stockLength: info.length, note }
  }
  // Use the populated side when a module's internal view faces away from the hero.
  if (insideBackFor(p.views)) item.insideBack = true
  Object.assign(item, { assembly, scene, detail: areas, study, power })
  return item
}
