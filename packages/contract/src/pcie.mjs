// Width is a count of lanes, distance is measured along the card edge in mm.
// A narrow electrical connection never makes a long physical slot shorter.
const widths = [1, 2, 4, 8, 16]
const edgeLengths = { 1: 20.3, 4: 34.3, 8: 51.3, 16: 84.3 }
export function pcieSurveyIssues(slots, parts) {
  const errors = []
  const seen = new Set()
  for (const slot of slots) {
    const s = slot || {}
    const fail = (msg) => errors.push((s.id || 'PCIe') + ' · ' + msg)
    if (typeof s.id !== 'string' || !s.id || seen.has(s.id)) fail('插槽标识缺失或重复')
    seen.add(s.id)
    if (!widths.includes(s.mechanical) || !widths.includes(s.lanes) || s.lanes > s.mechanical)
      fail('信号宽度或机械宽度无效')
    if (
      typeof s.open !== 'boolean' ||
      !widths.includes(s.maxEdge) ||
      s.maxEdge < s.mechanical ||
      (!s.open && s.maxEdge !== s.mechanical)
    )
      fail('开尾状态与最大金手指宽度不一致')
    if (s.open) {
      if (
        !Number.isFinite(s.maxLength) ||
        !(s.maxLength > 0 && s.maxLength <= 1000) ||
        s.maxLength + 1e-5 < edgeLengths[s.maxEdge]
      )
        fail('缺开尾槽实测净长或净长不足')
    } else if (s.maxLength != null) fail('闭口槽不可使用开尾延伸净长')
    const used = new Set()
    for (const key of ['removableParts', 'fixedBlockers']) {
      if (!Array.isArray(s[key]) || s[key].length > 512) {
        fail('缺可拆装饰片或固定障碍清单 ' + key)
        continue
      }
      for (const id of s[key]) {
        if (
          typeof id !== 'string' ||
          !id ||
          id.length > 96 ||
          id === s.id ||
          used.has(id) ||
          (parts && !parts.has(id))
        )
          fail('分件不存在、重复或同时登记为固定和可拆 ' + id)
        used.add(id)
      }
    }
    if (s.fixedBlockers?.some?.((id) => s.coverParts?.includes?.(id))) fail('固定障碍不能随插槽盖板隐藏')
  }
  return errors
}
