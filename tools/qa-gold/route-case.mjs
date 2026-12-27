import { ModelStore, readInstalled } from '@partscope/store'
import { inventory, resolveConfig } from '@partscope/fit/inventory'
import { evaluate, sanitize } from '@partscope/fit/selection'
const store = new ModelStore(),
  cat = store.catalog()
store.close()
const all = cat.products ?? cat.items ?? cat,
  index = inventory(all)

const cfg = resolveConfig(
  index,
  sanitize({
    board: 'mpg-z890i-edge-ti-wifi',
    cpu: 'core-ultra-5-225f',
    memory: 'rog-ddr5-rgb-6000-48gb-24gbx2-20-a513a2c71bed46',
    drive: 's990-2tb-bare',
    gpu: 'pro6000',
    cooler: 'g360-atmos-ii-pro-gold',
    psu: 'fsp-hydro-ti-pro-1000w',
    chassis: 'masterframe-400-mesh-gold',
    second: 's990-2tb-bare',
    secondSlot: 'M2_4',
    pumpTurn: 3,
    fans: [
      ['bottom-120-a', 'sl-inf-r120b', 1],
      ['bottom-120-b', 'sl-inf-r120b', 1],
      ['bottom-120-c', 'sl-inf-r120b', 1],
    ],
  }),
)
const model = (k, r) => {
  const v = r[k]?.product?.viewerUrl
  return v ? JSON.parse(readInstalled(v)) : {}
}
import { powerLines, waterLines, routingSpace } from '@partscope/fit/routing'
import { plan } from '@partscope/fit/placement'
import { Vector3 as V } from 'three'
export function fullSetup(changes = {}) {
  const c = { ...cfg, ...changes },
    s = evaluate(index, c),
    assets = {
      board: model('board', s.rows),
      psu: { ...model('psu', s.rows), anchors: { center: new V(-2.58306, 0, 0.175) } },
      cooler: {},
      gpu: {},
      cpu: {},
      memory: {},
      fan: {},
    }
  for (const u of s.fit.rotors || []) if (!u.reason && !u.off) assets[u.assetKey] = {}
  const p = plan(s, assets, c)
  const world = routingSpace(s, p, assets),
    lines = [...waterLines(s, p, c), ...powerLines(s, p, assets, c)]
  return { c, s, p, world, lines, assets }
}
