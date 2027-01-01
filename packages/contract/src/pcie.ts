// Width is a count of lanes, distance is measured along the card edge in mm.
// A narrow electrical connection never makes a long physical slot shorter.
const widths = [1, 2, 4, 8, 16]
const edgeLengths: Readonly<Partial<Record<number, number>>> = { 1: 20.3, 4: 34.3, 8: 51.3, 16: 84.3 }
const isWidth = (v: unknown): v is number => typeof v === 'number' && widths.includes(v)
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const array = (value: unknown): value is readonly unknown[] => Array.isArray(value)
export function pcieSurveyIssues(slots: readonly unknown[], parts?: ReadonlySet<string>): string[] {
  const errors: string[] = []
  const seen = new Set<string>()
  for (const slot of slots) {
    const s = record(slot) ? slot : {}
    const fail = (msg: string) => errors.push(((typeof s.id === 'string' && s.id) || 'PCIe') + ' · ' + msg)
    if (typeof s.id !== 'string' || !s.id || seen.has(s.id)) fail('插槽标识缺失或重复')
    else seen.add(s.id)
    if (!isWidth(s.mechanical) || !isWidth(s.lanes) || s.lanes > s.mechanical) fail('信号宽度或机械宽度无效')
    if (
      typeof s.open !== 'boolean' ||
      !isWidth(s.maxEdge) ||
      !isWidth(s.mechanical) ||
      s.maxEdge < s.mechanical ||
      (!s.open && s.maxEdge !== s.mechanical)
    )
      fail('开尾状态与最大金手指宽度不一致')
    if (s.open) {
      if (
        typeof s.maxLength !== 'number' ||
        !Number.isFinite(s.maxLength) ||
        !(s.maxLength > 0 && s.maxLength <= 1000) ||
        !isWidth(s.maxEdge) ||
        s.maxLength + 1e-5 < (edgeLengths[s.maxEdge] ?? 0)
      )
        fail('缺开尾槽实测净长或净长不足')
    } else if (s.maxLength != null) fail('闭口槽不可使用开尾延伸净长')
    const used = new Set<string>()
    for (const key of ['removableParts', 'fixedBlockers']) {
      const ids = s[key]
      if (!array(ids) || ids.length > 512) {
        fail('缺可拆装饰片或固定障碍清单 ' + key)
        continue
      }
      for (const id of ids) {
        if (
          typeof id !== 'string' ||
          !id ||
          id.length > 96 ||
          id === s.id ||
          used.has(id) ||
          (parts && !parts.has(id))
        )
          fail('分件不存在、重复或同时登记为固定和可拆 ' + (typeof id === 'string' ? id : '?'))
        else used.add(id)
      }
    }
    const cover = s.coverParts
    if (array(s.fixedBlockers) && array(cover) && s.fixedBlockers.some((id) => cover.includes(id)))
      fail('固定障碍不能随插槽盖板隐藏')
  }
  return errors
}
