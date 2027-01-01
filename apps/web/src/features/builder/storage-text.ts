import { $t, getLocale } from '@partscope/i18n'
const han = /[\u3400-\u9fff]/

// Slot names and product names can themselves contain the separator used
// in a fit label. Resolve those fields intact before translating the rest.
// Keep the original solver and export values independent of the language.
type StorageFit = {
  expansion?: { cards: readonly { row?: { name?: string; info?: { hostNote?: string } } | null }[] }
  storage: {
    positions: readonly { card?: unknown; label?: string }[]
    units: readonly { m2?: { slot: { card?: unknown } }; row?: { name?: string } | null }[]
  }
}
export function storageText(fit: StorageFit): (value: string) => string {
  if (getLocale() !== 'en' || !fit.expansion?.cards.length) return $t
  const fields = new Set<string | undefined>()
  for (const card of fit.expansion.cards) {
    fields.add(card.row?.name)
    fields.add(card.row?.info?.hostNote)
  }
  for (const bay of fit.storage.positions) if (bay.card) fields.add(bay.label)
  for (const unit of fit.storage.units) if (unit.m2?.slot.card) fields.add(unit.row?.name)
  const translations = [...fields]
    .filter((v): v is string => typeof v === 'string' && han.test(v))
    .sort((a, b) => b.length - a.length)
    .map((v) => [v, $t(v)] as const)
    .filter(([v, name]) => name !== v)
  return (value: string) => {
    const direct = $t(value)
    if (typeof value !== 'string' || !han.test(direct)) return direct
    let text = value
    for (const [source, name] of translations)
      if (text.includes(source)) text = text.replaceAll(source, () => name)
    const joined = text === value ? direct : $t(text)
    if (!han.test(joined) || !text.includes(' · ')) return joined
    const parts = text.split(' · ').map($t).join(' · ')
    return han.test(parts) ? joined : parts
  }
}
