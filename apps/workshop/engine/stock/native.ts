// An allow-listed recipe, never a general importer or a licence converter.
// The historical extraction is used only as a gauge and is never the input
// to the new GLB. Neither xtreme/context nor a workcell program is loaded.
import type { Library } from '../library.ts'
import { z } from 'zod'
import { drawingSpace } from '../../pcb/solids.ts'
import { surfacePalette } from '../../pcb/surfaces.ts'
import { components } from '../../pcb/electronics.ts'
import { binaryScene } from '../../pcb/write.ts'
import { hash, sha, need, requireValue } from '../util.ts'
import type { StockRecord } from './registry.ts'
import { at } from '../coordinates.ts'
import { importShape, gaugeSchema } from './registry.ts'
import { normalizeGLB, meshInfo, readGLB } from './shape.ts'
import { z890Package } from './native-z890.ts'

const request = z.strictObject({ project: z.literal('z890-xtreme'), owner: z.literal('Z890') })
const privateKey = 'local.intel-z890-pch@1.0.0'
const datum: [number, number, number] = [0, 0, 0],
  size: [number, number, number] = [28.000001, 23.499999, 1.89]
const faces = [44, 44, 44, 44, 44, 1672, 3352, 3344, 2736, 192]
const metadata = {
  id: 'native-intel-z890-pch',
  version: '1.0.0',
  format: 'glb',
  title: 'Intel Z890 · PCH 封装 · 无批次标记',
  group: 'semiconductor',
  mount: 'smd',
  footprint: 'Intel Z890 PCH FC-BGA 28x23.5mm',
  aliases: ['Z890', 'Intel Z890', 'PCH', 'FC-BGA'],
  credit: 'PartScope · 自建芯片组封装几何',
  license: 'author',
  revision: 'PartScope/native-z890/1',
  datum,
  note: '工坊自有程序化外形。保留可见裸片、基板、外围贴片和表面线条；不包含样品丝印、图片、主板或第三方件。未证实球阵、内部电路及制造公差。',
}
const same = (a: readonly number[], b: readonly number[], epsilon: number) =>
  a?.length === b.length && b.every((v, i) => Number.isFinite(a[i]) && Math.abs(at(a, i) - v) <= epsilon)
function baseline(lib: Library, { project, owner }: z.infer<typeof request>) {
  const state = lib.read(project),
    { doc } = state
  need(
    !doc.sandbox &&
      doc.identity.sku === 'Z890 AORUS XTREME AI TOP' &&
      doc.model?.hash &&
      doc.bom.parts.some((p) => p.id === owner && p.physical),
    '仅支持有实物记录的指定自建分件',
  )
  const row = requireValue(
    lib.db.prepare('SELECT key,id,version,digest,record FROM stock WHERE key=?').get(privateKey),
    '没有指定的历史外形量规，请先核对来源',
  )
  const raw: unknown = JSON.parse(z.string().parse(row.record))
  const p = gaugeSchema.safeParse(raw).data
  need(
    p &&
      row.digest === hash(raw) &&
      row.key === p.key &&
      row.id === p.id &&
      row.version === p.version &&
      p.id + '@' + p.version === privateKey &&
      p.origin === 'extract' &&
      p.license === 'private' &&
      p.revision === doc.model.hash &&
      same(p.size, size, 0.00001) &&
      same(p.datum, datum, 0) &&
      p.images === 1 &&
      p.triangles === 11524,
    '历史外形、版本或基准不符',
  )
  return { source: state.digest, record: row.digest, model: p.model }
}
async function authored() {
  // Package origin only. No motherboard coordinates, reference photos,
  // project-wide palette overrides, typography callbacks or stock fixtures.
  const surfaces = surfacePalette()
  const dims = { L: 0, T: 0, ww: 0, hh: 0, zShift: -1.046 }
  const solids = drawingSpace(dims, surfaces, { refs: { recipe: 'native-z890' }, reg: {} })
  const p = solids.create('package', 'Z890', 'ic', 'silicon', 'recipe', '')
  const { ceramic } = components(solids, surfaces)
  z890Package(p, {
    material: surfaces.material,
    plane: solids.plane,
    die: [0, 0],
    ceramic,
    PI: solids.PI,
    signs: [-1, 1],
  })
  need(
    solids.units.length === 1 &&
      p.faces.size === faces.length &&
      [...p.faces.values()].every((group, i) => !group.uvUsed && group.idx.length === 3 * at(faces, i)),
    '原始自建配方已变化，需复核新版本',
  )
  // This serializer mode preserves the actual positions, normals and PBR
  // factors and does not prepare atlases, write files or enter an assembly.
  return binaryScene(surfaces, solids, dims).glb([p], true)
}
async function primitives(bytes: Buffer, old: boolean) {
  const info = await meshInfo(bytes)
  need(
    same(info.size, size, 0.00001) &&
      info.images === (old ? 1 : 0) &&
      info.triangles === (old ? 11524 : 11516),
    '封装尺寸、贴图或三角形数不符',
  )
  const { root, scene } = await readGLB(bytes),
    node = scene.listChildren()[0]
  const mesh = node?.getMesh()
  need(node && mesh, 'Missing package mesh')
  const list = mesh.listPrimitives()
  need(
    root.listMeshes().length === 1 &&
      list.length === faces.length + Number(old) &&
      same(node.getMatrix(), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 1e-9),
    '封装节点坐标、旋转或比例不符',
  )
  if (old) {
    const ink = list.pop()
    need(
      ink?.getIndices()?.getCount() === 24 &&
        ink.getAttribute('TEXCOORD_0') &&
        ink.getMaterial()?.getBaseColorTexture(),
      '仅允许排除原有四幅丝印面',
    )
  }
  return list
}
async function compare(reference: Buffer, body: Buffer) {
  const original = await primitives(reference, true),
    candidate = await primitives(body, false)
  const maxima = { mm: 0, normal: 0 }
  for (const [i, a] of candidate.entries()) {
    const b = at(original, i),
      ix = a.getIndices()?.getArray(),
      iy = b.getIndices()?.getArray()
    need(
      ix &&
        iy &&
        ix.length === 3 * at(faces, i) &&
        iy.length === ix.length &&
        !a.getAttribute('TEXCOORD_0') &&
        !b.getAttribute('TEXCOORD_0'),
      '几何材质区有变化或含图片 ' + (i + 1),
    )
    for (const channel of ['POSITION', 'NORMAL']) {
      const x = a.getAttribute(channel)?.getArray(),
        y = b.getAttribute(channel)?.getArray()
      need(x && y, 'Missing package data')
      const unit = channel === 'POSITION' ? 'mm' : 'normal'
      for (let j = 0; j < ix.length; j++)
        for (let k = 0; k < 3; k++) {
          const delta =
            Math.abs(at(x, at(ix, j) * 3 + k) - at(y, at(iy, j) * 3 + k)) * (unit === 'mm' ? 1000 : 1)
          maxima[unit] = Math.max(maxima[unit], delta)
        }
    }
  }
  need(maxima.mm <= 0.00001 && maxima.normal <= 0.000002, '实体逐面复测未通过，不能更换版本或沿用旧件')
  return maxima
}
async function replay(lib: Library, input: unknown, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const req = request.parse(input),
    saved = baseline(lib, req)
  const raw = await authored()
  signal?.throwIfAborted()
  const body = await normalizeGLB(raw, { datum })
  const maxima = await compare(lib.get(saved.model), body.bytes)
  signal?.throwIfAborted()
  need(hash(saved) === hash(baseline(lib, req)), '来源或历史量规已改变', 409, 'STALE')
  return { req, saved, raw, body, maxima }
}
export async function guardNative(
  lib: Library,
  input: unknown,
  record: StockRecord & { ticket?: string },
  signal?: AbortSignal,
) {
  const { raw, body } = await replay(lib, input, signal)
  const { ticket: _ticket, preview: _preview, view: _view, ...candidate } = record
  const { format, id, ...meta } = metadata
  const expected = {
    ...meta,
    id: 'local.' + id,
    key: 'local.' + id + '@' + metadata.version,
    source: 'local',
    origin: format,
    pitch: null,
    pins: null,
    mpn: [],
    url: '',
    original: sha(raw),
    model: sha(body.bytes),
    bytes: body.bytes.length,
    size: body.size,
    triangles: 11516,
    materials: 10,
    images: 0,
  }
  need(
    hash(candidate) === hash(expected) &&
      lib.get(candidate.model).equals(body.bytes) &&
      candidate.original &&
      lib.get(candidate.original).equals(raw),
    '候选与工坊内建配方重放不一致',
    409,
    'NATIVE_REPLAY',
  )
}
export async function stageNative(lib: Library, session: string, input: unknown, signal?: AbortSignal) {
  const { req, saved, raw, body, maxima } = await replay(lib, input, signal)
  const checked: Library = Object.create(lib)
  checked.put = (bytes: Buffer) => {
    signal?.throwIfAborted()
    need(hash(saved) === hash(baseline(lib, req)), '来源或历史量规已改变', 409, 'STALE')
    return lib.put(bytes)
  }
  const result = await importShape(checked, session, metadata, raw)
  need(
    sha(body.bytes) === result.model &&
      result.images === 0 &&
      result.triangles === 11516 &&
      same(result.datum, datum, 0),
    '候选与实测结果不一致',
  )
  return {
    ...result,
    verification: {
      triangles: 11516,
      removedPrintFaces: 8,
      materialGroups: 10,
      maxDeltaMm: maxima.mm,
      maxNormalDelta: maxima.normal,
    },
  }
}
