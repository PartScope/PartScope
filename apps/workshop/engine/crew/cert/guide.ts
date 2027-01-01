import { at } from '../../coordinates.ts'
import { inputSchema, surveySchema, plusVector, values3 } from './contract.ts'
import type { CardInput, Survey, SurveyPoint } from './contract.ts'
import type { Vector, XY } from '../../project-types.ts'
// 可直接阅读本文件，也可在独立工位根目录运行 node bench/engine/crew/cert/guide.ts
// --inspect 查看当前静态包，--fit 加做完整装配检查，--points 另列未绑定散点的表面候选。
import fs from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { need, hash } from '../../util.ts'
import { dist } from '../../../lib/spatial.ts'
import { policy } from '../../../rules/contract.ts'
import { inspectModel } from '../../glb.ts'
import { checkFit } from '../../samples/clearance.ts'
import { packet, spec, surveyKey } from './contract.ts'
import { geometry } from './mesh.ts'
import { probeScene, sweepFan, apertureTests, detailProbes } from './probes.ts'
import { checkedFrame, observed, otherFace, translated, measureBoreAxes } from './frame.ts'
import { positioningPins, checkMounted, waistTest } from './locators.ts'

export const instructions = `专业显卡工位 · 静态交付

所有命令均在当前独立工位根目录执行。保持本工位项目、正反面原始照片、公共件和已审核规格的版本一致。禁止执行其他工位脚本。不要把未确认的焊件、推测的电气网络或缺失批号补成实物。不要修改引擎规则、量规、库存、转印原稿或收据。

一、输入
先阅读 cell-input.json、cell.json、survey.json、supply.json 和 <id>/workflow-handoff.md。
cell-input.json 的 id、rev、proof 和 cell.json 的 source 是工单的身份、修订、实物证据和原版指纹。原始材料和供应变动时交回对应上游工序。不要自行改动标注或替换锁定版本。
<id>/assemble.mjs 只装配全卡。<id>/ownership.mjs 应为每个实体提供 proof、name、kind、material、level、detail、part。proof 必须是当前工单内实拍资料，part 为交互入口序号或 null。正面、反面和主体之外的面都要有对应实物证据。
station/src/parts/<id>-data.js 提供精确 SKU 和 <id>Stock。每个 <id>/stock/<标准名>.json 都要匹配 supply.bindings 的 key、hash。几何通过 mountStock 或 mountKiCad 真实装配。保留每个部件的翻转、朝向和版本。最终 GLB 只接受单层实体节点。工作站版至少 47 个镜头，双风扇 4080 至少 22 个。卡边、核心、显示输出的索引分别是 2、3、6。逐颗显存从 14 开始。
丝印来自 station/src/parts/ink/<id>.json 及 station/public/assets/<id>-ink-<image 前 14 位>.webp，原始像素、旋向和贴合位置都将复测。需要更换原稿时退交光学资料工序，不得用模糊贴片遮挡。

二、定位与禁区
工位根目录可以写 cert-map.json。以下示例说明字段类型，所有编号、尺寸和测量值均须来自本轮，示例值不属于任何产品。数组和字典均可缺省。
{
 "parts":{"group-id":{"point":"photo-mark-id","box":[101,200,46,35],"parent":"other-group-id"}},
 "details":{"sub-mark-id":{"owner":"group-id","at":[31.284,21.092,3.402],"note":"照片中可见的表面位置、方向和标注来源"}},
 "bores":{"H1":{"point":"actual-hole-mark","mate":["shaft-owner","shaft-primitive"]}},
 "zones":[{"id":"clear-01","kind":"plug","point":"opening-mark","at":[12,15,3],"w":4,"h":5,"d":6,"angle":0,"reason":"实物插口对接体的外形和测量来源"}],
 "remedies":[{"index":0,"issue":"这里填原文的完整散列","proof":"s-原图编号","note":"逐项说明哪处测点解决了原问题和验证依据","measured":["group-id","sub-mark-id","clear-01"]}]
}
parts 的 key 是装配组名。若配准点同名则不必再映射。box 可选，填写原图左上像素 x、y、宽、高，中心须和实际部件包络相符。只测过中心时保留为单个实测像素，切勿由 GLB 反算照片证据。壳体未配准时交由 register 补证。
原图经各自的 H 投影后统一为正面板坐标，背面不用再做镜像。装配脚本及 cert-map.json 使用原始板坐标。导出器将整卡居中，ledger.origin 是原始板坐标到装配坐标的唯一平移。自查与主工坊会自动换算，不要将平移再加到脚本、照片或映射中。核对 frame、axes、offsets 及原图。整卡变换需要正背均实测的三个非共线基准孔、独立验点、真实同轴孔壁，单面孔会单列。任一组未映射或偏差仍超过公差均须按原照复核。
details 对应装在实物组内的独立散点。at 使用装配脚本的板坐标，单位毫米，X 向右、Y 向下、Z 向风扇面。使用 --inspect --points 查看在实测 X/Y 下实际网格高度的候选，只在逐件查看对应照片后采用。收件端会检查点和几何表面相距不超过 0.02 mm。每个实测点都要有唯一归属。
逐颗复核 --inspect 输出中的 sites.links 和 sites.missing。每个公共件实例必须和实拍点双向对应。只有实际包络中心与实拍组中心符合定位公差时可用组中心，多个同轴件共用测点还需核实其几何轴线重合。其余实例逐颗在同版的已配准实拍中选可辨识位置，用 details 关联到该件的真实表面。禁止从演示网格反算像素、复写同一照片点或借相邻同组件作定位。已有对应照片测点时核对 owner、朝向、板原点和表面高度。没有对应点时退回 annotate，原件受挡时先补同版拆机原照并重新配准。
bores 对应实体钻孔。支持自动匹配 keep-front-H1、front-hole-0 等，并核对背面同孔。只有实际紧固轴穿过且同轴、完整落在量规内时才可写 mate。不能给整块装甲豁免。其他插合、滑动及避让范围逐一写入 zones，kind 为 plug、keepout 或 sweep，前两类需要 w、h，后者需要 r，均须 d 和实测位置。不得凭空给数以求通过。
历史 missing 不覆盖。每一项的 index、issue 由本指引命令列出。对能补全的标注，measured 指向本轮重新实测过的主体、细节或禁区，proof 引用对应实拍。已经由证据复核员确认的不可见项目，使用 limit 指向该复核记录中 limitations 的零基序号，note 保留该条限制原文，measured 为空数组，proof 必须经过该人查验。缺证据、缺件、物理干涉都不能以资料局限代替复验。无法完成应向上游列出具体工序、照片和位置。

三、重放
核对已有车间原生检查。Pro6000 执行 node pro6000/check-fit.mjs，Noctua 执行 node noctua4080/diagnose.mjs。各自的正式工位测试仍要实际运行。
阶段草稿可以继续通过已有直播编译器推送。最后一帧必须是带原始字层的完整静态文件，按当前工位二选一执行。
node --max-old-space-size=9200 bench/engine/crew/cert/producer.ts pro6000
node --max-old-space-size=9200 bench/engine/crew/cert/producer.ts noctua4080
静态输出为 cert/assembly.glb 和 cert/ledger.json。文件只用于主工坊独立复算。导出器同时写入本副本实时帧，此后不再用草稿覆盖。仍有修改时需重新导出两份文件及整帧。
node --max-old-space-size=9200 bench/engine/crew/cert/guide.ts --inspect --fit
可加 --points 输出按实测点垂直射线找到的实体表面候选。所有本地观察只是诊断，无法批准交付。主工坊必须重新审核原件、禁区、实装公共件、三角面、接口、散热动态净空、丝印和多视图。
若旧收据过期，允许将同一 GLB 原件按新测量要求完整重放。先更新并核实所有独立点位及见证，再导出当前版静态包和全质量帧。重放保留原几何缺陷和返工单。改文件头、标签或时间戳不能冒充实物修正。检入后必须在新工坊进程执行 review_inspect，八个实物方向使用 review_frame 核对，其中正面、背面、内部和局部必须使用 review_zoom。旧验收记录不能代替复测，缺件或疑问须正式返工。画面对照全部完成后才进入交接，签核另外进行。

四、常见退回
“12V-2×6 接入净空”对应形成遮挡的实物组和第一处相交坐标，先核对实物插头入口与框架缺口，再修正对应造型。
“偏移超过 0.5 mm”先核对完整包络、支架凸出部分以及正反面基准。不能移动照片标记去迎合模型。
“GLB 超限”先检查重复网格与隐藏面。导出器已复用完全相同的二进制段。禁止削薄插槽或去掉真实触点。
“缺少配准实物中心”“登记不足”“缺少实装位姿”要分别退回资料配准、点位标注或公共件工序。若本轮仍存在缺陷，报告未通过并保留具体证据。不要自签、手改收据或上传执行脚本。

五、旧版排查清单 · 以本轮复测为准
下面仅记录两个旧版静态包的独立重放结果。当前工位先核对版本和完整散列，按本轮数据重跑 --inspect --fit，必要时加 --points。旧坐标只供找原因，不能当作本轮测点、零件模板、豁免或解决凭证。括号里的次数是旧版干涉命中数。通孔待查指通规未通过，先查真实轴件和配合关系，不能据此直接断言开孔被堵。外形差异应核实厂商测量基准是否包含支架和突出部位，若需修订应退回规格或配准工序。不得缩放整卡、平移证据、虚构件间微小偏移或改门槛。

RTX4080-O16G-NOCTUA · noctua4080 r137
旧包 SHA-256 86457705402e0823b06915846f6fd56e90bda794331dda49449a774cf9fb5bed
实装外包络 320.742 × 159.156 × 87.2779 mm，登记 310 × 144.8 × 87.5 mm。旧版 x16 中心和实拍配准相差 8.362 mm，base 等主体和外壳组还缺独立中心。先检查金手指定位、两面坐标、支架基准和整卡中心转换。NF-A12x25 的 frame 与 cushion 曾在同一安装面共用完全相同的中心，翻转不同，需复测真实承载面、朝向和安装关系。
旧版干涉涉及 base × ports (6)、ports × vrm (3)、vrm × vapor (40)、fan-jacks × wires (2)、rear-bank × backplate (3)、sink × vapor (4)、sink × shroud (6)、sink × wires (2)、shroud × fan-case-0 (2)、fan-case-1 × wires (1)。待查通孔 H6、H7、HG12、HG13、HG14、HG15。旧版 Gen4 卡边、H+ 12VHPWR、显示输出的入口射线和两只转子扫掠曾通过，换版仍须复测。

VCNRTXPRO6000B-PB · pro6000 r180
旧包 SHA-256 294d63286f95f78a1df3ac98d4f36741117ac1ca65922441fa9598000e29c14f
实装外包络 314.9997 × 150.3487 × 39.57 mm，登记 304.8 × 137.16 × 40 mm。H++ 12V-2×6 的一条插头入口射线曾打中 core-frame，首个干涉点为 (207.649, 1.765, -8.760) mm。该点来自居中后的装配 GLB 转回的正面工单坐标，X 向右、Y 向下、Z 向风扇面。回查同一旧包的装配脚本时逐轴减去该包 cert/ledger.json 的 origin。先核实供电口朝向、插接体与框架开口几何，禁止把该点照搬进新板。
旧版干涉涉及 base × core-frame (6)、workstation-power × core-frame (1)、display-card × core-frame (3)、core-frame × front-panels (1)、core-frame × rear-panels (2)、core-frame × cooling-fins (136)、core-frame × service-cover (3)、core-frame × contact-plate (5)、core-frame × rear-plate (1)。待查通孔 H1 至 H4、H6、H13、H14。检查 FBGA 反面朝向和 J3 定位孔。旧包仅 46/47 个镜头，缺序号 46。复核 service、display-shield 实体及其真实归属，曾将 pcie-adapter 登记为 socket，需核查是否缺少独立 contact 实体。无对应实拍的项目须退交上游，不能补空组或复制镜头凑数。`

function summary<T>(fn: () => T) {
  try {
    return fn()
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return { blocked: String(e.message) }
  }
}
export async function diagnose(site: string, { fit = false, points = false } = {}) {
  const load = (k: string): unknown =>
    JSON.parse(fs.readFileSync(resolve(site, k + '.json'), 'utf8').replace(/^\uFEFF/, ''))
  return diagnoseData(
    inputSchema.parse(load('cell-input')),
    surveySchema.parse(load('survey')),
    packet(site),
    { fit, points },
  )
}
// The host calls this function with authoritative measurements and an
// already bounded packet. Never load modules or input metadata from a cell.
export async function diagnoseData(
  input: CardInput,
  survey: Survey,
  { ledger, bytes }: ReturnType<typeof packet>,
  { fit = false, points = false } = {},
) {
  const { id } = input
  need(
    ledger.id === id &&
      input.proof === ledger.proof &&
      input.rev === ledger.rev &&
      ledger.survey === surveyKey(survey),
    '静态包已经过时，请重新导出',
  )
  const meta = await inspectModel(bytes),
    d = input.identity
  const size: Vector = [d.width, d.height, d.depth]
  const map = ledger.mapping,
    bores = ledger.zones.filter((z) => z.kind === 'bore')
  const { model } = geometry(bytes, ledger, size, bores)
  const measured = probeScene(model, ledger)
  const frame = summary(() =>
    checkedFrame(input.planes, ledger, new Map(survey.zones.map((q) => [q.id, q])), meta),
  )
  const axes = summary(() => measureBoreAxes(measured, ledger))
  const parts = meta.meshNodes.map((p) => {
    const [x, y, z] = values3((i) => (p.min[i] + p.max[i]) / 2),
      [w, h, depth] = values3((i) => p.max[i] - p.min[i])
    return {
      id: at(p.chain, p.chain.length - 1).name,
      x: x + d.width / 2,
      y: d.height / 2 - y,
      z,
      w,
      h,
      d: depth,
    }
  })
  const zones = ledger.zones.map((q) => ({ ...q, x: q.at[0], y: q.at[1], z: q.at[2] }))
  const primary = parts.map((g) => map.parts[g.id]?.point || g.id),
    available = new Set(survey.parts.map((s) => s.id))
  const unresolved = survey.parts.filter((p) => !primary.includes(p.id) && !Object.hasOwn(map.details, p.id))
  const toAssembly = (p: SurveyPoint) => translated(observed(input.planes, p), ledger.origin)
  const observations = new Map(survey.parts.map((p) => [p.id, { ...p, mm: toAssembly(p) }]))
  const anchors = parts.flatMap((g, i) => {
    const mark = observations.get(at(primary, i))
    return mark ? [{ ...mark, owner: g.id }] : []
  })
  const details = Object.entries(map.details).map(([id, q]) => ({
    ...observations.get(id),
    id,
    owner: q.owner,
    at: plusVector(q.at, ledger.origin),
  }))
  const offsets: { id: string; point: string; source: string; side: string; offsetMM: number }[] = []
  const probe = (id: string, q: (SurveyPoint & { mm: XY }) | undefined, target: number[]) => {
    if (!q) return
    const delta = dist(q.mm, target)
    if (delta > policy.maxCenterErrorMM)
      offsets.push({ id, point: q.id, source: q.source, side: q.side, offsetMM: +delta.toFixed(4) })
  }
  for (const [i, g] of parts.entries()) probe(g.id, observations.get(at(primary, i)), [g.x, g.y])
  for (const q of details) probe(q.owner, observations.get(q.id), q.at)
  const zonePoints = new Map(survey.zones.map((q) => [q.id, { ...q, mm: toAssembly(q) }]))
  for (const q of zones) {
    probe(q.id, zonePoints.get(q.point), q.at)
    if (q.kind === 'bore' && otherFace(q.point) !== q.point)
      probe(q.id, zonePoints.get(otherFace(q.point)), q.at)
  }
  const output = {
    id,
    rev: input.rev,
    asset: ledger.asset,
    dimensions: { identity: size, measured: meta.size, origin: ledger.origin },
    frame,
    axes,
    offsets,
    parts: parts.length,
    stock: ledger.stock.length,
    focus: [ledger.pins.length, spec(id).focus],
    marks: ledger.ink.length,
    missingCentres: parts.filter((g, j) => !available.has(at(primary, j))).map((g) => g.id),
    unresolved: unresolved.length,
    sites: summary(() => detailProbes(measured, { anchors, details }, ledger)),
    blockedZones: survey.zones
      .filter(
        (t) => !zones.some((q) => q.point === t.id || (q.kind === 'bore' && otherFace(q.point) === t.id)),
      )
      .map((t) => t.id),
    ports: summary(() => apertureTests(measured, ledger)),
    rotors: ledger.rotors.map((r) => summary(() => sweepFan(measured, r))),
  }
  const runFit = () => {
    const raw = checkFit(model, { parts, zones })
    const locators = summary(() => positioningPins(measured, ledger))
    const report = Array.isArray(locators) ? checkMounted(raw, locators) : raw
    return {
      ...(id === 'pro6000' ? { locators, waist: summary(() => waistTest(measured, ledger)) } : {}),
      interferences: report.intersections,
      holes: report.passages.filter((q) => q.failed.length),
    }
  }
  const findPoints = () => {
    const current = new Map(ledger.groups.map((g) => [g.id, g.trace.kind]))
    const covers = new Set(['guard', 'spreader', 'rotor', 'cable', 'base', 'fastener'])
    return unresolved.map((q) => {
      const [x, y] = toAssembly(q),
        s = q.side === 'front' ? 1 : -1
      const pick = measured.cast(
        [x, y, s * size[2]],
        [x, y, -s * size[2]],
        (p) => !covers.has(current.get(p.owner) ?? '') && !p.tag.startsWith('PSI/'),
      )
      return {
        point: q.id,
        source: q.source,
        px: q.px,
        ...(pick
          ? {
              observedSurface: {
                owner: pick.owner,
                ...(pick.tag.startsWith('PSC/') ? { instance: pick.tag.split('/')[1] } : {}),
                at: pick.at.map((v, i) => +(v - at(ledger.origin, i)).toFixed(5)),
              },
            }
          : { noHit: true }),
      }
    })
  }
  return { ...output, ...(fit ? runFit() : {}), ...(points ? { pointCandidates: findPoints() } : {}) }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.cwd()
  if (process.argv.includes('--inspect')) {
    console.log(
      JSON.stringify(
        await diagnose(dir, {
          fit: process.argv.includes('--fit'),
          points: process.argv.includes('--points'),
        }),
        null,
        2,
      ),
    )
  } else {
    console.log(instructions)
    const f = resolve(dir, 'survey.json')
    if (fs.existsSync(f)) {
      const { missing } = surveySchema
        .pick({ missing: true })
        .parse(JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')))
      console.log('当前工单的历史待核事项（需逐条查证，不得按模板猜填）')
      console.log(
        JSON.stringify(
          missing.map((v, index) => ({ index, issue: hash(v), original: v })),
          null,
          2,
        ),
      )
    }
  }
}
