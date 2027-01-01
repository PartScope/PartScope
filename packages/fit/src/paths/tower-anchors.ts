import type { BuildConfig, Wire } from '../types.ts'
// MSI MPG Z890I EDGE TI WIFI. The two front USB headers live on
// the removable card (manual pp. 28–29 and 46). USBC4 needs the supplied
// 5 Gbps adapter. The returned patch is opt-in and triggers a new fit.
export function xpanderAdvice(config: BuildConfig, lines: Partial<Wire>[]) {
  if (config?.board !== 'mpg-z890i-edge-ti-wifi' || config.omitCard !== true || !Array.isArray(lines))
    return null
  const families = ['usb19', 'type-e'].filter((type) =>
    lines.some((w) => w?.owner === 'chassis' && w.family === type && w.unavailable && !w.to),
  )
  if (!families.length) return null
  const ports = families.map((t) => (t === 'usb19' ? 'USB-A' : 'USB-C')).join(' / ')
  const adapter = families.includes('usb19') ? 'USB-A 需用随卡的 5 Gbps 转接线接 USBC4。' : ''
  const adapterEn = families.includes('usb19') ? 'Use the supplied 5 Gbps adapter for USB-A on USBC4. ' : ''
  return {
    label: '前置 ' + ports + ' 需要 5-in-1 XPANDER',
    detail: '对应插座在已拆下的扩展卡上。' + adapter + '装回后请复核插头和侧板之间的净空。',
    applyLabel: '装回扩展卡并重新检查',
    labelEn: 'Front ' + ports + ' requires the 5-in-1 XPANDER',
    detailEn:
      'The headers are on the removed card. ' +
      adapterEn +
      'Check clearance between the plugs and the side panel after installation.',
    applyLabelEn: 'Reinstall card and check fit',
    source: 'https://download-2.msi.com/archive/mnu_exe/mb/MPGZ890IEDGETIWIFI_SChinese.pdf#page=46',
    families,
    patch: { omitCard: false },
  }
}
