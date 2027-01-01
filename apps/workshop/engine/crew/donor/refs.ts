import type { Reference, SourceRecord } from './types.ts'
// Only public, identity-bound stills. A donor is a separate observation.
// A title, inferred filename or bare CDN link alone is never evidence.
import type { Library } from '../../library.ts'
import { load } from 'cheerio'
import sharp from 'sharp'
import { fetchPublic, publicURL } from '../evidence/network.ts'
import { hash, need, requireValue, sha, excerpt } from '../../util.ts'
export const target = 'F5-8000J4048F24GX2-TR5G'
export const references: Reference[] = [
  {
    id: 'n3d-05',
    sku: 'F5-8000J4048F24GX2-TR5S',
    role: 'edge-only',
    face: 'pin1',
    width: 2182,
    height: 1440,
    title: 'Noticias3D · 8000 银色 · 原图 5 · 仅核对端子与防呆方向',
    page: 'https://www.noticias3d.com/articulo/3761/gskill-trident-z5-royal-f5-8000j4048f24gx2-tr5s-review-rendimiento-estetica.html',
    url: 'https://www.noticias3d.com/articulos/202407/gskill-trident-z5-royal-f5-8000j4048f24gx2-tr5s/imagenes/gskill-trident-z5-royal-f5-8000j4048f24gx2-tr5s-5-G.jpg',
    files: { '4cd9652650185c1f4f80a8ac1293152a4b8afcf9aa8120e4434ac10f1a39f58e': 'image/jpeg' },
  },
  {
    id: 'tt-09',
    sku: 'F5-8200J4052F24GX2-TR5S',
    role: 'layout',
    face: 'pin1',
    width: 1500,
    height: 902,
    title: 'TweakTown · 8200 银色 · 原图 09 · 仅核对可见裸板布局',
    page: 'https://www.tweaktown.com/reviews/10812/skill-trident-z5-royal-ddr5-8200-48gb-dual-channel-memory-kit/index.html',
    url: 'https://static.tweaktown.com/content/1/0/10812_09_skill-trident-z5-royal-ddr5-8200-48gb-dual-channel-memory-kit-review_full.jpg',
    files: {
      '0473f14bc46164626025d774be24ef11212fe93ba16a931e7b2e7405000803eb': 'image/webp',
      f288ade1e5f2674477bf25d7983523caa31e3e142a1224d8e054ef75e66a7f59: 'image/jpeg',
    },
  },
]
export const limits = [
  '授权仅用于当前金色套装的裸板布局参考，结果一律标为推断。原始资料和定位矩阵不改变目标工单。',
  '8000 银色套装只露出板边，不能作为金色背照、丝印或内部证据。8200 银色套装频率不同，只有拆盖可见面可供对照。',
  '不能转用身份、芯片与供电型号、丝印、时序、灯数、厚度、批次或遮挡处结构。不能从一面推另一面。',
  '独立验算只核实图档、机械基准和可观测朝向。整机实物验收与发布仍由原工单独立执行。',
]
export const contract = hash({ target, references, limits })
export const findRef = (id: string) =>
  requireValue(
    references.find((v) => v.id === id),
    '该图不在本次操作员授权的银色供料范围',
  )
function article(ref: Reference, buf: Buffer) {
  need(buf.length > 0 && buf.length <= 12 * 1024 * 1024, '供料页缺失或超出文档上限')
  const source = new TextDecoder(ref.id === 'n3d-05' ? 'windows-1252' : 'utf-8').decode(buf)
  const $ = load(source)
  const title = excerpt($('title').first().text())
  const head = excerpt($('h1').first().text())
  const text = excerpt($('body').clone().find('script,style,nav,footer,form,noscript').remove().end().text())
  need(
    /Trident\s+Z5\s+Royal/i.test(title) &&
      /Trident\s+Z5\s+Royal/i.test(head) &&
      !/\bNeo\b/i.test(head) &&
      text.includes(ref.sku),
    '银色样品页的标题、产品线或完整料号不符',
  )
  if (ref.id === 'n3d-05') {
    need(
      head.includes(ref.sku) &&
        title.includes(ref.sku) &&
        /2 módulos de 24 GB/i.test(text) &&
        /plateado/i.test(text),
      '8000 供料页的实测套装身份不完整',
    )
    need(
      $('a[href]')
        .toArray()
        .some((a) => {
          try {
            return (
              publicURL($(a).attr('href') ?? '', ref.page).href === ref.url &&
              $(a).find('img').attr('title')?.includes(ref.sku)
            )
          } catch {
            return false
          }
        }),
      '原页没有对应的实物背照原始直链',
    )
  } else {
    need(
      /DDR5-8200/i.test(head) &&
        /48GB/i.test(head) &&
        text.includes('The set we were sent is the ' + ref.sku) &&
        /silver or mirrored heat spreaders/i.test(text),
      '8200 供料套装身份或配色不匹配',
    )
    const src = ref.url.replace('_full.jpg', '.jpg')
    const thumbnail = $('img')
      .toArray()
      .find((v) => v.attribs.src === src)
    need(
      thumbnail && /With the heat spreader pulled/i.test($(thumbnail).parent().next('p').text()),
      '原页未标明该照片为拆盖图',
    )
    // Read untrusted gallery metadata as text only. Never execute website JS.
    const normalized = source.replaceAll('\\/', '/')
    const marker = '"url":"' + ref.url + '"'
    const pos = normalized.indexOf(marker)
    need(
      pos >= 0 && /"imagenum"\s*:\s*"09"/.test(normalized.slice(pos, pos + marker.length + 82)),
      '原页图库未将第 09 项绑定到这张大图',
    )
  }
  return title.slice(0, 210)
}
function source(ref: Reference, page: Buffer, image: Buffer): SourceRecord {
  const pageHash = sha(page),
    imageHash = sha(image)
  const mime = requireValue(
    ref.files[imageHash],
    '银色样品实拍字节已改变。请重新核实版次和大图来源',
    409,
    'DONOR_CHANGED',
  )
  return {
    id: ref.id,
    sku: ref.sku,
    role: ref.role,
    face: ref.face,
    level: 'inferred',
    width: ref.width,
    height: ref.height,
    url: ref.url,
    hash: imageHash,
    mime,
    bytes: image.length,
    page: { url: ref.page, title: article(ref, page), hash: pageHash, bytes: page.length },
  }
}
async function inspect(ref: Reference, page: Buffer, photo: Buffer) {
  const record = source(ref, page, photo)
  const m = await sharp(photo, { failOn: 'error', limitInputPixels: 16000000 }).metadata()
  need(
    record.mime === 'image/' + m.format &&
      m.width === ref.width &&
      m.height === ref.height &&
      (!m.orientation || m.orientation === 1) &&
      (!m.pages || m.pages === 1),
    '档案图片的方向、格式、像素尺寸或页数不匹配',
  )
  return record
}
export async function retrieve(ref: Reference, signal: AbortSignal) {
  const get = async (url: string, limit: number) => {
    const r = await fetchPublic(url, { limit, signal })
    need(r.url === url && r.chain.length === 1 && r.chain[0] === url, '供料站点发生跳转，请先核实新资料')
    return r
  }
  const html = await get(ref.page, 12 * 1024 * 1024)
  need(html.mime === 'text/html', '页面不是评测正文')
  article(ref, html.bytes)
  const photo = await get(ref.url, 5 * 1024 * 1024)
  const record = await inspect(ref, html.bytes, photo.bytes)
  need(record.mime === photo.mime, '供料实物图的响应格式与内容不符')
  return { record, page: html.bytes, image: photo.bytes }
}
export async function original(lib: Library, item: SourceRecord) {
  const ref = findRef(item.id)
  const page = lib.get(item.page.hash),
    photo = lib.get(item.hash)
  need(hash(await inspect(ref, page, photo)) === hash(item), '银色参考来源、原件或标注范围已发生变化')
  return photo
}
