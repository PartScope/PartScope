import type { Project, Source, Category } from './project-types.ts'
// Conservative candidate extraction. Keep the original substring, page and units.
// The reviewer resolves a mismatch by collecting the right document, never by
// using a field from a mismatched manufacturer's dynamically rendered page.
export function mismatch(doc: Project, s: Source, pages: string[]) {
  if (s.role !== 'spec' || s.format !== 'text' || s.owner !== 'maker') return ''
  const first = pages[0] || ''
  const expected = doc.identity.name.match(/RTX[\s™®-]*(\d{4})/i)?.[1]
  if (expected) {
    const gpu = first.match(
      /(?:Graphics|Graphic Engine)\s*NVIDIA[®\s]*GeForce[\s®]*RTX[\s™®-]*(\d{4})(.{0,14})/i,
    )
    if (gpu && gpu[1] !== expected)
      return (
        '项目为 RTX ' +
        expected +
        '，规格正文却写有 RTX ' +
        gpu[1] +
        (/\bLaptop\b/i.test(gpu[2] || '') ? ' Laptop' : '') +
        '。请核对区域站点和 SKU。'
      )
  }
  const chipset = doc.identity.name.match(/\b([BXZH]\d{3}E?)(?:\b|[- ])/i)?.[1]
  if (doc.category === 'board' && chipset) {
    const body = first.match(/Chipset\s+(?:AMD|Intel®?)\s+([BXZH]\d{3}E?)/i)?.[1]
    if (body && chipset.toLowerCase() !== body.toLowerCase())
      return '型号含 ' + chipset + '，规格页列出的芯片组为 ' + body + '。'
  }
  if (
    /^(?:just a moment|access denied|captcha|please verify you are human|enable javascript and cookies)/i.test(
      first,
    )
  )
    return '网页为访问提示或人机验证，没有可用的规格。'
  return ''
}

const patterns: Partial<Record<Category, [string, RegExp][]>> = {
  board: [
    ['板型', /Form Factor\s*((?:micro\s*|Mini[- ])?(?:ATX|ITX|E-ATX))\s*Form Factor/i],
    ['板型', /(ATX)\s*規格[；;]\s*30\.5/i],
    ['芯片组', /Chipset\s+((?:AMD|Intel®?)\s+[BXZH]\d{3}E?)/i],
    ['芯片组', /(AMD X870E) 記憶體/i],
    ['CPU 插座', /CPU\s*AMD Socket (AM\d+)/i],
    ['CPU 插座', /AMD (AM\d+) 插槽/i],
    ['CPU 插座', /(LGA\s?1851)Supports/i],
    ['内存槽', /Memory\s*(\d+\s*x\s*DIMM slots)/i],
    ['内存槽', /(\d+ 個 DDR5 DIMM 插槽)/],
    ['存储接口', /Total supports (\d+ x M\.2 slots and \d+ x SATA [^ ]+ ports)/i],
    ['最大内存', /x DIMM slots, max\.\s*(\d+\s*GB)/i],
    ['外形尺寸', /Form Factor.{0,62}\(\s*(\d+(?:\.\d+)? cm x \d+(?:\.\d+)? cm)/i],
    ['外形尺寸', /ATX 規格；\s*(\d+\.\d+ 公分 x \d+\.\d+ 公分)/],
  ],
  gpu: [
    ['GPU', /Graphic Engine\s+(NVIDIA®? GeForce RTX™?\s*\d{4}(?: Ti)?)/i],
    ['显存', /Video Memory\s+(\d+\s*GB GDDR\d+X?)/i],
    ['显存位宽', /Memory Interface (\d+-bit)/i],
    ['供电接口', /Power Connectors\s+(\d+\s*x\s*\d+-pin)/i],
    ['显示输出', /Interface ((?:Yes x \d+ \(Native [^)]+\)\s*){1,4})/i],
    ['外形尺寸', /Dimensions\s+(\d+(?:\.\d+)? x \d+(?:\.\d+)? x \d+(?:\.\d+)? mm)/i],
  ],
  cpu: [
    ['插座', /CPU Socket\s+(AM\d+|LGA\s?\d{4})/i],
    ['核心数', /# of CPU Cores\s+(\d+)/i],
    ['线程数', /# of Threads\s+(\d+)/i],
    ['缓存', /(L3 Cache \d+\s*MB)/i],
    ['TDP', /Default TDP (\d+\s*W)/i],
  ],
  ram: [
    ['单条容量', /\d+GB \((\d+GB) \d+G x \d+-Bit x 2 pcs\.\)/i],
    ['组织', /(\dRx\d+),?\s*memory module/i],
    ['接口', /(\d+-Pin DIMM)\b/i],
    ['速率', /(DDR[45]-\d{4,5}) CL\d{2}/i],
    ['颗粒组织', /based on ([a-z]+ \d+G x \d+-bit FBGA components?)/i],
  ],
  ssd: [
    ['板型', /Form Factor\s+(M\.2 \(\d{4}\))/i],
    ['接口', /Interface (PCIe Gen \d+\.\d+ x\d+, NVMe \d+\.\d+)/i],
    ['主控', /Controller (Samsung in - house Controller)/i],
    ['闪存', /NAND Flash Memory (Samsung V - NAND TLC)/i],
  ],
  fan: [
    ['外形尺寸', /Dimensions \(without AVP\*\)\s*(\d+x\d+x\d+ mm)/i],
    ['轴承', /Bearing (SSO\d?)/i],
    ['连接器', /Connector type (\S+(?: \(or equal\))?)/i],
  ],
}
export function parseOfficial(doc: Project, s: Source, pages: string[]) {
  if (s.owner !== 'maker' || !['manual', 'spec', 'drawing'].includes(s.role) || s.quarantine) return []
  const out: { field: string; value: string; source: string; quote: string; page: number }[] = []
  for (const [name, re] of patterns[doc.category] || []) {
    for (const [i, page] of pages.entries()) {
      const match = page.match(re)
      if (match?.[1]) {
        out.push({ field: name, value: match[1].trim(), source: s.id, quote: match[0].trim(), page: i + 1 })
        break
      }
    }
  }
  return out
}
