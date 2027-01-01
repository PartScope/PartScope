import type { GeometryJob } from './types.ts'
import type { JobContext } from '../types.ts'
import { inputs, geometryInstructions } from './contract.ts'
export { geometryInstructions }
const palette: Record<string, (keyof typeof inputs)[]> = {
  annotate: [
    'geometry_scan',
    'geometry_project',
    'geometry_sites',
    'geometry_reconcile',
    'geometry_annotate',
  ],
  stock: ['geometry_candidates', 'geometry_lock'],
  model: ['geometry_surface', 'geometry_define', 'geometry_push', 'geometry_commit', 'geometry_profile'],
}
export const labels = {
  geometry_state:
    '读取当前工单，获取 stamp、配准照片尺寸、BOM、禁区、本工序缺件和按实体分组的进度。recipe=true 可查看已存分件。',
  geometry_photo: '裁切已登记原片。返回图像及坐标换算，后续提交使用未缩放的原始像素。',
  geometry_scan: '从配准图像提取单阈值连通域与毫米候选，不写入清单，不判断是否实装。',
  geometry_project: '按同一张原片的单应矩阵把原图矩形投影到正面产品坐标 mm。',
  geometry_sites: '将已配准的同版位号映射到实拍图片。crop 是复核建议框，不是实物尺寸。默认列出待核实位号。',
  geometry_reconcile:
    '按独立照片框核实空焊、只有焊盘或已对应机械孔的位号。仅登记明确证据，clear 撤回，不生成零件。',
  geometry_annotate: '按 id 更新实拍框、BOM 和禁区。保留未指定的项目。写入前检查前置条件、照片配准和占位。',
  geometry_candidates: '按当前零件和点位图查找公库候选，核对尺寸、方向与引脚，不能仅按外观绑定。',
  geometry_lock: '核实后锁定公共件精确版本与朝向，或记录必须按实物自制的非标件及依据。',
  geometry_surface:
    '只读量测已锁定底件的真实局部表面。传入一组原始局部 XY 毫米坐标，返回上下表面深度、法向与可平贴的字层中心。不会推送预览。',
  geometry_define: '仅写入经核对的局部截面或实体组，增量保存，不发布预览。每一组有独立 owner 和毫米坐标。',
  geometry_push: '从当前已完成的组和装配锁生成新 GLB，复测并推送工坊草稿。ids 可选局部复核。',
  geometry_profile:
    '仅主板。生成 BoardUX 模板，分批保存有证据的拓扑、MUX、镜头和路径。template 按 fields 可分组读取，stage 暂存，check 复测，commit 检入已核对过的版本。',
  geometry_commit: '仅检入已完整预览且未变动的实物装配。重建、复核 GLB 和孔位，写入工单供独立复核，不签核。',
}
export function geometryTools(ctx: JobContext) {
  if (!Object.hasOwn(palette, ctx.role)) return
  for (const name of ['geometry_state', 'geometry_photo', ...palette[ctx.role]!] as const) {
    const schema = inputs[name]
    ctx.tool(name, labels[name], schema, async (raw) => {
      ctx.signal?.throwIfAborted()
      const { dispatch } = await import('./operations.ts')
      return dispatch(ctx, ...([name, schema.parse(raw)] as GeometryJob))
    })
  }
}
export { geometryResult } from './state.ts'
