import { $t } from '@partscope/i18n'
import type { BuildConfig, HardwareProduct } from '@partscope/fit/types'
import { roles } from '@partscope/fit/inventory'
import { encode, sanitize } from '@partscope/fit/selection'
import type { Subject } from '../../shared/feedback-draft.ts'

/** Allow a reproducible public build only when the entire selection is in the public catalog. */
export function publicBuild(input: BuildConfig, products: HardwareProduct[]): Subject | undefined {
  const config = sanitize(input)
  const catalog = new Map(
    products
      .filter(
        ({ _bundle, draft, trial }) => !draft && !trial && 'scope' in _bundle && _bundle.scope === 'public',
      )
      .map((p) => [p.id, p]),
  )
  const ids = roles.flatMap((r) => (config[r] ? [config[r]] : []))
  for (const rows of [config.gpus, config.cards, config.disks, config.adapters, config.fans, config.rotors]) {
    for (const row of rows ?? []) ids.push(row.id)
  }
  for (const row of config.rotors ?? []) ids.push(row.host)
  if (!ids.length || ids.some((id) => !catalog.has(id))) return
  const key = config.chassis || config.board || config.gpu || ids[0]
  const main = key ? catalog.get(key) : undefined
  if (!main) return
  return {
    type: 'build',
    name: [main.brand, main.name].map((v) => $t(v)).join(' '),
    url: 'https://partscope.madtom.us/' + encode(config),
  }
}
