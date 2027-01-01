import type { HardwareProduct } from '@partscope/fit/types'
type RenewalProduct = Pick<HardwareProduct, 'name' | 'id' | 'url' | 'brand' | 'type'> & {
  drive?: { form: string; sample?: string }
  release?: { type: string }
  evidence?: [string, string, string?][]
}
// The old viewer is useful for finding sources and reproducing a defect.
// It is never primary evidence for the replacement geometry.
import type { Library } from '../library.ts'
import { Foreman } from './controller.ts'
import { need, now, uid } from '../util.ts'

export function scopeFor(p: RenewalProduct) {
  const s = p.drive
  const edsff = /^E[13]\.[SL]$/.test(s?.form || '')
  const optane = /^U\.2$/.test(s?.form || '') && /optane/i.test(p.name)
  const priority = edsff ? 1 : optane ? 2 : p.type === 0 ? 3 : s?.form === 'U.2' ? 3 : 4
  const goal =
    p.type === 0
      ? '主板重建。复查装甲分件、安装孔、接口脚位、背板、I/O 挡板、插槽和网卡竖装。配套 BoardUX 和手册框图核对 CPU、各芯片组、网卡、各插槽、MUX、USB 及内存通道，先特写再由按钮进入走线。'
      : edsff
        ? '优先返工 EDSFF ' +
          s?.form +
          '。先核对同容量、厚度与外形图、SFF-TA-1002 接口宽度选项与键位、端部露板及倒角、导轨、锁扣、螺孔和散热结构，切勿将 U.2 接口或其他 EDSFF 规格外壳缩放代用。'
        : s?.form === 'U.2'
          ? (optane ? '用户指出傲腾 U.2 旧模型有错误。专项复核。' : '') +
            '按本料号重新对照 SFF-8639 插接端的朝向、键位、舌片、触点面、端部让位和孔中心，侧壁、背面、上下壳、鳍片和拆装方向。' +
            (optane
              ? '核查 3D XPoint 封装、控制器及 PCB 版本，严禁用 NAND 模型顶替或混用 905P、P5800X、P5801X。'
              : '')
          : s?.form === 'SATA'
            ? '返工 2.5 英寸 SATA。核查 7+15 分段与 L 形防呆键、侧孔/底孔与 PCB 长度、螺丝、上下壳，区分不同批次。'
            : '重核 M.2 卡边尺寸、缺口、双面镀金触点、板厚、固定槽和贴纸，按拆解定位主控、缓存、NAND 或 XPoint，按样本分别核版。'
  const tools =
    '原版仅作找错线索。依原厂和同版拆解重新取证、校规格、配准和标注，实物外观和内部的证据分别核验。先查公共库、预览并锁件，再组装。图像不可见项列待补证，不能据旧模型或别款强推。'
  const links = [p.url, ...(p.evidence || []).map((x) => x[1])].filter(
    (v): v is string => typeof v === 'string' && v.startsWith('https://') && v.length <= 560,
  )
  return { priority, form: s?.form || 'board', goal, tools, links: [...new Set(links)].slice(0, 7) }
}

export function renewals(lib: Library, catalog: RenewalProduct[]) {
  const f = new Foreman(lib, { supervisor: true })
  const records: (ReturnType<typeof scopeFor> & {
    id: string
    label: string
    rev: number
    digest: string
  })[] = []
  const inputs = catalog.filter((p) => [0, 4].includes(p.type) && !p.release)
  for (const p of inputs) {
    if (!lib.head(p.id)) continue
    const { doc, rev, digest } = lib.read(p.id)
    if (doc.sandbox || doc.optics || doc.factory || doc.approval || doc.model?.panel || doc.model?.cell)
      continue
    const { priority, form, goal, tools, links } = scopeFor(p)
    const label = [p.brand, p.name, doc.identity.sku, p.drive?.sample].filter(Boolean).join(' · ')
    records.push({ id: p.id, form, priority, label, goal, tools, links, rev, digest })
  }
  return records
    .sort((a, b) => a.priority - b.priority)
    .map((r) => {
      const task = f.store.forProject(r.id)
      if (task && f.store.load(task).state !== 'cancelled') return { ...r, key: task, reused: true }
      const order = f.submit({
        id: r.id,
        query: r.label,
        source: 'renewal',
        prepare(order) {
          need(order.id === r.id && order.rev === r.rev, '旧版已更新，请重新扫描')
          order.renewal = {
            priority: r.priority,
            form: r.form,
            revision: r.rev,
            baseline: r.digest,
            goal: r.goal,
            tools: r.tools,
            links: r.links,
          }
          order.url ||= r.links[0]
          order.description = r.goal
          const brief = r.goal + r.tools + ' 候选网址仅作检索线索 ' + r.links.join(' ')
          order.feedback.push({
            id: uid('brief'),
            by: 'supervisor',
            role: 'model',
            at: now(),
            rev: r.rev,
            note: brief,
          })
          for (const role of [
            'official',
            'teardown',
            'boardview',
            'facts',
            'register',
            'annotate',
            'stock',
            'model',
            'inspection',
            'visual',
          ]) {
            const t = order.tasks[role]
            if (t?.state === 'queued') t.feedback = brief
          }
        },
      })
      if (order.reused) return { ...r, key: order.key, reused: true }
      f.store.log(order, '', 'renewal', r.goal, { baseline: r.digest, priority: r.priority })
      return { ...r, key: order.key }
    })
}
