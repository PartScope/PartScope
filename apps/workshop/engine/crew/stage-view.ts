import type { StageRecord } from './checkpoint.ts'
export type Pictures = Awaited<ReturnType<typeof import('./stage-pictures.ts').referencePictures>>
export interface StageWork {
  scope: 'partscope.stage/1'
  data: StageRecord
  pictures: Pictures
  path: string | null
}
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { root, need } from '../util.ts'
import { zipSync } from 'fflate'

const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
const scriptSafe = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c')
export const player = () => readFileSync(join(root, 'reader/player.js'), 'utf8')
const css = () => readFileSync(join(root, 'reader/reader.css'), 'utf8')
const icon =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>'
const line = (k: string, v: string) =>
  '<div class="line"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>'
const text = (v: string) => '<p class="note">' + esc(v) + '</p>'
const search = (id: string, title: string) =>
  '<input id="' +
  id +
  '" type="search" aria-label="' +
  title +
  '" placeholder="' +
  title +
  '"><p class="zero" hidden>没有匹配项</p>'
const fmt = (v: string) => new Date(v).toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' })
const count = (n: number, label: string) => '<div><b>' + esc(n) + '</b>' + esc(label) + '</div>'
const directions: Record<string, string> = {
  front: '正面',
  back: '背面',
  bare: '裸板',
  angle: '斜视',
  side: '侧面',
  detail: '局部',
}
function gallery(pictures: Pictures, model: boolean) {
  if (!pictures.length) return ''
  const tabs = pictures
    .map(
      (p, i) =>
        '<button type="button" data-photo="' +
        i +
        '" aria-pressed="' +
        !i +
        '">' +
        esc(directions[p.view] || '参考图') +
        '</button>',
    )
    .join('')
  const figures = pictures
    .map(
      (p, i) =>
        '<figure ' +
        (i ? 'hidden' : '') +
        ' data-pic="' +
        i +
        '"><img alt="' +
        esc(p.label) +
        '" src="data:image/webp;base64,' +
        p.image +
        '"><figcaption><strong>' +
        esc(p.label) +
        '</strong><span>' +
        esc(p.id) +
        (p.aligned ? '　·　有配准记录' : '　·　仅作参考') +
        '</span></figcaption></figure>',
    )
    .join('')
  return (
    '<div class="proof-photos" ' +
    (model ? 'hidden' : '') +
    '><div class="photo-tools">' +
    tabs +
    (model ? '<button id="return-model">返回模型</button>' : '') +
    '</div>' +
    figures +
    '</div>'
  )
}
function body(r: StageRecord, token: string, offline: boolean, pictures: Pictures = []) {
  const a = r.asset,
    h = r.history,
    base = '/api/crew/' + encodeURIComponent(r.job) + '/',
    q = '?token=' + encodeURIComponent(token || '')
  const inventory = (a?.components || [])
    .map(
      (part, i) =>
        '<button class="part" type="button" data-item="' +
        i +
        '" disabled aria-pressed="false"><strong>' +
        esc(part.label || part.id) +
        '</strong><span>' +
        esc(part.id) +
        ' · ' +
        esc(
          (
            { inferred: '含推定', observed: '实拍可见', verified: '已核实', unknown: '待确认' } as Record<
              string,
              string
            >
          )[part.level || ''] ||
            part.level ||
            '待核',
        ) +
        '</span></button>',
    )
    .join('')
  const pending = r.pending
    .map(
      (v, i) =>
        '<article class="finding" data-index="' +
        i +
        '"><b>' +
        String(i + 1).padStart(2, '0') +
        '　' +
        esc(v.phase) +
        (v.part ? ' · ' + esc(v.part) : '') +
        ' <span> / ' +
        esc(v.from) +
        '</span></b><p>' +
        esc(v.message) +
        '</p></article>',
    )
    .join('')
  const stages = r.stages
    .map((t) =>
      line(
        t.label,
        (
          { done: '已完成', blocked: '待处理', running: '进行中', queued: '排队中' } as Record<string, string>
        )[t.state] || t.state,
      ),
    )
    .join('')
  const facts = r.facts
    .map(
      (f) =>
        '<article class="fact"><strong>' +
        esc(f.field) +
        '</strong>' +
        esc(f.value) +
        '<div class="meta">' +
        esc(f.source) +
        ' ' +
        (f.page ? ' · 第 ' + esc(f.page) + ' 页' : '') +
        '</div></article>',
    )
    .join('')
  const sources = r.sources
    .map(
      (v, i) =>
        '<article class="source"><b>' +
        String(i + 1).padStart(2, '0') +
        '　' +
        esc(v.role) +
        ' <span>' +
        esc(v.view) +
        ' ' +
        (v.width ? v.width + ' × ' + v.height : '') +
        '</span></b><p>' +
        esc(v.label) +
        '</p><div class="meta">' +
        esc(v.id) +
        '</div>' +
        (/^https?:\/\//i.test(v.url)
          ? '<a href="' + esc(v.url) + '" rel="noopener noreferrer" target="_blank">查看原始出处 ↗</a>'
          : '') +
        '</article>',
    )
    .join('')
  const repeated = h.repeated.map((v) => text(v.count + ' 次 · ' + v.label)).join('')
  const refs = gallery(pictures, !!a)
  const photoButton =
    a && refs
      ? '<button class="jump" data-gallery>对照存档照片 · ' + pictures.length + ' <span>↗</span></button>'
      : ''
  const m = r.mechanical
  const mechanical =
    m && !m.unavailable
      ? '<details><summary>当前帧的几何排查</summary>' +
        line('孔位 / 通规待查', (m.bores ?? '未测') + ' / ' + m.failedPassages) +
        line('相交候选', m.interferencePairs + ' 对') +
        line('旋转部件', m.rotors + ' 组') +
        line('已定位公共件 / 总数', (m.linked ?? '未测') + ' / ' + m.stock) +
        text('补充测量用于排查。本轮未完成的检入、复测和签核仍须独立进行。') +
        '</details>'
      : ''
  const scene = a
    ? '<div id="scene" data-file="' +
      (offline ? '' : base + 'stage-model' + q) +
      '"><span id="state" role="status">正在加载模型…</span>' +
      '<div id="views" class="glass" hidden>' +
      [
        ['angle', '透视'],
        ['front', '正面'],
        ['back', '背面'],
        ['side', '侧面'],
      ]
        .map(([id, name]) => '<button data-pose="' + id + '">' + name + '</button>')
        .join('') +
      '</div>' +
      '<div id="focus" hidden><b></b><button id="isolate" type="button" aria-pressed="true">看装配位置</button><button type="button" id="unfocus" aria-label="退出部件特写">×</button></div>' +
      '<div id="zoom" class="glass" hidden><button aria-label="放大" data-scale=".8">+</button><button aria-label="缩小" data-scale="1.25">−</button><button aria-label="复位" id="reset">↻</button></div>' +
      '<div class="stamp"><span>待复核</span><span>模型 r' +
      a.rev +
      (a.seq ? ' · 帧 ' + a.seq : '') +
      '</span><span>' +
      a.components.length +
      ' 个分件</span></div></div>' +
      '<footer><span>左键旋转　右键平移　滚轮缩放</span><code>GLB　' +
      (a.bytes / 1048576).toFixed(1) +
      ' MiB　/　r' +
      a.rev +
      '</code></footer>'
    : '<div id="scene"><div id="state"><h2>尚无可验证的三维模型</h2>' +
      text(r.reason) +
      text('现有取证、已核对规格和待处理项已保留。') +
      '</div></div>'
  const nd = !!r.id
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    esc(r.name) +
    ' · PartScope 阶段交付</title><style>' +
    css() +
    '</style></head><body>' +
    '<header><div><small><em></em>PartScope　/　阶段交付 <span>· ' +
    esc([r.level, r.scope].filter(Boolean).join(' · ')) +
    '</span></small><h1>' +
    esc(r.name) +
    '</h1></div><nav>' +
    '<button id="json">' +
    icon +
    '记录</button>' +
    (a ? '<button id="save" disabled>' + icon + '模型 GLB</button>' : '') +
    (!offline
      ? '<a class="action primary" download href="' + base + 'stage-pack' + q + '">' + icon + '离线包</a>'
      : '') +
    '</nav></header>' +
    '<main><section id="product">' +
    scene +
    refs +
    '</section><aside><nav role="tablist" aria-label="交付资料">' +
    [
      ['overview', '概览'],
      ...(inventory ? [['parts', '分件']] : []),
      ['pending', '待复核'],
      ['facts', '规格'],
      ['sources', '出处'],
    ]
      .map(
        ([id, title], i) =>
          '<button role="tab" aria-selected="' +
          !i +
          '" tabindex="' +
          (i ? -1 : 0) +
          '" data-section="' +
          id +
          '">' +
          title +
          '</button>',
      )
      .join('') +
    '</nav><div id="scroll">' +
    '<section data-panel="overview"><h2>本次交付范围</h2><div class="warn">' +
    esc(r.limitations[0]) +
    '</div>' +
    (a ? text(a.label) : '') +
    r.limitations
      .slice(1, 2)
      .map((v) => text(v.replace(/(?:资产\s*)?[a-f0-9]{32,64}/gi, '').replace(/，。/g, '。')))
      .join('') +
    (r.limitations.length > 2
      ? '<details><summary>测量边界与其余 ' +
        (r.limitations.length - 2) +
        ' 条说明</summary>' +
        r.limitations.slice(2).map(text).join('') +
        '</details>'
      : '') +
    '<div class="numbers">' +
    count(r.facts.length, '已核规格') +
    count(r.sources.length, '存档资料') +
    count(r.alignment.length, '配准记录') +
    '</div>' +
    (a ? line('模型版本', 'r' + a.rev) : '') +
    (nd ? line('资料版本', 'r' + r.rev) : '') +
    line('保存时间', fmt(r.at)) +
    '<button class="jump" data-jump="pending">查看待复核项 · ' +
    r.pending.length +
    ' <span>→</span></button>' +
    photoButton +
    mechanical +
    '<h2>工单历史</h2>' +
    (r.workflow === 4
      ? line('当前进度', r.stages.filter((t) => t.state === 'done').length + ' / ' + r.stages.length)
      : line('正常进阶', h.advances + ' 次')) +
    line('历次工序启动', h.starts + ' 次') +
    line('同工序重试', h.retries + ' 次') +
    line('跨工序退回', h.returns + ' 次') +
    line('预览帧记录', h.frames + ' 条') +
    '<p class="meta">' +
    esc(r.reason) +
    '</p>' +
    (repeated ? '<details><summary>重复出现的报告</summary>' + repeated + '</details>' : '') +
    '<details><summary>各工序保存时状态</summary>' +
    stages +
    '</details></section>' +
    (inventory && a
      ? '<section data-panel="parts" hidden><h2>模型分件 · ' +
        a.components.length +
        '</h2>' +
        search('find-part', '搜索名称或编号') +
        '<div class="inventory">' +
        inventory +
        '</div></section>'
      : '') +
    '<section data-panel="pending" hidden><h2>待复核与测量局限</h2>' +
    text('保留原始退回和未确认的测量记录。已修改的部位仍需按当前版本复测。') +
    (pending
      ? search('query', '筛选部位或工序') + pending
      : text('暂无已登记的待办。正式验收仍需独立完成。')) +
    '</section>' +
    '<section data-panel="facts" hidden><h2>已核对规格 · ' +
    r.facts.length +
    '</h2>' +
    (facts ? search('spec', '筛选规格、值或来源编号') + facts : text('暂无核准规格。')) +
    '</section>' +
    '<section data-panel="sources" hidden><h2>资料索引 · ' +
    r.sources.length +
    '</h2>' +
    photoButton +
    text('归档索引保留原始来源。访问外部页面需要联网。') +
    (sources ? search('search', '查找原始资料') + sources : text('尚无归档原件。')) +
    '</section>' +
    '</div></aside></main><script type="application/json" id="record">' +
    scriptSafe(r) +
    '</script>'
  )
}
export function stageView(r: StageRecord, token: string, pictures: Pictures = []) {
  return (
    body(r, token, false, pictures) +
    '<script src="/api/crew/' +
    encodeURIComponent(r.job) +
    '/stage-player"></script></body></html>'
  )
}
const csv = (rows: (string | number | undefined | null)[][]) =>
  Buffer.from(
    '\ufeff' +
      rows
        .map((row) =>
          row
            .map((v) => {
              let s = String(v ?? '')
              if (/^[\s]*[=+@-]/.test(s)) s = "'" + s
              return '"' + s.replaceAll('"', '""') + '"'
            })
            .join(','),
        )
        .join('\r\n') +
      '\r\n',
  )
export function pack(r: StageRecord, raw: Uint8Array | null, pictures: Pictures = []) {
  const bytes = raw && !Buffer.isBuffer(raw) ? Buffer.from(raw) : raw
  need(
    r.provisional && (!r.asset || (bytes && bytes.length >= 12 && bytes.readUInt32LE(0) === 0x46546c67)),
    '阶段模型缺失或 GLB 格式有误',
  )
  const page =
    body(r, '', true, pictures) +
    (r.asset && bytes
      ? '<script type="application/octet-stream" id="binary">' + bytes.toString('base64') + '</script>'
      : '') +
    '<script>' +
    player().replace(/<\/script/gi, '<\\/script') +
    '</script></body></html>'
  const entries: Record<string, Buffer> = {
    'index.html': Buffer.from(page),
    'record.json': Buffer.from(JSON.stringify(r, null, 2)),
    'pending.csv': csv([
      ['处理工序', '部件', '记录来源', '待复核说明'],
      ...r.pending.map((q) => [q.phase, q.part, q.from, q.message]),
    ]),
    'facts.csv': csv([
      ['项目', '数值', '原始来源', '页码'],
      ...r.facts.map((q) => [q.field, q.value, q.source, q.page]),
    ]),
    'sources.csv': csv([
      ['来源编号', '说明', '类型', '网址'],
      ...r.sources.map((q) => [q.id, q.label, q.role, q.url]),
    ]),
    'README.txt': Buffer.from(
      '\ufeffPartScope · ' +
        r.name +
        '\r\n解压后双击 index.html 即可离线查看。' +
        (r.asset ? '文件夹中的 model.glb 可直接用三维软件打开。' : '目前仅保留资料。') +
        '\r\n' +
        r.limitations.join('\r\n') +
        '\r\n',
    ),
    'THREE-LICENSE.txt': readFileSync(new URL('../LICENSE', import.meta.resolve('three'))),
  }
  if (pictures.length)
    entries['references.csv'] = csv([
      ['来源编号', '视图', '说明', '已配准'],
      ...pictures.map((q) => [q.id, q.view, q.label, q.aligned ? '是' : '否']),
    ])
  if (r.asset)
    entries['parts.csv'] = csv([
      ['部件编号', '名称', '分组', '证据等级', '参考'],
      ...r.asset.components.map((q) => [q.id, q.label, q.kind, q.level || '未评级', q.proof]),
    ])
  if (r.asset && bytes) entries['model.glb'] = bytes
  return zipSync(entries, { level: 2 })
}
