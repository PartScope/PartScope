import type { StockScope, AddTool } from '../stock/tools.ts'
import { sample } from './mesh.ts'
import type { StandardSource, StockItem, GaugeSummary } from './types.ts'
import type { UDIMMTable } from './dram/udimm-table.ts'
import type { Library } from '../library.ts'
import { stockFinish } from './finish-map.ts'
import { z } from 'zod'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { plugins } from './extensions.ts'
import { need, requireValue, hash, sha, exactKey } from '../util.ts'
import { importShape, draft, stored, catalog } from '../stock/registry.ts'
import { arrays } from '../stock/shape.ts'

// A reference profile is checked by independent gauges against the bytes
// used for rendering. Metadata alone can never satisfy the inspection.
interface Standard {
  id: string
  title: string
  version: string
  footprint: string
  pins: number | null
  pitch: number | null
  size: number[]
  sources: StandardSource[]
  note?: string
  mechanical?: boolean
  group?: string
  mount?: string
  mpn?: string[]
  fit?: object
  make: (mechanics?: UDIMMTable) => Promise<{ bytes: Buffer; datum?: number[] }>
  validate: (bytes: Buffer) => Promise<GaugeSummary>
}
const cem: Standard = {
  id: 'pcie-x16',
  title: 'PCI Express 5.0 · x16 卡边 · 32 GT/s',
  version: '1.0.0',
  footprint: 'PCIe-CEM-5.0-X16-164P-1.00-32GT-Edge',
  pins: 164,
  pitch: 1,
  size: [84.3, 7, 1.57],
  sources: [
    {
      title: 'PCI-SIG · PCI Express CEM Revision 5.0 · §11.2',
      url: 'https://pcisig.com/PCIExpress/Specs/CEM/CardElectromechanical_5.0',
      page: 187,
    },
    {
      title: 'Samtec · PCIe 32G and 64G System Design and Test Challenges',
      url: 'https://suddendocs.samtec.com/notesandwhitepapers/samtec-slides_pcie-32g-and-64g-system-design-and-test-challenges_designcon-2020.pdf',
      page: 25,
    },
    {
      title: 'Amphenol · PCIe Gen 5 连接器与卡边图',
      url: 'https://www.icbase.com/File/PDF/FCI/FCI10402404.pdf',
      page: 3,
    },
    {
      title: 'TE · 2354154 · x16 键位与长度',
      url: 'https://www.ic-components.it/files/87/5-2354154-4.pdf',
      page: 3,
    },
  ],
  note: '32 GT/s 卡边独立实体，正面为 B 面，适用于 x16 插卡。未验证特定板卡的内部接地平面和高速电气特性。',
  make: () => plugins.graphics.pcieX16(),
  validate: (bytes: Buffer) => plugins.graphics.validatePcieX16(bytes),
}
const all = (): Standard[] => [
  cem,
  ...plugins.enterprise.standards,
  ...plugins.dram.standards,
  ...plugins.graphics.standards,
  ...plugins.fans.standards,
]
// Additional versions are opt-in. Existing recipes must not float to a
// different model, and a staged candidate must be tested by its own gauge.
const byId = (id: string, version?: string) =>
  requireValue(
    all().find((x) => x.id === id && (!version || x.version === version)),
    '尚无通过检查的标准件模板 ' + id + (version ? '@' + version : ''),
    404,
    'PROFILE',
  )
const data = ({ make: _make, validate: _validate, ...meta }: Standard) => meta
const stem = (p: Standard) => 'standard-' + p.id
const key = (p: Standard) => 'local.' + stem(p) + '@' + p.version
const forRecord = (id: string, r: StockItem) =>
  byId(id, r.id === 'local.standard-' + id ? r.version : undefined)
const compatible = (p: Standard, r: StockItem) =>
  exactKey(r.footprint) === exactKey(p.footprint) && (p.id !== 'd5-udimm' || r.key === key(p))
const signature = (p: Standard) => 'PartScope/standard/1 ' + hash(data(p))
function assertFit(p: Standard, r: StockItem) {
  const matching = p.mechanical
    ? p.pins === null && p.pitch === null && r.pins == null && r.pitch == null
    : p.pins != null &&
      p.pins > 0 &&
      p.pitch != null &&
      r.pitch != null &&
      p.pins === r.pins &&
      Math.abs(p.pitch - r.pitch) < 1e-5
  need(matching && p.footprint === r.footprint, '库中接口的封装、接触位数或节距不匹配', 422, 'FOOTPRINT')
  need(
    p.size.every((v, i) => Math.abs(sample(r.size, i) - v) < 0.025),
    '标准件尺寸不符合图纸 ' + r.size.join(' × '),
    422,
    'STANDARD_SIZE',
  )
}
async function inspect(lib: Library, p: Standard, r: StockItem) {
  assertFit(p, r)
  const bytes = lib.get(r.model)
  const result = await p.validate(bytes)
  if (p.mechanical)
    need(
      result?.mechanical === true && result.contacts === null && result.checks != null && result.rays >= 0,
      '机械件未通过独立外形检查',
      422,
      'GAUGE_INCOMPLETE',
    )
  else need(result && result.contacts === p.pins, '独立量规尚未覆盖所有物理触点', 422, 'GAUGE_INCOMPLETE')
  const { contacts, rays, keys, pitch, thickness, deviations } = result
  need(!deviations?.length, '存在未处理的接口偏差', 422, 'GAUGE')
  return {
    id: p.id,
    key: r.key,
    sha256: r.model,
    footprint: r.footprint,
    pins: r.pins,
    pitch: pitch || r.pitch,
    size: r.size,
    contacts,
    rays,
    ...(p.mechanical ? { mechanical: true, checks: result.checks, pins: null, pitch: null } : {}),
    keys: Array.isArray(keys) ? keys.length : keys,
    thickness,
    validation: hash(result),
    sources: p.sources,
  }
}
export async function guardStandard(lib: Library, job: string, p: { ticket: string; version?: string }) {
  const r = draft(lib, job, p.ticket)
  if (!r.id.startsWith('local.standard-')) return
  const entry = byId(r.id.slice('local.standard-'.length), r.version)
  need(
    r.key === key(entry) && r.revision === signature(entry) && (!p.version || p.version === entry.version),
    '此标准件只能使用已核对的版次与量规',
    409,
    'VERSION',
  )
  need(r.view === 'sheet', '入库前请完成标准件四视图检查', 409, 'PREVIEW')
  await inspect(lib, entry, r)
}
async function generate(lib: Library, job: string, p: Standard, mechanics?: UDIMMTable) {
  const records = catalog(lib)
  const list = records.filter((r) => r.key === key(p) || compatible(p, r))
  for (const r of list) {
    if (r.license === 'needs-review') continue
    try {
      return { ...(await inspect(lib, p, r)), existing: true }
    } catch (e) {
      if (r.key === key(p)) throw e
    }
  }
  need(
    p.sources[0] && p.sources.every((q) => q.title && q.url.startsWith('https://')),
    '模板缺少外部尺寸依据',
  )
  const body = mechanics ? await p.make(mechanics) : await p.make()
  const r = await importShape(
    lib,
    job,
    {
      format: 'glb',
      id: stem(p),
      version: p.version,
      title: p.title,
      group: p.group || 'connector',
      mount: p.mount || 'other',
      footprint: p.footprint,
      mpn: p.mpn || [],
      pins: p.pins,
      pitch: p.pitch,
      license: 'author',
      url: p.sources[0].url,
      note: p.note || '按器件端机械图生成，仅核对外形及机械接口。',
      credit: 'PartScope · 依据公开尺寸独立建模',
      revision: signature(p),
      datum: body.datum || [0, 0, 0],
    },
    Buffer.from(body.bytes),
  )
  return { ...(await inspect(lib, p, r)), existing: false, ticket: r.ticket }
}
export function standardTools(lib: Library, scope: StockScope, add: AddTool, job?: string) {
  const id = z.string().trim().min(1).max(80),
    obj = <S extends z.ZodRawShape>(shape: S) => z.object(shape).strict()
  const stamp = z.string().regex(/^[a-f0-9]{64}$/)
  const reading = async (digest?: string) => {
    need(scope.project, '仅支持当前工坊任务中已核准的 UDIMM 机械图纸')
    const { toolingUDIMMTable } = await import('./dram/mechanical.ts')
    const { doc } = lib.read(scope.project)
    need(doc.category === 'ram', '仅可读取内存项目的 UDIMM 机械表格')
    const measured = toolingUDIMMTable(lib, doc)
    need(
      scope.workflow === 4 || !digest || measured.digest === digest,
      '机械表或原始凭据已变，请重新核对图纸',
      409,
      'STALE',
    )
    return measured
  }
  const readRecord = (k: string) =>
    k.startsWith('draft-') ? draft(lib, requireValue(job, 'Missing draft session'), k) : stored(lib, k)
  if (scope.project) {
    add(
      'model_udimm_table',
      '从本单或与本单机械基准匹配、可复查的公共库两份 DDR5 UDIMM 机械图纸提取尺寸、区域和摘要。仅核实机械接口，不证明成品外形或批次。',
      obj({}),
      () => reading(),
    )
    add(
      'model_udimm_check',
      '将固定版公库金指或暂存候选与已审核机械表逐针复算。采用当前工单的机械尺寸。反向面仅换观察坐标，必须另验实际板体与键槽。',
      obj({
        key: z.string().min(3).max(180),
        ...(scope.workflow === 4 ? {} : { mechanics: stamp }),
        face: z.enum(['pin1', 'reverse']),
      }),
      async (p) => {
        const mechanics = await reading(typeof p.mechanics === 'string' ? p.mechanics : undefined),
          r = readRecord(p.key)
        need(r.id === 'local.standard-d5-udimm', '请选择经登记的 DDR5 UDIMM 双面金指')
        const profile = forRecord('d5-udimm', r)
        const proof = await inspect(lib, profile, r)
        const { measureUDIMM } = await import('./dram/mechanical.ts')
        const { pins, ...g } = await measureUDIMM(lib.get(r.model), {
          version: r.version,
          mode: 'insert',
          face: p.face,
          mechanics,
        })
        await reading(typeof p.mechanics === 'string' ? p.mechanics : undefined)
        return {
          ...g,
          key: r.key,
          sha256: r.model,
          datum: g.key,
          independent: proof.validation,
          locations: hash(pins),
          samples: pins.filter((q) =>
            [1, 39, 51, 75, 76, 110, 122, 144, 145, 219, 220, 288].includes(q.number),
          ),
        }
      },
    )
  }
  add(
    'model_standard_catalog',
    '列出已定义的接口量规、机械依据、封装与本机已匹配候选。候选须进一步回读验证。',
    obj({}),
    () => {
      const records = catalog(lib)
      return {
        items: all().map((q) => ({
          ...data(q),
          keys: records.filter((r) => compatible(q, r)).map((r) => r.key),
        })),
      }
    },
  )
  add(
    'model_standard_check',
    '从暂存或公共库的真实 GLB 网格重新检测引脚数、机械键位和插入空间。key 接受预览 ticket 或固定版本。',
    obj({ id, key: z.string().min(3).max(180) }),
    ({ id, key }) => {
      const r = readRecord(key)
      return inspect(lib, forRecord(id, r), r)
    },
  )
  if (scope.allowWrite)
    add(
      'model_standard_generate',
      '按标准件 id 和可选的固定 version 先检索合格版本，缺件才按机械图生成。省略 version 沿用默认版。须用 model_preview 四视图和 model_add 复核入库。',
      obj({
        id,
        version: z.string().trim().min(1).max(48).optional(),
        ...(scope.workflow === 4 ? {} : { mechanics: stamp.optional() }),
      }),
      async ({ id, version, mechanics }) => {
        need(job, 'Missing standard generation session')
        const p = byId(id, version)
        if (!mechanics) return generate(lib, job, p)
        need(typeof mechanics === 'string', 'Invalid reading digest')
        need(id === 'd5-udimm' && version === '1.1.0', '按本工单机械表生成时请固定 d5-udimm 1.1.0')
        const result = await generate(lib, job, p, await reading(mechanics))
        await reading(mechanics)
        return { ...result, mechanics }
      },
    )
}

// Produce a browser-readable mesh packet from the locked library bytes.
// No CAD generator runs inside the online viewer.
export async function exportStandard(lib: Library, id?: string, record?: string, out?: string) {
  need(id, 'Missing standard id')
  const r = stored(lib, record || key(byId(id))),
    p = forRecord(id, r)
  const proof = await inspect(lib, p, r)
  need(['author', 'CC0-1.0'].includes(r.license) && r.review, '请核实发布权限和预览记录')
  const b = lib.get(r.model)
  const groups = await arrays(b)
  const serialize = (a: Float32Array | Uint32Array) =>
    Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64')
  const roles = stockFinish(lib, r)
  const mesh = groups.map((g, i) => ({
    name: roles[i] || 'surface-' + i,
    finish: roles[i] || null,
    style: g.style,
    v: serialize(Float32Array.from(g.p)),
    n: serialize(Float32Array.from(g.n)),
    i: serialize(Uint32Array.from(g.i)),
  }))
  const payload = {
    format: 'PartScope/mesh/1',
    proof,
    mesh,
    ...(p.fit ? { fit: p.fit } : {}),
    license: r.license,
    revision: r.revision,
  }
  const json = JSON.stringify(payload)
  if (out) {
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, json)
  }
  return {
    id,
    source: r.model,
    hash: sha(Buffer.from(json)),
    bytes: json.length,
    groups: mesh.length,
    triangles: r.triangles,
    contacts: proof.contacts,
  }
}
