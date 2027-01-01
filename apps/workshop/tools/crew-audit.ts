import type { StageRecord } from '../engine/crew/checkpoint.ts'
import { z } from 'zod'
import { at as element } from '../engine/coordinates.ts'
const event = z.object({
  seq: z.number(),
  at: z.string(),
  role: z.string(),
  kind: z.string(),
  note: z.string(),
  detail: z.string(),
})
const details = z.object({ fixes: z.array(z.unknown()).optional() })
function counts(rows: StageRecord['pending']) {
  const totals = new Map<string, number>()
  for (const { from } of rows) totals.set(from, (totals.get(from) || 0) + 1)
  return [...totals]
}
// Read-only retrospective: report on a fixed interval and link the actual
// exported immutable versions. Never run a worker or mutate workflow state.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import { atomic, sha, need } from '../engine/util.ts'
import { summarizeHistory, limits } from '../engine/crew/history.ts'

const [directory, until, ...ids] = process.argv.slice(2)
need(
  directory && until && ids.length && Number.isFinite(Date.parse(until)),
  '需指定已导出目录、历史截止时间和工单号',
)
const dir = resolve(directory),
  end = new Date(until).toISOString()
const db = new DatabaseSync(
  join(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop', 'workshop.sqlite'),
  { readOnly: true },
)
const esc = (v: unknown) =>
  String(v ?? '').replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c,
  )
const time = (date: string) => new Date(Date.parse(date) + 8 * 3600000).toISOString().slice(11, 23)
const at = (date: string) =>
  new Date(Date.parse(date) + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ')
const text = (s: string) => Buffer.from(s)
const output = (file: string, data: Uint8Array) => atomic(join(dir, file), data)
const read = (s: string) => readFileSync(join(dir, s))
const names = {
  pro6000: 'RTX PRO 6000',
  noctua4080: 'RTX 4080 Noctua',
  'edition-20': 'X870E EDITION 20',
  'tachyon-ice': 'Z890 TACHYON DUO X ICE',
  'royal-gold': 'Trident Z5 Royal 金色',
}
function known(id: string): id is keyof typeof names {
  return Object.hasOwn(names, id)
}
const packed: Record<string, Uint8Array> = {},
  eventLines: (number | string)[][] = [
    ['北京时间', '工单', '序号', '工位', '原始事件', '统计口径', '同批退回条数'],
  ]
function collect(id: string) {
  need(known(id), '未知工单')
  const file = id + '-stage.zip',
    bytes = read(file),
    files = unzipSync(bytes)
  const checks = files['checksums.sha256'],
    record = files['record.json']
  need(checks && record, 'Missing stage manifest ' + id)
  for (const line of Buffer.from(checks).toString().trim().split('\n')) {
    const [digest, name] = line.split('  ')
    need(name && files[name] && sha(files[name]) === digest, '阶段文件不完整 ' + id)
  }
  const r: StageRecord = JSON.parse(Buffer.from(record).toString('utf8'))
  need(r.id === id && r.provisional && r.asset, '交付身份或模型不匹配')
  for (const [k, v] of Object.entries(files)) {
    need(/^[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/.test(k), '无效交付文件名')
    packed[id + '/' + k] = v
  }
  const rows = db
    .prepare(
      "SELECT seq,at,role,kind,note,CASE WHEN kind='rework' THEN detail ELSE '{}' END detail FROM crew_events WHERE job=? AND at<? ORDER BY seq",
    )
    .all(r.job, end)
    .map((row) => event.parse(row))
  need(rows.length, '历史区间内无工单')
  const h = summarizeHistory(rows),
    by = (k: string) => rows.filter((e) => e.kind === k)
  for (const e of rows) {
    const category = {
      rework: '跨工序退回',
      retry: '同工序重试',
      restore: '恢复或交接',
      blocked: '转为待处理',
      advance: '正常进阶',
      start: '工序启动',
      transfer: '受控交接',
    }[e.kind]
    if (category)
      eventLines.push([
        at(e.at) + '.' + e.at.slice(20, 23),
        names[id],
        e.seq,
        e.role || '工作流',
        e.kind,
        e.kind === 'retry' && /准备重试\s*·\s*继续 /.test(e.note) ? '正常进阶' : category,
        details.parse(JSON.parse(e.detail)).fixes?.length ?? '',
      ])
  }
  const burst = by('restore').filter(
    (e) => e.at <= h.restoreBurstAt && Date.parse(h.restoreBurstAt) - Date.parse(e.at) <= 60000,
  )
  const count = (s: string) => by('rework').filter((e) => e.note.includes(s)).length
  return {
    id,
    file,
    h,
    r: { ...r, asset: r.asset },
    bytes: bytes.length,
    digest: sha(bytes),
    since: element(rows, 0).at,
    raw: by('retry').length,
    modules: by('retry').filter((e) => /requested module|does not provide|工具版本/.test(e.note)).length,
    pkg:
      Buffer.from(files['references.csv'] || [])
        .toString()
        .trim()
        .split('\r\n').length - 1,
    blocked: by('blocked').length,
    pcie: count('缺少配准实物中心 pcie-adapter'),
    holes: count('H6、H7'),
    burst,
  }
}
const products = ids.map(collect)
db.close()
const sum = (fn: (p: ReturnType<typeof collect>) => number) => products.reduce((n, p) => n + fn(p), 0),
  n = (k: 'starts' | 'advances' | 'retries' | 'returns' | 'restores') => sum((p) => p.h[k])
const first = element(products.map((p) => p.since).sort(), 0),
  quiet = element(
    products.slice().sort((a, b) => b.h.quiet.maxMs - a.h.quiet.maxMs),
    0,
  )
const peak = element(
    products.slice().sort((a, b) => b.burst.length - a.burst.length),
    0,
  ),
  burst = peak.burst
const start = burst[0],
  last = burst.at(-1)
const csv = text(
  '\ufeff' +
    eventLines
      .map((line) => line.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(','))
      .join('\r\n') +
    '\r\n',
)
const metric = (label: string, value: number | string, detail: string) =>
  '<div class="metric"><strong>' +
  value +
  '</strong><span>' +
  label +
  '</span><small>' +
  detail +
  '</small></div>'
const fmtMB = (x: number) => (x / 1048576).toFixed(1) + ' MiB'
const stats = products.map((p) => [
  names[p.id],
  p.h.starts,
  p.raw,
  p.h.advances,
  p.h.retries,
  p.h.returns,
  p.h.restores,
  p.blocked,
  (p.h.quiet.maxMs / 1000).toFixed(1) + ' 秒',
])
const headers = [
  '产品',
  '工序启动',
  '原记重试',
  '正常进阶',
  '实际重试',
  '跨工序退回',
  '恢复或交接',
  '待处理事件',
  '最长间隔',
]
const showRow = (row: (string | number)[], tag = 'td') =>
  '<tr>' +
  row.map((v, i) => '<' + tag + ' data-title="' + headers[i] + '">' + esc(v) + '</' + tag + '>').join('') +
  '</tr>'
const summary = [
  '合计',
  n('starts'),
  sum((p) => p.raw),
  n('advances'),
  n('retries'),
  n('returns'),
  n('restores'),
  sum((p) => p.blocked),
  '—',
]
const rules = [
  [
    '01',
    '交接给一个装配负责人',
    '汇总同轮全部退回、零件编号、工位结论和用户反馈。预检可分页查完，并把同一帧的几何排查一起交给建模 Agent。独立检验保留。',
  ],
  [
    '02',
    '限制重试，保留已有成果',
    '同一问题连续出现 ' +
      limits.repeat +
      ' 轮便停止重派。每次自动执行最多 ' +
      limits.returns +
      ' 轮跨工序退回、累计 ' +
      limits.starts +
      ' 次工序启动。任一上限触发时保存当前成果。重复缺证与新几何问题并存时，最多追加一轮可独立验证的几何收尾，仍受总轮次限制。',
  ],
  [
    '03',
    '处理无响应与空转',
    '连续 ' +
      limits.idleMs / 60000 +
      ' 分钟无有效响应或单工序执行满 ' +
      limits.turnMs / 60000 +
      ' 分钟时回收执行权，超时最多重试一次。连续 ' +
      limits.recoveries +
      ' 次中断恢复、依赖无路可走时也会停派。只承担部分工序的进程保存现场并让出队列。接手时核对所有权和版本。',
  ],
  [
    '04',
    '按证据变化决定是否重做',
    '只修正坐标说明时，重新核对正背面原图和两版交互绑定，原始 GLB、BOM、公共件及交互内容须一致。复检员须独立复测，分别记录每个部件。无法确认的实际尺寸继续保留。',
  ],
  [
    '05',
    '单独存档与正式验收',
    '证据、可用模型与失败现场均可独立保存。可打开旧版本并导出原始 GLB。早期还没有合格三维文件时保留资料、参考图与待查项，证据不足的部分不推造、不自动签核。',
  ],
]

const context = {
  pro6000:
    '第 4 轮退回后自动收尾。供电件实拍框与模型中心相差 0.658 mm，H13、H14 通规受阻，PCIe 子板等分件仍需定位依据。',
  noctua4080:
    '人工监督时停下旧循环。5 轮出现相同的 1.665 mm 中心差，需先统一板身与金手指的取值范围，再判断 PCB 是否错位。',
  'royal-gold': '金色外观采用金色实物依据，内部只借用已授权的银色裸板可见布局。同批金色内部仍需证实。',
  'edition-20':
    '补图后装配没有实质变化，保留原检入版。I/O 高盖、护条与天线的伸出量还缺实物尺度，不能用板面投影代替装配实长。',
  'tachyon-ice':
    '独立 I/O 挡板的折边、窗口和就位状态缺同款实拍或原厂尺寸图。0.240 mm 来自模型，实物厚度尚未确认。',
}
const ice = products.find((p) => p.id === 'tachyon-ice')
const finishedIce =
  ice?.r.asset.hash === '7d3d2eac7a2c3d88149aa7464e97905c3cc967e1db0c85243bd1811ed675f801' &&
  !ice.r.pending.some(
    (q) => ['WIFI_CAN', 'BAT', 'ATX24', 'U3_10G_LAN1', 'TBT_40G'].includes(q.part) && q.from === '改后待复测',
  )
if (
  finishedIce &&
  ['EPS2', 'PCB', 'M2B_CPU_REAR', 'SYS_FAN3'].every((part) => ice.r.pending.some((v) => v.part === part))
) {
  context['tachyon-ice'] =
    '优先核对 SYS_FAN3，背照配准与模型轴线相差约 6.7 mm。独立挡板缺就位实证，双 EPS、后窗及 M.2 固定位等背面细节还需补齐。'
}
const outcome = finishedIce
  ? '<section class="notes"><p><strong>实际收尾记录　·　Z890</strong>　模型由 r162 的 138 个分件更新到 r163 的 142 个分件。独立检验复测了天线罩、电池座、24 针供电和后窗两组接口区域的 11 个特征点。24 针座两列焊尾各 12 枚，分体端两处缝宽均为 0.312 mm。以上均为模型测值。</p>' +
    (ice.r.pending.some((q) => q.part === 'SYS_FAN3' && q.message.includes('209.347'))
      ? '<p><strong>下一轮优先核对　·　SYS_FAN3</strong>　同款背照 CA18 的四个焊端配准到 X 约 216.08 mm。r163 的座、针脚及板孔在 X 209.347 mm，差约 6.7 mm。请按手册第 4 页、正面图和背照交叉定位。查看模型时在“待复核”中搜索 SYS_FAN3 并点“定位部件”。</p>'
      : '') +
    '<p><strong>有分歧的检查</strong>　旧脚本要求 M.2 盖下留空。建模工位在新旧模型上对照了同样的 24 条测线，均命中已有导热片及保护膜。分层检查另测 72 条。保留这项方法差异，不以其替代实物证据或独立验收。</p></section>'
  : ''
const style = readFileSync(new URL('./crew-audit.css', import.meta.url), 'utf8')
function index(offline: boolean) {
  const rows = products
    .map(({ id, r, file, pkg, bytes }) => {
      const url = offline ? id + '/index.html' : file
      return (
        '<article class="product"><div class="slot"><span class="badge">' +
        esc(r.scope) +
        '</span><code>r' +
        r.asset.rev +
        (r.asset.seq ? ' · 帧 ' + r.asset.seq : '') +
        (r.asset.rev !== r.rev ? ' / 资料 r' + r.rev : '') +
        '</code></div><h3>' +
        esc(names[id]) +
        '</h3><div class="sub">' +
        r.asset.components.length +
        ' 个分件　' +
        r.facts.length +
        ' 项规格　' +
        r.sources.length +
        ' 份资料　' +
        pkg +
        ' 张参考预览</div>' +
        '<p>' +
        esc(context[id]) +
        '</p><details><summary>待复核记录 ' +
        r.pending.length +
        ' 条</summary><p>' +
        counts(r.pending)
          .map(([k, v]) => esc(k) + ' ' + v + ' 条')
          .join('<br>') +
        '</p><small>保存于 ' +
        at(r.at) +
        '<br>模型 SHA-256</small><code class="digest">' +
        r.asset.hash +
        '</code></details>' +
        '<div class="cta"><a class="open" ' +
        (offline ? '' : 'download') +
        ' href="' +
        url +
        '">' +
        (offline ? '打开离线模型' : '下载阶段包 · ' + fmtMB(bytes)) +
        ' <b>↗</b></a><a class="secondary" href="http://127.0.0.1:5193/#workshop/crew/' +
        r.job +
        '">工坊工单 ↗</a></div></article>'
      )
    })
    .join('')
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PartScope · 工坊复盘与阶段交付</title><style>' +
    style +
    '</style></head>' +
    '<body><header><div><a href="#top" class="brand"><i></i>PartScope <span>工坊</span></a><nav><a href="#packages">交付</a><a href="#history">历史</a><a href="#changes">改动</a></nav></div></header>' +
    '<main id="top"><section class="intro"><small>工单复盘　/　' +
    products.length +
    ' 款硬件</small><h1>阶段交付与返工复盘</h1>' +
    '<p>五单都保存了可查看的三维版本，仍待人工复核。历史中最集中的停滞出现在工位交接和重复返工。取证、建模与验收的待办分别保留在对应版本里。</p>' +
    '<div class="period">历史统计区间（北京时间）　<wbr>' +
    at(first) +
    ' 至 ' +
    time(end).slice(0, 8) +
    '</div></section>' +
    '<section class="metrics">' +
    metric(
      '同工序实际重试',
      n('retries'),
      '已从 ' + sum((p) => p.raw) + ' 条重试中拆出 ' + n('advances') + ' 次正常进阶',
    ) +
    metric('跨工序退回', n('returns'), '一轮可包含多项修正') +
    metric('一分钟内最高交接次数', burst.length, esc(names[peak.id])) +
    metric(
      '运行中最长事件间隔',
      (quiet.h.quiet.maxMs / 1000).toFixed(0) + ' <em>秒</em>',
      '未计入人工暂停及换岗时间',
    ) +
    '</section>' +
    '<section id="packages"><div class="section-heading"><h2>已保存的阶段版本</h2><span>未签核</span></div><p class="introline">' +
    (offline
      ? '点击卡片下方按钮直接打开。每份模型均可离线旋转、缩放、切换视角、查看实拍参考与另存 GLB。'
      : '解压单品包并打开 index.html。保留网页与单品压缩包在同一目录即可使用相对下载链接。') +
    ' 工坊工单链接需要本机服务运行。分件、待复核和资料数量均按各版保存时计算。</p><div class="cards">' +
    rows +
    '<article class="guide"><small>复核建议</small><h3>先从实物对照开始</h3><ol><li>打开模型后，在概览中选择“对照存档照片”。</li><li>在“待复核”里筛选部位。能匹配到当前模型的记录可点“定位部件”，切换单件特写与装配位置。多条记录可能指向同一件。</li><li>要把问题交给 Agent，在工坊工单中发送部件编号、观察角度和截图。</li></ol></article></div>' +
    outcome +
    '</section>' +
    '<section id="history"><div class="section-heading"><h2>历史记录</h2><a class="secondary" href="PartScope-Workflow-Events.csv" download>明细 CSV ↓</a></div>' +
    '<p class="introline">统计窗口固定在本次改造前的五单记录。阶段包的保存时间晚于统计截止时间，包内累计值可能更高。</p>' +
    '<div class="tablewrap"><table><thead>' +
    showRow(headers, 'th') +
    '</thead><tbody>' +
    stats.map((row) => showRow(row)).join('') +
    '</tbody><tfoot>' +
    showRow(summary) +
    '</tfoot></table></div>' +
    '<div class="notes">' +
    (start && last
      ? '<p><strong>密集交接</strong>　' +
        time(start.at) +
        ' 至 ' +
        time(last.at) +
        '，' +
        esc(names[peak.id]) +
        ' 在 ' +
        ((Date.parse(last.at) - Date.parse(start.at)) / 1000).toFixed(3) +
        ' 秒内记录 ' +
        burst.length +
        ' 次恢复或交接。该数量只反映调度事件。</p>'
      : '') +
    '<p><strong>重复返工</strong>　PRO 6000 有 ' +
    sum((p) => p.pcie) +
    ' 轮退回首项指向 PCIe 子板缺定位。4080 有 ' +
    sum((p) => p.holes) +
    ' 轮首项指向 H6、H7。另有 ' +
    sum((p) => p.modules) +
    ' 次同工序重试指向模块或工具版本错误。</p>' +
    '<p><strong>静默测量</strong>　按同一工位从启动到结束的相邻日志估算。暂停、恢复、反馈改派、工单结束会中断计时。最长间隔 ' +
    (quiet.h.quiet.maxMs / 1000).toFixed(3) +
    ' 秒，达到 ' +
    limits.idleMs / 60000 +
    ' 分钟的间隔 ' +
    sum((p) => p.h.quiet.exceeded) +
    ' 次。日志有活动也可能没有产出，未结束的尾段不外推。</p>' +
    '<p><strong>统计范围</strong>　启动含旧版记录的启动请求。正常进阶按旧版“继续下一阶段”事件重分类。待处理是事件数，可能出现于同一工单多次。恢复和跨工序退回单独统计。改动后的耗时没有同等条件的完整对照组。</p></div></section>' +
    '<section id="changes"><h2>现在的处理规则</h2><div class="rules">' +
    rules
      .map(([k, name, body]) => '<div><code>' + k + '</code><h3>' + name + '</h3><p>' + body + '</p></div>')
      .join('') +
    '</div></section>' +
    '<footer><b>PartScope</b><span>阶段成果仅用于复核，未放行发布。</span><a href="#top">回到顶部 ↑</a></footer></main></body></html>'
  )
}
const standalone = 'PartScope-Workflow-Audit.html'
output(standalone, text(index(false)))
output('PartScope-Workflow-Events.csv', csv)
packed['index.html'] = text(index(true))
packed['PartScope-Workflow-Events.csv'] = csv
packed['checksums.sha256'] = text(
  Object.entries(packed)
    .map(([name, v]) => sha(v) + '  ' + name)
    .join('\n') + '\n',
)
const combined = zipSync(packed, { level: 2 })
output('PartScope-5-stages.zip', combined)
output(
  'PartScope-checksums.sha256',
  text(
    products
      .map((p) => p.digest + '  ' + p.file)
      .concat([
        sha(combined) + '  PartScope-5-stages.zip',
        sha(read(standalone)) + '  ' + standalone,
        sha(csv) + '  PartScope-Workflow-Events.csv',
      ])
      .join('\n') + '\n',
  ),
)
console.log(summary, fmtMB(combined.length), sha(combined))
