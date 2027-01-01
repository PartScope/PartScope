// Public page observations, scoped to the exact document. Never store credentials.
export const vinaLink =
  'https://vinafix.com/threads/asus-rog-strix-x870e-e-gaming-wifi-r1-02x-60mb1ib0-mb0a01-cad.54550/'
export const vinHash = '12d22237d0ebc679ad24f3dd66b62dd9bd369ca402ba99afd9117eb1290a04aa'
export const extraContacts = (
  [
    [
      'VLab · 主板维修资料索引',
      'https://vlab.su/viewtopic.php?f=239&hilit=%2Ah81m+k%2A&start=1560&t=480',
      '附件为 RAR，另有一张预览图。',
    ],
    [
      'СервисКомп · 维修资料索引',
      'https://xn----8sbafotoqlagnhme.xn--p1ai/forums/resources/asus-rog-strix-x870e-e-gaming-wifi-rev-1-02x-boardview.39478/',
      '检查下载页的最新价格与可用范围。',
    ],
    [
      'Dr-BIOS · 主板点位图',
      'https://dr-bios.com/threads/asus-rog-strix-x870e-e-gaming-wifi-boardview.67667/',
      '索引显示同一商品名，请取得原件后另核 PCB 修订。',
    ],
  ] as const
).map(([title, url, note], i) => ({
  title,
  url,
  note,
  owner: 'community',
  role: 'board',
  ...(i === 2 ? {} : { boardNo: '60MB1IB0-MB0A01', revision: '1.02X' }),
}))
export function accessOf(l: { url?: string } | null | undefined) {
  if (!l?.url) return null
  const u = new URL(l.url),
    host = u.hostname.replace(/^www\./, '')
  if (l.url === vinaLink)
    return {
      rank: 4,
      label: '付费会员',
      info: '该 ZIP 的下载页明示需要付费会员，列出 1 个 CAD 文件与压缩包指纹。',
      sha: vinHash,
    }
  if (l.url === extraContacts[0]?.url)
    return { rank: 3, label: '发帖门槛', info: '附件页要求登录且至少有 15 条帖子，另有付费选项。' }
  if (l.url === extraContacts[1]?.url)
    return { rank: 4, label: '标价 10 卢布', info: '公开页所列价格为查询时记录。' }
  if (l.url === extraContacts[2]?.url)
    return {
      rank: 4,
      label: '付费会员',
      info: '下载权限取决于付费会员。',
      ref: 'https://dr-bios.com/threads/frequently-asked-questions.23136/',
      caption: '会员说明',
    }
  if (host === 'hnfix.vn')
    return {
      rank: 2,
      label: '登录后核对',
      info: '附件会转到登录页，未确认免费账号能否下载。资料限维修用途，需先确认可用范围。',
      ref: 'https://www.hnfix.vn/help/terms/',
      caption: '使用条款',
    }
  if (host === 't.me')
    return {
      rank: 1,
      label: 'Telegram',
      info: '在客户端查看原帖及附件。请核对文件名和板号，转载可能来自同一份原件。',
    }
  return null
}
