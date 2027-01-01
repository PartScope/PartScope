import type { SourceLink, SourceMeta } from './project-types.ts'
import type { Library } from './library.ts'
import catalog from '../rules/catalog.json' with { type: 'json' }
import { policy } from '../rules/contract.ts'
import { allowedHosts } from './collect.ts'
import { extraContacts } from '../lib/access.ts'
const variants: Record<string, [string, string]> = {
  cpu: ['', '盒装 / 散片待核'],
  ram: ['KF560C30BBEK2-32', '32 GB 套装 · 2 × 16 GB'],
  ssd: ['', '2 TB · 不带散热片'],
  fan: ['NF-A12x25 PWM', '12 V PWM'],
  gpu: ['ROG-ASTRAL-RTX5080-O16G-GAMING', '16 GB · OC'],
}
export const cadOrigin =
  'https://forum.levirepair.eu/Thread-ASUS-Geforce-RTX-5080-ROG-Astral-Boardview-CG14745BS-Rev-1-00'
type SeedLink = Pick<SourceLink, 'title' | 'url' | 'owner' | 'role'> & Partial<SourceLink>
const extras: Record<string, SeedLink[]> = {
  apex: [
    {
      title: 'Z890 APEX · 1.02CX · 维修索引',
      url: 'https://www.xn----8sbafotoqlagnhme.xn--p1ai/forums/resources/asus-rog-maximus-z890-apex-rev-1-02cx-boardview-cad.35394/',
      role: 'board',
      owner: 'community',
      revision: '1.02CX',
      note: '有同型号索引，附件需要站点权限。暂未取得文件。',
    },
    {
      title: '华硕 · 中文用户手册',
      url: 'https://dlcdnets.asus.com/pub/ASUS/mb/LGA1851/ROG_MAXIMUS_Z890_APEX/C25943_ROG_MAXIMUS_Z890_APEX_EM_V3_WEB.pdf?model=ROG+MAXIMUS+Z890+APEX',
      role: 'manual',
      owner: 'maker',
    },
  ],
  hero: [
    {
      title: 'X870E HERO · 1.02AX · 维修索引',
      url: 'https://www.xn----8sbafotoqlagnhme.xn--p1ai/forums/resources/asus-rog-crosshair-x870e-hero-rev-1-02ax-boardview.35392/',
      role: 'board',
      owner: 'community',
      revision: '1.02AX',
      note: '有同型号索引，附件需要站点权限。暂未取得文件。',
    },
    {
      title: '华硕 · 中文用户手册',
      url: 'https://dlcdnets.asus.com/pub/ASUS/mb/SocketAM5/ROG_CROSSHAIR_X870E_HERO/C25946_ROG_CROSSHAIR_X870E_HERO_EM_V4_WEB.pdf?model=ROG+CROSSHAIR+X870E+HERO',
      role: 'manual',
      owner: 'maker',
    },
  ],
  strix: [
    {
      title: '华硕 · 快速安装指南',
      url: 'https://dlcdnets.asus.com/pub/ASUS/mb/SocketAM5/ROG_STRIX_B850-A_GAMING_WIFI/Q24381_ROG_STRIX_B850-A_GAMING_WIFI_QSG_WEB.pdf?model=ROG+STRIX+B850-A+GAMING+WIFI',
      role: 'manual',
      owner: 'maker',
    },
  ],
  fan: [
    {
      title: 'NF-A12x25 PWM · 技术规格与工程图',
      url: 'https://cdn.noctua.at/media/72046e88/Noctua%20NF-A12x25%20PWM%20Specification.pdf?download=true',
      owner: 'maker',
      role: 'spec',
      note: '核对 12 V 标准 PWM 型号，勿混用 5 V 或 G2。',
    },
  ],
  cpu: [
    {
      title: 'AMD · 处理器详细规格',
      url: 'https://www.amd.com/en/products/processors/desktops/ryzen/9000-series/amd-ryzen-7-9800x3D.html',
      owner: 'maker',
      role: 'spec',
      note: '只用于核验可查字段，引脚定义需另找依据。',
    },
  ],
  gig: [
    {
      title: '技嘉 · 中文用户手册 1003',
      url: 'https://download.gigabyte.com/FileList/Manual/mb_manual_x870e-aorus-master_1003_c.pdf?v=3bfcaff9a6815933c2fb6b1b10428838',
      owner: 'maker',
      role: 'manual',
      note: '文档版次与 PCB 修订分别记录。',
    },
  ],
  gpu: [
    {
      title: 'CG14745BS · Rev 1.00X · 公开附件',
      url: 'https://forum.levirepair.eu/attachment.php?aid=700',
      page: cadOrigin,
      expected: '5a02e95cbd233138b3b5e813c59223e46b7879367bb2dfcf309e2ad0eb9ba338',
      filename: 'ROG_ASTRAL_RTX5080_16G_CG14745BS_1_00X_60YV0LV1_VG0A01.cad',
      role: 'board',
      owner: 'community',
      boardNo: 'CG14745BS',
      revision: '1.00X',
      note: '来自公开维修资料。未确认 OC 版次、实装批次和单位。八处显存焊盘在核心三侧按 2、4、2 分布，与旧草稿四侧各两处不同。',
    },
    {
      title: 'OC 板号线索 · 待实物核对',
      url: 'https://realschematic.com/shop/12286/desc/asus-rog-astral-geforce-rtx-5080-gaming-oc-16gb',
      owner: 'community',
      role: 'board',
      boardNo: 'CG14745BS',
      revision: '1.00X',
      note: '索引可能涉及付费。仅用于查找板号，不能作为文件或实装证明。',
    },
  ],
  rog: [
    {
      title: '中文用户手册 · 第四版',
      url: 'https://dlcdnets.asus.com/pub/ASUS/mb/SocketAM5/ROG_STRIX_X870E-E_GAMING_WIFI/C26676_ROG_STRIX_X870E-E_GAMING_WIFI_EM_V4_WEB.pdf?model=ROG+STRIX+X870E-E+GAMING+WIFI',
      owner: 'maker',
      role: 'manual',
      note: '核对槽位、安装、带宽共享与框图。手册框图不足以说明实际铜箔走向。',
    },
    {
      title: 'X870E-E · 1.02X · 维修索引',
      url: 'https://vinafix.com/threads/asus-rog-strix-x870e-e-gaming-wifi-r1-02x-60mb1ib0-mb0a01-cad.54550/',
      owner: 'community',
      role: 'board',
      boardNo: '60MB1IB0-MB0A01',
      revision: '1.02X',
      note: '标题有同名记录，需要站点权限。暂未取得原件。',
    },
    {
      title: 'X870E-E · 同名文件线索',
      url: 'https://t.me/schematicslaptop/18022',
      owner: 'community',
      role: 'board',
      boardNo: '60MB1IB0-MB0A01',
      revision: '1.02X',
      note: '只有文件索引，经授权取得原件后再导入。可能与前一记录同源。',
    },
    {
      title: 'Hnfix · X870E-E 1.02X',
      url: 'https://www.hnfix.vn/rog-strix-x870e-e-gaming-wifi-rev1-02x-60mb1ib0-mb0a01.t4568/',
      owner: 'community',
      role: 'board',
      boardNo: '60MB1IB0-MB0A01',
      revision: '1.02X',
      note: '网页有 CAD 附件记录，未能取得工程文件。',
    },
    ...extraContacts,
  ],
}
const views: Record<string, string> = policy.views
export function templates() {
  return catalog.map((c) => {
    const [sku, variant] = variants[c.id] || [c.name, '标准版 · 硬件修订待核']
    const list: SeedLink[] = [
      ...(extras[c.id] || []),
      {
        title: c.brand + ' · 官方规格',
        role: 'spec',
        url:
          c.id === 'gpu'
            ? 'https://rog.asus.com/us/graphics-cards/graphics-cards/rog-astral/rog-astral-rtx5080-o16g-gaming/spec/'
            : c.url,
        owner: 'maker',
        note: c.id === 'ram' ? '第二页有机械轮廓，需区分带马甲和裸 PCB。' : '',
      },
      ...c.images.map((x) => ({
        ...x,
        title: c.brand + ' · ' + views[x.view] + '参考',
        role: 'photo',
        owner: c.id === 'gig' ? 'community' : 'maker',
      })),
    ]
    const links = list.map((v, i) => ({
      id: 'link-' + c.id + '-' + i,
      note: '',
      view: 'other',
      boardNo: '',
      revision: '',
      ...v,
    }))
    return {
      id: c.id,
      category: c.category,
      identity: { name: c.name, manufacturer: c.brand, sku, variant },
      cover: '/thumb/' + c.id + '-preview.webp',
      links,
    }
  })
}
export function metaFromLink(link: SourceLink, p: SourceMeta = {}) {
  const out: SourceMeta = {
    url: link.url,
    origin: link.page || new URL(link.url).hostname,
    filename: link.filename,
    label: link.title,
    view: link.view,
    boardNo: link.boardNo,
    revision: link.revision,
    note: link.note,
    owner: link.owner,
    ...p,
  }
  if (link.role !== 'other') out.role = link.role
  out.url = link.url
  return out
}
export const canFetch = (link: Pick<SourceLink, 'url'>) => allowedHosts.includes(new URL(link.url).hostname)
export async function seed(lib: Library) {
  const { design } = await import('./project.ts')
  const created: string[] = []
  for (const input of templates())
    if (!lib.head(input.id)) {
      const doc = design(input)
      doc.cover = input.cover
      doc.links = input.links
      lib.commit(doc, 0, '载入旧图鉴目录，等待取证')
      created.push(input.id)
    }
  return created
}
interface IntakeItem {
  id: string
  state: string
  message?: string
  source?: string
}
export async function intake(
  lib: Library,
  id: string,
  {
    limit = Infinity,
    force = false,
    log = () => {},
  }: { limit?: number; force?: boolean; log?: (item: IntakeItem) => void } = {},
) {
  const { edit } = await import('./project.ts')
  const seed = lib.read(id)
  const results: IntakeItem[] = []
  let rev = seed.rev
  let attempted = 0
  for (const ref of seed.doc.links.filter(canFetch)) {
    if (!force && seed.doc.sources.some((s) => s.url === ref.url)) {
      results.push({ id: ref.id, state: 'cached' })
      continue
    }
    if (attempted >= limit) break
    attempted++
    try {
      const r = await edit(lib, id, 'fetch', { rev, link: ref.id })
      rev = r.rev
      results.push({ id: ref.id, state: 'saved', source: r.target, message: r.message })
    } catch (e) {
      results.push({ id: ref.id, state: 'failed', message: e instanceof Error ? e.message : String(e) })
      if ((e != null && typeof e === 'object' && 'code' in e ? e.code : undefined) === 'STALE') break
    }
    const last = results.at(-1)
    if (last) log(last)
  }
  return results
}
