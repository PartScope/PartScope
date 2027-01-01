import type { SourceMeta, Source } from './project-types.ts'
import type { Library } from './library.ts'
import { fileURLToPath } from 'node:url'
import { load } from 'cheerio'
import { documentText } from './page-text.ts'
import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import { isIP } from 'node:net'
import { basename, extname, join } from 'node:path'
import sharp from 'sharp'
import { need, requireValue, text, now, round, sha, oneOf, safeURL, Problem, excerpt } from './util.ts'
import { readBoard } from './board.ts'
import { extractBoardPack, packFormat } from './cadpack.ts'
import { policy } from '../rules/contract.ts'

export const formats = ['png', 'webp', 'jpeg', 'avif', 'heif', 'tiff']
const cap = policy.maxSourceMiB * 1024 ** 2
const specFields: Record<string, Record<string, string>> = {
  nvme: {
    mn: '控制器报告型号',
    fr: '固件版本',
    vid: 'PCI 厂商 ID',
    ssvid: '子系统厂商 ID',
    ver: 'NVMe 版本原值',
    tnvmcap: '总容量原值',
    nn: '命名空间数量',
    mdts: 'MDTS 指数',
  },
  spd: {
    'part number': '条型号',
    'module part number': '条型号',
    'module manufacturer': '模组厂商',
    'dram manufacturer': '颗粒厂商',
    'dram components': '颗粒信息',
    'dram part number': '颗粒型号',
    'die density / count': 'Die 容量与数量',
    organization: '组织',
    'module type': '模组类型',
    'density / banks': '密度与 Bank',
    'sdram manufacturer': '颗粒厂商',
    颗粒厂商: '颗粒厂商',
  },
  mp: {
    controller: '主控',
    'controller model': '主控',
    主控: '主控',
    'flash id': '闪存 ID',
    flash: '闪存',
    nand: '闪存',
    firmware: '固件版本',
    固件: '固件版本',
    闪存: '闪存',
    闪存id: '闪存 ID',
  },
}
export function scrubReport(kind: string, bytes: Buffer) {
  oneOf(kind, specFields, '报告类别')
  const labels = requireValue(specFields[kind], '报告类别无效')
  const src = bytes.toString('utf8').replace(/^\uFEFF/, '')
  const fields = new Map<string, string>(),
    conflicts: string[] = []
  function keep(k: string | undefined, v: unknown) {
    const name = String(k)
      .trim()
      .toLowerCase()
      .replace(/[:：]$/, '')
      .trim()
    if (!Object.hasOwn(labels, name) || v == null || typeof v === 'object') return
    const val = String(v).trim(),
      label = labels[name]
    if (!label) return
    if (!val || /serial|序列号|\bS\/?N\b|[\\@]|\r|\n|https?:/i.test(val) || val.length > 130) return
    if (fields.has(label) && fields.get(label) !== val) {
      conflicts.push(label)
      return
    }
    fields.set(label, val)
  }
  if (src.trim().startsWith('{')) for (const [k, v] of Object.entries(JSON.parse(src))) keep(k, v)
  else if (/<tr[ >]/i.test(src)) {
    const $ = load(src)
    $('tr').each((_, el) => {
      const cells = $(el)
        .children('td,th')
        .map((_, c) => $(c).text().trim())
        .get()
      if (cells.length === 2) keep(cells[0], cells[1])
    })
  } else
    for (const line of src.split(/\r?\n/)) {
      const m = line.match(/^\s*([^:：=\t]+)\s*[:：=\t]\s*(.+)$/)
      if (m) keep(m[1], m[2])
    }
  need(fields.size, '报告没有可识别的白名单字段')
  need(!conflicts.length, '同一报告有字段冲突，请核对后重试。' + conflicts.join('、'), 409, 'REPORT_CONFLICT')
  return Object.fromEntries(fields)
}
function rejectRawReports(src: string) {
  need(
    !/(?:["'](?:sn|serial|mn|fr|ssvid|tnvmcap|vwc)["']\s*:|(?:Module Serial Number|序列号|Serial Number)\s*[:：])/i.test(
      src,
    ),
    '这可能是检测报告，请选择检测报告类型和批次以过滤私有字段',
  )
}
export const allowedHosts = [
  'cdn.mos.cms.futurecdn.net',
  'www.phison.com',
  'www.techinsights.com',
  'www.micron.com',
  'media-www.micron.com',
  'sabrent.com',
  'www.tomshardware.com',
  'myriad.splitkb.com',
  'www.techpowerup.com',
  'tpucdn.com',
  'www.storagereview.com',
  'rog.asus.com',
  'rog.asus.com.cn',
  'www.asus.com',
  'dlcdnets.asus.com',
  'dlcdnwebimgs.asus.com',
  'www.amd.com',
  'shop-us-en.amd.com',
  'www.kingston.com',
  'media.kingston.com',
  'semiconductor.samsung.com',
  'download.semiconductor.samsung.com',
  'www.samsung.com',
  'noctua.at',
  'www.noctua.at',
  'cdn.noctua.at',
  'www.gigabyte.com',
  'download.gigabyte.com',
  'download1.gigabyte.com',
  'www.msi.com',
  'www.asrock.com',
  'www.nvidia.com',
  'forum.levirepair.eu',
  'www.kitguru.net',
  'pausehardware.com',
  'www.ioiotimes.com',
  'raw.githubusercontent.com',
]
export function sourceUrl(input: string) {
  const url = new URL(safeURL(input))
  need(!url.port && allowedHosts.includes(url.hostname), '该站点暂不支持直接采集，可保存链接或导入本地原件')
  need(
    !url.searchParams.toString().match(/token|passw|signature|auth|key=|access/i),
    '请使用不带临时令牌的公开链接',
  )
  return url
}
export async function remote(
  url: string,
  limit = cap,
  depth = 0,
): Promise<{ bytes: Buffer; name: string; mime: string }> {
  const u = sourceUrl(url)
  const hosts = await lookup(u.hostname, { all: true, family: 4 })
  const [first] = hosts
  need(
    first &&
      hosts.every(
        (x) =>
          isIP(x.address) === 4 &&
          !/^(?:0\.|10\.|127\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.|100\.(?:6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\.|224\.|255\.)/.test(
            x.address,
          ),
      ),
    '来源无法解析为可用的公开地址',
  )
  return new Promise((ok, fail) => {
    let size = 0
    const req = request(
      u,
      {
        agent: false,
        method: 'GET',
        family: 4,
        lookup: (_: unknown, opts, cb) => (opts.all ? cb(null, hosts) : cb(null, first.address, 4)),
        headers: {
          'User-Agent': 'PartScope-Workshop/1.0 (manual reference intake)',
          'Accept-Encoding': 'identity',
        },
        signal: AbortSignal.timeout(40000),
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode ?? 0) && res.headers.location && depth < 3) {
          res.resume()
          try {
            const next = sourceUrl(new URL(res.headers.location, u).href)
            need(
              next.hostname.split('.').slice(-2).join('.') === u.hostname.split('.').slice(-2).join('.'),
              '资料跳转到了其他网站，请重新核对官网链接',
            )
            remote(next.href, limit, depth + 1).then(ok, fail)
          } catch (e) {
            fail(e)
          }
          return
        }
        if (res.statusCode !== 200) {
          res.resume()
          fail(new Problem('来源返回 HTTP ' + res.statusCode + '，请检查链接或导入已取得的原件'))
          return
        }
        const chunks: Buffer[] = []
        res.on('data', (b: Buffer) => {
          size += b.length
          if (size > limit) {
            req.destroy(new Problem('资料超出大小限制'))
            return
          }
          chunks.push(b)
        })
        res.on('error', fail)
        res.on('end', () =>
          ok({
            bytes: Buffer.concat(chunks),
            name: basename(u.pathname) || 'reference.html',
            mime: String(res.headers['content-type'] || ''),
          }),
        )
      },
    )
    req.on('error', (e) =>
      fail(e instanceof Problem ? e : new Problem('无法取得公开资料。可以重试或使用本地文件。', 502)),
    )
    req.end()
  })
}
function pageLinks($: ReturnType<typeof load>, url?: string) {
  const links = new Map<string, { url: string; title: string; fetchable: boolean }>()
  function add(raw: string | undefined, label: string) {
    if (!raw || !url) return
    try {
      const u = new URL(raw, url)
      if (u.protocol !== 'https:' || u.search.length > 220 || u.username || u.password) return
      if (
        !/\.(?:pdf|kicad_pcb|cad|brd|png|jpeg|jpg|webp|avif)(?:[?#]|$)|\/gain\/|attachment\.php/i.test(u.href)
      )
        return
      if (links.size >= 90) return
      links.set(u.href, {
        url: u.href,
        title: excerpt(label || decodeURIComponent(basename(u.pathname))).slice(0, 124),
        fetchable: allowedHosts.includes(u.hostname),
      })
    } catch {}
  }
  $('a[href],img,source,meta[property="og:image"]').each((_, el) => {
    const a = $(el)
    add(a.attr('href') || a.attr('data-src') || a.attr('src') || a.attr('content'), a.attr('alt') || a.text())
  })
  return [...links.values()]
}
async function pdf<T>(bytes: Buffer, job: (doc: import('pdfjs-dist').PDFDocumentProxy) => Promise<T>) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const base = fileURLToPath(new URL('./', import.meta.resolve('pdfjs-dist/package.json')))
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
    enableXfa: false,
    disableFontFace: true,
    standardFontDataUrl: join(base, 'standard_fonts') + '/',
    cMapUrl: join(base, 'cmaps') + '/',
    cMapPacked: true,
    maxImageSize: 34000000,
  })
  try {
    const doc = await task.promise
    need(doc.numPages <= policy.maxDocumentPages, '文档超过页数上限，请分拆后导入')
    return await job(doc)
  } catch (e) {
    if (e instanceof Problem) throw e
    throw new Problem('无法读取 PDF，请检查加密状态或文件完整性')
  } finally {
    await task.destroy()
  }
}
export async function rasterPDF(bytes: Buffer, index: number) {
  return pdf(bytes, async (doc) => {
    need(Number.isInteger(index) && index > 0 && index <= doc.numPages, '页码超出范围')
    const page = await doc.getPage(index),
      view = page.getViewport({ scale: 1 })
    const canvasModule = await import('@napi-rs/canvas')
    const viewport = page.getViewport({ scale: Math.min(4, 2560 / Math.max(view.width, view.height)) })
    const canvas = canvasModule.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
    await page.render({ canvas: null, canvasContext: canvas.getContext('2d'), viewport }).promise
    return canvas.toBuffer('image/png')
  })
}
async function extractPDF(bytes: Buffer) {
  return pdf(bytes, async (doc) => {
    const pages: string[] = []
    let size = 0
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i),
        data = await page.getTextContent()
      const body = excerpt(data.items.map((x) => ('str' in x ? x.str : '')).join(' '))
      size += body.length
      need(size < 8e6, 'PDF 文字过多，请拆分文档')
      pages.push(body)
      page.cleanup()
    }
    return pages
  })
}
export async function decodeImage(bytes: Buffer, { microscope = false } = {}) {
  try {
    const image = sharp(bytes, {
      limitInputPixels: microscope ? 150000000 : 60000000,
      failOn: 'error',
      animated: false,
    })
    const meta = await image.metadata()
    need(
      formats.includes(meta.format) && meta.width >= 16 && meta.height >= 16,
      '请导入有效的 PNG、JPEG、WebP 或 TIFF 照片',
    )
    // Large, locally archived die shots keep their original coordinate
    // system. A modest overview is served until a detail window is requested.
    if (
      microscope &&
      meta.format === 'jpeg' &&
      (!meta.orientation || meta.orientation === 1) &&
      meta.width * meta.height > 16000000
    ) {
      const { data, info } = await image
        .resize(3200, 3200, { fit: 'inside' })
        .webp({ quality: 96, smartSubsample: true })
        .toBuffer({ resolveWithObject: true })
      return {
        data,
        width: meta.width,
        height: meta.height,
        originalWidth: meta.width,
        originalHeight: meta.height,
        kind: meta.format,
        overview: [info.width, info.height],
      }
    }
    need(meta.width * meta.height <= 60000000, '需要将此格式转换为无旋转的 JPEG 显微照片')
    const { data, info } = await image
      .autoOrient()
      .webp({ quality: 96, smartSubsample: true })
      .toBuffer({ resolveWithObject: true })
    return {
      data,
      width: info.width,
      height: info.height,
      originalWidth: meta.width,
      originalHeight: meta.height,
      kind: meta.format,
    }
  } catch (e) {
    if (e instanceof Problem) throw e
    throw new Problem('图片损坏、像素超出 6000 万或不受支持，请导入 PNG、JPEG、WebP 或 TIFF')
  }
}
export function describeSource<T extends Partial<Source>>(s: T, meta: SourceMeta = {}) {
  const role = oneOf(meta.role ?? s.role ?? 'other', policy.roles, '资料用途')
  const owner = oneOf(meta.owner ?? s.owner ?? 'own', policy.owners, '来源类型')
  const result = {
    ...s,
    role,
    owner,
    view: oneOf(meta.view ?? s.view ?? 'other', policy.views, '视角'),
    url: safeURL(meta.url ?? s.url),
    origin: text(meta.origin ?? s.origin, '来源机构或取得说明', 320),
    label: text(meta.label || s.label, '资料名称', 190, true),
    revision: text(meta.revision ?? s.revision, 'PCB 版本', 85),
    boardNo: text(meta.boardNo ?? s.boardNo, 'PCB 板号', 110),
    batch: text(meta.batch ?? s.batch, '批次', 95),
    terms: text(meta.terms ?? s.terms, '使用范围', 300) || '内部核对',
    note: text(meta.note ?? s.note, '资料说明', 800),
  }
  need(result.origin || result.url, '请填写来源网址或本地资料取得说明')
  need((s.format === 'board') === (role === 'board'), '点位图需要使用工程文件导入')
  need((s.format === 'report') === (role === 'report'), '检测报告必须经过白名单过滤')
  if (s.format === 'report') need(result.batch, '检测报告需要一个批次代号')
  return result
}
export async function collect(
  lib: Library,
  bytes: Buffer,
  meta: SourceMeta = {},
  limits: { microscope?: boolean } = {},
) {
  need(Buffer.isBuffer(bytes) && bytes.length && bytes.length <= cap, '空文件或超过 64 MB 资料上限')
  const name = text(meta.filename || '资料', '文件名', 270)
  const ext = extname(name).toLowerCase()
  const head = bytes.subarray(0, 450).toString('utf8').trimStart()
  const s: Partial<Source> & Pick<Source, 'id' | 'label' | 'added' | 'bytes'> = {
    id: 's-' + sha(bytes).slice(0, 18),
    label: basename(name.replaceAll('\\', '/')).slice(0, 175),
    added: now(),
    bytes: bytes.length,
  }
  const originHash = sha(bytes)
  let pages: string[] | undefined
  if (meta.role === 'report' || meta.reportKind) {
    need(meta.reportKind, '缺少报告类别')
    const fields = scrubReport(meta.reportKind, bytes)
    bytes = Buffer.from(
      JSON.stringify({ fields, reportKind: meta.reportKind, batch: meta.batch, originHash }),
    )
    Object.assign(s, {
      originalHash: originHash,
      format: 'report',
      reportKind: meta.reportKind,
      label: meta.reportKind.toUpperCase() + ' · ' + meta.batch,
      role: 'report',
      owner: 'measurement',
      fields,
    })
    s.id = 's-' + sha(bytes).slice(0, 18)
    pages = [
      Object.entries(fields)
        .map(([k, v]) => k + ' = ' + v)
        .join('\n'),
    ]
  } else if (
    meta.role === 'board' ||
    packFormat(bytes) ||
    ['.cad', '.gcd', '.brd', '.kicad_pcb', '.bvr', '.bdv', '.asc', '.fz'].includes(ext) ||
    /^\$HEADER|^\(kicad_pcb/.test(head)
  ) {
    const packed = extractBoardPack(bytes, meta)
    if (packed) {
      bytes = packed.body
      s.id = 's-' + sha(bytes).slice(0, 18)
      s.container = packed.container
      s.bytes = bytes.length
    }
    const data = readBoard(bytes)
    const { format, unit, counts, bounds, warnings, sourceNote, level, version } = data
    Object.assign(s, {
      format: 'board',
      role: 'board',
      data: lib.putJSON(data),
      board: { format, unit, counts, bounds, warnings, sourceNote, level, version },
    })
  } else if (head.startsWith('%PDF-')) {
    s.format = 'pdf'
    s.role = 'manual'
    pages = await extractPDF(bytes)
  } else if (
    ['.html', '.htm', '.txt', '.md', '.json', '.csv', '.tsv', '.xml'].includes(ext) ||
    /^<(!doctype|html|head|body)/i.test(head)
  ) {
    need(bytes.length <= 12 * 1024 * 1024 && !head.includes('\0'), '文本资料无效或超过 12 MB')
    const raw = bytes.toString('utf8').replace(/^\uFEFF/, '')
    rejectRawReports(raw)
    s.format = 'text'
    s.role = 'spec'
    if (/<(?:html|table|!doctype|body|head)\b/i.test(head)) {
      const $ = load(raw)
      s.links = pageLinks($, meta.url)
      for (const m of raw
        .replaceAll('\\u002F', '/')
        .matchAll(/imagePopUp:"(https:\/\/dlcdnwebimgs\.asus\.com\/gain\/[A-F0-9-]+)/gi)) {
        if (m[1] && !s.links.some((u) => u.url === m[1]) && s.links.length < 90)
          s.links.push({ url: m[1], title: '候选产品图', fetchable: true })
      }
      const body = documentText($)
      need(body.length >= 40, '网页没有可用正文，可能需要登录或由脚本生成。请导入可核验的本地文件。')
      pages = [body]
      s.label = excerpt($('title').text()).slice(0, 160) || s.label
    } else pages = [raw.trim()]
  } else {
    const { data, ...info } = await decodeImage(bytes, limits)
    Object.assign(s, { format: 'image', role: 'photo', display: lib.put(data), ...info })
    if (meta.frame) {
      need(
        /^[a-f0-9]{64}$/.test(meta.frame.hash) &&
          Number.isFinite(meta.frame.seconds) &&
          meta.frame.seconds >= 0,
        '缺少视频原件指纹或时间点',
      )
      s.frame = { hash: meta.frame.hash, seconds: round(meta.frame.seconds, 3) }
    }
    if (meta.parent)
      s.parent = { source: text(meta.parent.source, '母版编号', 80, true), page: Number(meta.parent.page) }
  }
  if (pages) {
    s.extracted = lib.putJSON(pages)
    s.pages = pages.length
    s.chars = pages.reduce((sum, p) => sum + p.length, 0)
  }
  s.hash = lib.put(bytes)
  const result = describeSource(s, meta)
  need(typeof result.format === 'string' && typeof result.hash === 'string', '资料格式或指纹缺失')
  return { ...result, format: result.format, hash: result.hash } satisfies Source
}
