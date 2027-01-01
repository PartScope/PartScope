import type { Project, Fact } from '../../project-types.ts'
// Mechanical drawings of a 288-position DDR5 UDIMM. Public reference
// dimensions do not identify a particular memory module or production lot.
import type { Library } from '../../library.ts'
import { hash, need, requireValue, sha } from '../../util.ts'
import { registeredReading } from '../../crew/evidence/reading-proof.ts'

const schema = 'PartScope/UDIMM-table/1'
const references = [
  {
    title: 'HANA Electronics · DS029-01 Rev.00 · Module Dimensions · section 17',
    page: 61,
    url: 'https://www.positivoempresas.com.br/wp-content/uploads/2026/09/DS029-01-DDR5-SDRAM-UB-DIMM-M-Die.pdf',
    file: '1feae6626214c97f6ae117021a8d566026806895f817554584a8bc6ff2fb326d',
    raster: '82774d2b2d81b5739b8786d719f7f5d27bcc995ebf5ee1566821ac47dae833fc',
    // The centres refer to the numerical annotations on this exact raster.
    loc: {
      width: [811, 1149],
      thickness: [219, 1682],
      pitch: [943, 1971],
      keyWidth: [1460, 2204],
      keyDepth: [1113, 2092],
      cross: [1337, 2272],
    },
  },
  {
    title: 'Innodisk · M5UZ Rev.1.0 · DDR5 UDIMM · Module Dimensions · section 8',
    page: 10,
    url: 'https://www.rosch-computer.de/file.jsp?aid=48151&sku=M5UZ',
    file: 'f0fc2f64eba1542fb91963f634a106e8b2aa91c9bd4580deae19fc2486dbf405',
    raster: 'ac5b05f541fc5f0f5a39060ba04764e96dde7f346072c3666144c2ef81070043',
    loc: {
      width: [767, 389],
      thickness: [1461, 677],
      pitch: [1172, 1342],
      keyWidth: [420, 1520],
      keyDepth: [480, 1314],
      cross: [754, 780],
      left: [442, 1448],
      right: [729, 1471],
    },
  },
] as const
export const udimmReferences = references.map(({ title, url, page }) => ({ title, url, page }))
const nominal = {
  width: 133.35,
  thickness: 1.27,
  pitch: 0.85,
  cross: 5.95,
  keyWidth: 1.5,
  keyDepth: 3.85,
  left: 1.85,
  right: 4.1,
}
const decimal = /^(\d{1,4}(?:\.\d{1,6})?) mm$/
type Reference = (typeof references)[number]
type Dimension = keyof typeof nominal
type ReadingSource = {
  file: string
  hash: string
  page: number
  rows: {
    id: string
    feature: Dimension
    field: string
    value: string
    mm: number
    box: number[]
    seal: string
  }[]
}
function isDimension(key: string): key is Dimension {
  return Object.hasOwn(nominal, key)
}
const formatted = (m: typeof nominal) => ({
  width: m.width,
  thickness: m.thickness,
  pitch: m.pitch,
  cross: m.cross,
  key: { width: m.keyWidth, depth: m.keyDepth, left: m.left, right: m.right },
})
const fields = [
  ['left', /左侧最近触点中心距/],
  ['right', /右侧最近触点中心距/],
  ['cross', /跨键槽.*中心距/],
  ['pitch', /触点中心节距/],
  ['keyWidth', /键槽宽度/],
  ['keyDepth', /键槽圆顶深度/],
  ['width', /板长/],
  ['thickness', /PCB\s*厚度/i],
] as const
const selector = (text: string) => fields.find(([, re]) => re.test(text))?.[0]
// A new job may describe the same dimension in different words. Locate
// the individual callout on the pinned native page, never by matching a
// number anywhere on the drawing. An explicit conflicting label fails.
function featureAt(row: Pick<Fact, 'field' | 'box'>, ref: Reference) {
  const label = selector(row.field)
  if (!Array.isArray(row.box) || row.box.length !== 4 || !row.box.every(Number.isFinite)) return
  const [u, v, w, h] = row.box
  if (u == null || v == null || w == null || h == null) return
  const hits = Object.entries<readonly [number, number]>(ref.loc).filter(
    ([, p]) => p[0] >= u && p[1] >= v && p[0] <= u + w && p[1] <= v + h,
  )
  if (!hits.length && !label) return
  need(
    hits.length === 1 && u >= 0 && v >= 0 && Math.min(w, h) >= 6 && Math.max(w, h) <= 1400 && w * h <= 150000,
    'UDIMM 图纸标注框必须指向单项数值 ' + row.field,
  )
  const feature = hits[0]?.[0]
  need(feature && isDimension(feature), 'Unknown UDIMM dimension')
  need(!label || label === feature, 'UDIMM 图纸标注框与读数项目不一致 ' + row.field)
  return feature
}
function readings(src: ReadingSource, ref: Reference) {
  need(
    src.file === ref.file && src.hash === ref.raster && src.page === ref.page,
    'UDIMM 机械读数未匹配原始版本与图纸页',
  )
  const values: Partial<typeof nominal> = {}
  for (const r of src.rows) {
    const k = featureAt(r, ref)
    need(k && r.feature === k && r.id && /^[0-9a-f]{64}$/.test(r.seal), 'UDIMM 缺少独立机械读数 ' + r.field)
    const n = Number(r.value.match(decimal)?.[1])
    need(n === r.mm && n === nominal[k], 'UDIMM 图纸读数或机械基准发生变化 ' + r.field)
    need(!Object.hasOwn(values, k) || values[k] === n, 'UDIMM 同图纸读数冲突 ' + r.field)
    values[k] = n
  }
  for (const k of Object.keys(ref.loc)) need(Object.hasOwn(values, k), ref.title + ' 缺少独立机械读数 ' + k)
  const { width, thickness, pitch, cross, keyWidth, keyDepth, left, right } = values
  need(width && thickness && pitch && cross && keyWidth && keyDepth, 'Incomplete UDIMM dimensions')
  return {
    width,
    thickness,
    pitch,
    cross,
    keyWidth,
    keyDepth,
    ...(left !== undefined ? { left } : {}),
    ...(right !== undefined ? { right } : {}),
  }
}
function derived(sources: ReadingSource[]) {
  need(sources?.length === 2, 'DDR5 UDIMM 需要两份独立的机械图纸')
  const [first, second] = sources
  need(first && second, 'Missing UDIMM drawing')
  const a = readings(first, references[0]),
    b = readings(second, references[1])
  for (const [k, v] of Object.entries(a)) need(isDimension(k) && b[k] === v, '两张图纸读数冲突 ' + k)
  need(
    b.left != null && b.right != null && Math.abs(b.left + b.right - b.cross) < 1e-8,
    '键槽两侧偏距之和与跨槽中心距不符',
  )
  return formatted({ ...a, left: b.left, right: b.right })
}
// This is a read-only host operation. The staging tool calls it on every
// run. Neither a JSON table nor a GLB supplies proof of a project reading.
export function readUDIMMTable(lib: Library, doc: Project) {
  const sources = references.map((ref) => {
    const original = requireValue(
      doc.sources.find((s) => s.hash === ref.file && s.format === 'pdf' && !s.quarantine),
      '缺少已核对的原始图纸 ' + ref.title,
    )
    const picture = requireValue(
      doc.sources.find(
        (s) =>
          s.hash === ref.raster &&
          !s.quarantine &&
          s.format === 'image' &&
          s.parent?.source === original.id &&
          s.parent.page === ref.page,
      ),
      '未提取对应图纸页 ' + ref.title,
    )
    need(
      sha(lib.get(original.hash)) === original.hash && sha(lib.get(picture.hash)) === picture.hash,
      'UDIMM 机械图原件或页图损坏',
    )
    const rows: ReadingSource['rows'] = []
    for (const f of doc.facts) {
      if (f.status !== 'accepted' || f.source !== picture.id || !f.field.startsWith('板边机械基准 · '))
        continue
      const feature = featureAt(f, ref)
      if (!feature || !f.box) continue
      const { p, seal } = registeredReading(lib, doc, f)
      need(
        p.kind === 'mechanical' && p.page === ref.page && p.file === ref.file && p.raster === ref.raster,
        '读图记录缺少独立原件',
      )
      rows.push({
        id: f.id,
        feature,
        field: f.field,
        value: f.value,
        mm: Number(p.first),
        box: f.box.slice(),
        seal,
      })
    }
    rows.sort((a, b) => a.id.localeCompare(b.id, 'en'))
    return {
      id: picture.id,
      source: original.id,
      page: ref.page,
      file: original.hash,
      hash: picture.hash,
      rows,
    }
  })
  const data = { schema, profile: 'd5-udimm', ...derived(sources), sources }
  return { ...data, digest: hash(data) }
}
// The common connector is independent of its original product. Share only
// the pinned, replayable drawing table, never another order's electronics,
// reference photos, layout, identity or authority for the current SKU.
export function toolingUDIMMTable(lib: Library, doc: Project) {
  if (doc.sources.some((s) => references.some((r) => r.file === s.hash || r.raster === s.hash)))
    return readUDIMMTable(lib, doc)
  const rows = doc.facts.filter((r) => r.status === 'accepted')
  const main = rows
    .filter((r) => r.field === '接口')
    .map((r) => r.value)
    .join(' ')
  need(
    doc.category === 'ram' && /DDR\s*5/i.test(main) && !/DDR\s*4|SO[- ]?DIMM|RDIMM|262/i.test(main),
    '不适用 DDR5 UDIMM 共享卡边',
  )
  // Local applicant must supply matching connector and key dimensions from
  // its own checked drawing. Never override a conflicting callout.
  const fields = [
    [/跨距|板长/, nominal.width],
    [/PCB\s*厚度/i, nominal.thickness],
    [/中心距|触点中心节距/, nominal.pitch],
    [/(?:键槽|防呆口)宽度/, nominal.keyWidth],
    [/(?:键槽|防呆口)(?:圆顶)?深度/, nominal.keyDepth],
  ] as const
  const local = rows.filter(
    (q) => q.field.startsWith('板边机械基准') && !/跨键|左侧最近|右侧最近/.test(q.field),
  )
  for (const [name, value] of fields) {
    const found = local.filter((q) => name.test(q.field))
    need(
      found.length &&
        found.every((q) => {
          const s = doc.sources.find((s) => s.id === q.source && !s.quarantine)
          if (!s || !decimal.test(q.value) || parseFloat(q.value) !== value) return false
          if (s.format === 'image') return registeredReading(lib, doc, q).p.kind === 'mechanical'
          return s.format === 'pdf' && s.role === 'drawing' && !!s.extracted && !!q.quote
        }),
      '本单板边实证不匹配或不完整，禁止套用公共接口',
    )
  }
  const records = lib.db
    .prepare(
      `SELECT r.id FROM revisions r WHERE r.rev=(SELECT MAX(rev) FROM revisions r2 WHERE r2.id=r.id)
  AND json_extract(r.content,'$.category')='ram' AND json_extract(r.content,'$.sandbox')=0
  AND instr(r.content,?)>0 AND instr(r.content,?)>0 ORDER BY r.id`,
    )
    .all(...references.map((r) => r.file))
  for (const { id } of records) {
    if (typeof id !== 'string') continue
    try {
      const r = readUDIMMTable(lib, lib.read(id).doc)
      checkedUDIMMTable(r)
      return r
    } catch {} // An invalid historical reader cannot authorize this order.
  }
  need(false, '公共库未找到两份仍可回放的标准机械读数')
}
// Unenrolled public-library generation uses the same pinned page dimensions.
// Supplying a table opts into double-reading validation, never an override.
export type UDIMMTable = ReturnType<typeof readUDIMMTable>
export function checkedUDIMMTable(table?: UDIMMTable) {
  if (table === undefined) return formatted(nominal)
  const { digest, ...data } = table
  need(
    data.schema === schema && data.profile === 'd5-udimm' && hash(data) === digest,
    'UDIMM 机械表格版本或摘要失效',
  )
  const core = derived(data.sources)
  need(
    hash({ ...core, schema, profile: data.profile, sources: data.sources }) === digest,
    'UDIMM 读数和冻结机械表不一致',
  )
  return core
}
