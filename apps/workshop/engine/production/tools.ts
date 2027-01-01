import type { StockScope, AddTool } from '../stock/tools.ts'
import { roundedBox } from './mesh.ts'
import type { Library } from '../library.ts'
import { z } from 'zod'
import sharp from 'sharp'
import { need, requireValue, sha } from '../util.ts'
import { object, planType, bindingList, sha256 } from './contract.ts'
import { status, propose, refresh, diagnose, freeze, inputs } from './flow.ts'
import { build } from './build.ts'
import { acquire, remoteCapture } from './intake.ts'
import { patternInput, authorMissing } from './patterns.ts'
import { printOrder, printCatalog, buildPrint } from './lettering.ts'
import { lightingOrder, bindLight } from './lighting.ts'
import { transfers, transferCatalog, generateTransfers } from './transfer.ts'
import { symbols } from './marks.ts'
import { renderSheet } from '../stock/preview.ts'
import { liveSnapshot, liveBytes } from '../live.ts'

const revision = z.number().int().positive()
const plain = object({ rev: revision })
const view = z.enum(['sheet', 'hero', 'top', 'front', 'side', 'bottom', 'rear']).default('sheet')
export function assemblyTools(lib: Library, scope: StockScope, add: AddTool, job: string) {
  const id = scope.project
  if (!id || scope.allowedOwners) return
  // An agent can advance only from the requested revision, and only through
  // revisions committed by calls in this same session.
  let cursor = scope.recipeRev
  const guard = (rev: number) => {
    if (cursor != null) need(rev === cursor, '操作超出当前工程的授权修订', 403, 'SCOPE')
    lib.compare(id, rev)
  }
  const step =
    <T extends { rev: number }, R extends object>(fn: (p: T) => R | Promise<R>) =>
    async (p: T) => {
      guard(p.rev)
      const out = await fn(p)
      if ('rev' in out && typeof out.rev === 'number') cursor = out.rev
      return out
    }
  add(
    'model_assembly_status',
    '读取当前工程的版本、取证资料指纹、注册残差、型号命中与装配锁。不会读取其它工程或原图字节。',
    object({}),
    () => status(lib, id),
  )
  if (scope.allowReference) {
    add(
      'model_assembly_reference',
      '查看本批次公开原片或其中的局部。hash 来自 model_assembly_status。box 是原图像素 [x,y,w,h]，输出注明缩放比例。禁止根据无法观察的区域补造物料。',
      object({
        rev: revision,
        hash: z.string().regex(/^[0-9a-f]{64}$/),
        box: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
      }),
      step(async (p) => {
        const { doc } = lib.read(id)
        const s = doc.sources.find(
          (q) =>
            q.hash === p.hash &&
            !q.quarantine &&
            !q.productionLog &&
            q.format === 'image' &&
            q.batch === doc.identity.batch &&
            ['review', 'maker', 'community'].includes(q.owner) &&
            /^https:\/\//i.test(q.url || ''),
        )
        need(s && s.display && s.width && s.height, '仅可读取本批次已授权查看的公开原片', 403, 'REFERENCE')
        const [x, y, w, h] = roundedBox(p.box || [0, 0, s.width, s.height])
        need(
          x >= 0 && y >= 0 && w >= 1 && h >= 1 && x + w <= s.width && y + h <= s.height,
          '原片裁切范围无效',
        )
        const { data: png, info } = await sharp(lib.get(s.display))
          .extract({ left: x, top: y, width: w, height: h })
          .resize({ width: 1680, height: 1400, fit: 'inside', withoutEnlargement: true })
          .png()
          .toBuffer({ resolveWithObject: true })
        return {
          info: {
            id,
            hash: s.hash,
            view: s.view,
            box: [x, y, w, h],
            width: info.width,
            height: info.height,
            scale: [info.width / w, info.height / h],
          },
          png,
        }
      }),
    )
  }
  add(
    'model_assembly_check',
    '在当前工程试算清单。独立检查实物版次、比例、点位、微距关联及公共件匹配，不修改模型。',
    object({ rev: revision, plan: planType }),
    step((p) => diagnose(lib, id, p.plan)),
  )
  add(
    'model_assembly_sites',
    '查询当前取证清单的实际实例、封装、照片框和校准残差，可指定族名。',
    object({
      rev: revision,
      family: z.string().max(75).optional(),
      page: z.number().int().positive().default(1),
    }),
    step((p) => {
      const ctx = inputs(lib, lib.read(id).doc, { blobs: false })
      const rows = ctx.plan.parts.filter((q) => !p.family || q.family === p.family)
      return {
        total: rows.length,
        page: p.page,
        items: rows
          .slice((p.page - 1) * 48, p.page * 48)
          .map((q) => ({ ...q, residual: ctx.residuals.find((x) => x.id === q.id) })),
      }
    }),
  )
  add(
    'model_assembly_image',
    '按工程当前修订生成实物装配的多视图，或查看本次装配的具体步骤。只读取该项目在取证流程中产生的模型。',
    object({ rev: revision, view, seq: z.number().int().positive().optional() }),
    step(async (p) => {
      const { doc } = lib.read(id)
      need(doc.factory?.freeze, '尚未锁定公共件')
      const frame = p.seq && liveSnapshot(lib, id, p.seq)
      const digest = frame ? frame.model?.hash : doc.model?.hash
      need(digest, '请先完成装配预览')
      const data = frame ? liveBytes(lib, id, digest) : lib.get(digest)
      return {
        info: { id, sha256: sha(data), mode: p.view, seq: p.seq },
        png: await renderSheet(data, p.view, { assembly: true }),
      }
    }),
  )
  const lights = new Set<string>()
  add(
    'model_lighting_preview',
    '用锁定的 GLB 核对真实光窗图元和灯珠光心，按控制器分组。无灯珠位置时只能绑定光窗。',
    object({ rev: revision, order: lightingOrder }),
    step(async (p) => {
      need(p.order.project === id, '不能操作其他工程的灯光', 403, 'SCOPE')
      const info = bindLight(lib, p.rev, p.order)
      lights.add(info.digest)
      return info
    }),
  )
  const previews = new Set<string>()
  add(
    'model_print_catalog',
    '读取本件可排印材质、原图尺寸、证据框、原件散列和有高清依据的标志。文字仅可用真实字体排印。',
    plain,
    step(async (p) => ({ ...(await printCatalog(lib, id, p.rev)), symbols })),
  )
  const own = (order: { project: string }) =>
    requireValue(order.project === id, '不能操作其它工程的印刷面', 403, 'SCOPE')
  if (scope.allowReference)
    add(
      'model_print_preview',
      '对本修订在内存中排印整套图层并查看指定族的表面。排印须有同批次照片，核对额外高清图后再加厂标，不能确认的行留空。engraved 使用 IBM Plex Mono TTF，condensed 用 Barlow Condensed，sans 用 Inter。',
      object({
        rev: revision,
        order: printOrder,
        family: z.string().min(1).max(90),
        map: z.number().int().nonnegative().default(0),
      }),
      step(async (p) => {
        own(p.order)
        let png: Buffer | undefined
        const report = await buildPrint(lib, p.rev, p.order, {
          onTexture: async (f: string, i: number, bytes: Buffer) => {
            if (f === p.family && p.map === i)
              png = await sharp(bytes)
                .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
                .png()
                .toBuffer()
          },
        })
        need(png, '该族没有指定的可检查表面')
        const texture = report.textures.find((t) => t.family === p.family && t.map === p.map)
        previews.add(report.model)
        return {
          info: { id, model: report.model, geometry: report.geometry, texture, coatings: report.coatings },
          png,
        }
      }),
    )
  if (scope.allowReference && lib.head(id) && lib.read(id).doc.optics?.transferSources) {
    const seen = new Set<string>()
    add(
      'model_ink_catalog',
      '读取当前板面印刷档案的位号、坐标、实拍原件指纹。仅限本批次。',
      plain,
      step((p) => transferCatalog(lib, id, p.rev)),
    )
    add(
      'model_ink_preview',
      '在固定器件坐标上按原片排印已确认字行与标志。提供透明图集核对图及入库凭据，每个位置要求原件像素框。',
      object({ rev: revision, order: transfers }),
      step(async (p) => {
        const out = await generateTransfers(lib, id, p.rev, p.order, { proof: true })
        seen.add(out.info.stamp)
        return out
      }),
    )
    if (scope.allowWrite && scope.allowFactory && scope.allowCheckin && Number.isInteger(cursor))
      add(
        'model_ink_checkin',
        '只检入当前会话已预览的丝印层，保留图样与原件的绑定。',
        object({ rev: revision, order: transfers, expected: sha256 }),
        step(async (p) => {
          need(seen.has(p.expected), '先调用 model_ink_preview 核对本次字样')
          return (await generateTransfers(lib, id, p.rev, p.order, { write: true, expected: p.expected }))
            .info
        }),
      )
  }
  if (!scope.allowWrite || !scope.allowFactory || !Number.isInteger(cursor)) return
  if (scope.allowCheckin)
    add(
      'model_lighting_checkin',
      '只登记同一会话核对过的灯控布局，不签核或发布。',
      object({ rev: revision, order: lightingOrder, expected: z.string().regex(/^[0-9a-f]{64}$/) }),
      step(async (p) => {
        need(p.order.project === id && lights.has(p.expected), '请先核对本工程灯组', 403, 'SCOPE')
        return bindLight(lib, p.rev, p.order, { write: true, expected: p.expected })
      }),
    )
  if (scope.allowReference && scope.allowCheckin)
    add(
      'model_print_checkin',
      '按同一会话预览的成品 SHA 检入排印层。保留原始底图、网格、装配指纹。不会签核或发布。',
      object({ rev: revision, order: printOrder, expected: z.string().regex(/^[0-9a-f]{64}$/) }),
      step(async (p) => {
        own(p.order)
        need(previews.has(p.expected), '先调用 model_print_preview 核验本会话成品')
        return buildPrint(lib, p.rev, p.order, { expected: p.expected, write: true })
      }),
    )
  if (scope.allowRemote !== false)
    add(
      'model_assembly_acquire',
      '从允许访问的公开来源归档当前工程的照片或图纸。须填写真实出处和样品批次，记录原始指纹，不能提交本机路径。',
      remoteCapture,
      step((p) => acquire(lib, id, p.rev, p.source)),
    )
  add(
    'model_assembly_submit',
    '保存按原件标定的清单并自动检索公共库。先用 model_assembly_check 排除来源、接口和摆位问题。不能覆盖独立手工装配和签核。',
    object({ rev: revision, plan: planType }),
    step((p) => propose(lib, id, p.rev, p.plan)),
  )
  add(
    'model_assembly_generate',
    '仅为清单检索未命中的封装创建候选，已有精确匹配会拒绝重复制作。参数来自机械图或微距实物证据，确认后用 model_preview 和 model_add。print.evidence 是图像引用的零起始序号，只会生成本机私有标识。',
    patternInput,
    step((p) => authorMissing(lib, job, id, p)),
  )
  add(
    'model_assembly_rescan',
    '候选完成预览、核对、model_add 后，重新精确匹配清单各封装。',
    plain,
    step((p) => refresh(lib, id, p.rev)),
  )
  add(
    'model_assembly_lock',
    '按每个族的精确版本、SHA-256 和适用依据锁定全部实例。禁止拉伸和自动模糊替换。',
    object({ rev: revision, bindings: bindingList }),
    step((p) => freeze(lib, id, p.rev, p.bindings)),
  )
  add(
    'model_assembly_preview',
    '从锁定的公共库 GLB 分阶段组装，发送实时帧，回读网格并用量规检查。不会检入或发布。',
    plain,
    step((p) => build(lib, id, p.rev)),
  )
  if (scope.allowCheckin)
    add(
      'model_assembly_checkin',
      '在当前工程从头重装并校验。通过后只检入待复核修订，不签核、不发布。',
      object({
        rev: revision,
        expected: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
      }),
      step((p) => build(lib, id, p.rev, { commit: true, expected: p.expected })),
    )
}
