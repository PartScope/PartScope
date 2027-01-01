import type { FitEnvironment } from './finish.ts'
import type { AssemblyRecord } from './fit-io.ts'
import { z } from 'zod'
import type { JobContext } from '../types.ts'
import fs from 'node:fs'
import { join } from 'node:path'
import { hash, need, now, sha, atomic } from '../../util.ts'
import { current } from './state.ts'
import { address, loadStatic, loadJSON } from './fit-io.ts'
import { fitShell, maxBytes } from './fit-shape.ts'
const task =
  '本轮只完成外装和外观表面，使用三维几何和高质量 PBR。先读 survey.json、target.json、measured.glb 和原片；复查本轮新增 lead 图仅供查证。补完有实证的背面金色镜面散热片轮廓、弧线、压筋、板耳避让、厚度与光学切面，标贴用可辨原文和清晰字库重绘，被遮的唯一标识空出，不能造假条码和序列号。正面、水晶保留原成品，若实拍表明不足可精修同名节点，保留原厂 Trident Z5 / Royal 精确字标。灯效只按可见的光导外观模拟，不把假想灯数当事实。用真实体和微倒角，避免简单方盒。求交须检查实际网格，切勿因包围盒相接擅自移动已锁定件。\n' +
  '只导出新增外观层 shell.glb 及 shell.json；宿主会与 measured.glb 合并。提供可重放 build.ts。用现有 @gltf-transform/core、extensions、three、sharp，GLB 静态三角网、米制、原点和坐标系与 measured.glb 一致，顶层节点就是一件，每节点有 Mesh、无子级、无缩放，均需法线，材质、文字、纹理全部内嵌。不得复制 PCB、公件、引脚或原件，除非以完全相同的 id 精修替换 tr5g-crystal、tr5g-front-gold。其它新 id 均为 FIT_ 加英数下划线。有效坐标 X -0.06 至134.06，Y -0.2 至40.05，Z ±3.68 mm，按照片和测量进一步收紧。背甲厚度>0.2且背向移出，贴标与背壳均为独立实体；新零件之间及其与原件之间禁三角面相交，不要用双面平面。\n' +
  'shell.json 严格为 {basis:target.json的basis,hash:shell.glb的SHA256小写,label:"本帧名称",final:true或false,parts:[{id,name:"中文名称",kind:"spreader"/"guard"/"label"/"trim"/"light"/"fastener"/"pad",side:"back"/"front"/"top",material:"材料（2到50字符）",source:"实拍金色 target 组来源id",detail:"10到580字，定位和证据、未知或推定范围",explode:[x,y,z]}],limits:["至少两条，每条3到320字"]}。explode 为分离毫米向量，每轴±68，背甲Z小于−4，注意与板上背面元件向−16mm运动同侧，标签应分离到比背壳更远处。单层不超过48MiB、110万三角面。先交一帧核心构件 final:false 供实时预览，再提交终态 final:true（须包括背壳和标签）。宿主每四秒取 shell.json 并自动合装，将最近结果写回 fit-check.json。每帧提交先写GLB再写JSON。原件不改，至少送两次高质量实体帧，出现报错时读 fit-check.json 修正。需等最终回执 actual hash 和 ok=true 后再结束。严禁修改或生成回执、启动服务器。'
export async function assemble(ctx: JobContext, env: FitEnvironment) {
  const { site, g, run, brief, frame, proof, manifest } = env
  const { lib, session, event, signal } = ctx
  const check = join(site, 'fit-check.json')
  const started = Date.now()
  // A failed host may leave a complete draft without a successful receipt.
  // Recover only matching drafts. A previous final cannot finish a new turn.
  let resume = false
  try {
    resume = z.object({ ok: z.boolean() }).parse(loadJSON(site, 'fit-check.json')).ok === false
  } catch {}
  let tick: NodeJS.Timeout | undefined,
    last = '',
    latest: Pick<AssemblyRecord, 'step' | 'receipt' | 'report' | 'shell'> | undefined,
    reason = '',
    pending = Promise.resolve()
  async function sample() {
    const path = join(site, 'shell.json')
    if (!fs.existsSync(path)) return
    const carry = fs.statSync(path).mtimeMs < started - 1000
    if (carry && !resume) return
    const raw = z
      .looseObject({ basis: z.string(), hash: z.string(), final: z.boolean() })
      .parse(loadJSON(site, 'shell.json'))
    if (carry && (raw.final !== false || raw.basis !== manifest.basis)) return
    const fingerprint = hash(raw)
    if (last === fingerprint) return
    const skin = loadStatic(site, 'shell.glb', maxBytes)
    if (raw.hash !== sha(skin)) return
    const a = await fitShell(env, skin, raw)
    current(ctx)
    const step = await frame(a.bytes, a.parts, a.report.label)
    need(step.hash === a.receipt.asset, '合装帧字节已变')
    latest = { step, receipt: a.receipt, report: a.report, shell: lib.put(skin) }
    resume = false
    last = fingerprint
    reason = ''
    atomic(
      check,
      JSON.stringify({ ok: true, hash: raw.hash, final: raw.final, step, receipt: a.receipt }, null, 2),
    )
  }
  const monitor = () =>
    (pending = pending.then(sample).catch((error: unknown) => {
      const e = error instanceof Error ? error : new Error(String(error))
      if (!signal.aborted && reason !== e.message) {
        reason = e.message
        event({ type: 'note', text: '合装复测 · ' + reason.slice(0, 380) })
        atomic(check, JSON.stringify({ ok: false, at: now(), reason }))
      }
    }))
  let turn: Awaited<ReturnType<typeof run>>
  try {
    if (resume) await monitor()
    tick = setInterval(monitor, 4000)
    turn = await run(brief + '\n' + task)
  } finally {
    clearInterval(tick)
    await monitor()
  }
  current(ctx)
  need(turn.calls && latest?.report.final && !reason, '需要已测量的最终外观与整条装配 ' + reason)
  const final = loadJSON(site, 'shell.json')
  const script = loadStatic(site, 'build.ts')
  need(
    script.length > 100 &&
      hash(final) === last &&
      latest.shell === sha(loadStatic(site, 'shell.glb', maxBytes)),
    '最终外观未重放或收据发生变化',
  )
  const entry = {
    ...latest,
    at: now(),
    session,
    survey: proof,
    basis: manifest.basis,
    script: lib.put(script),
  }
  const stamp = hash(entry)
  lib.cache(address(g, 'assembly'), { ...entry, proof: stamp })
  return {
    ok: true,
    issues: [],
    message: turn.message,
    metrics: { ...latest.receipt, proof: stamp, partial: true, seq: latest.step.seq },
  }
}
