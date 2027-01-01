import type { StockItem } from './types.ts'
import type { GLTF } from '@gltf-transform/core'
import type { Project } from '../project-types.ts'
import type { Library } from '../library.ts'
import { readHeader } from '../glb.ts'
import { stored } from '../stock/registry.ts'
import { hash } from '../util.ts'

// Normalisation deliberately strips source names, notes and paths. Only a
// closed vocabulary of finishes may cross that boundary, in primitive order.
const ids: Record<string, string> = {
  'brushed graphite': 'blackAnodized',
  'groove bed': 'anodized',
  'inner machining': 'aluminium',
  'unobserved underside': 'polymer',
  'thermal interface': 'rubber',
  'laminate core': 'fr4Cut',
  'exposed laminate': 'fr4Cut',
  'plated rim': 'copperRing',
  'soldered lead': 'solder',
  wetting: 'solder',
  'embossed ink': 'ink',
  seal: 'foil',
  'drawn shoulder': 'paint',
  'screw seat': 'paint',
  'pressed lid': 'paint',
  'pressed line': 'paint',
  'black oxide': 'blackAnodized',
  'drive bottom': 'paint',
  'M3 bosses': 'nickel',
  'clinch collar': 'steel',
  phosphate: 'paint',
  'pressed floor': 'paint',
  'powder coat · sides': 'paint',
  'rolled end': 'paint',
  'socket flange': 'paint',
  'edge lip': 'paint',
  'FR4 bevel': 'fr4Cut',
  'edge chamfer': 'fr4Cut',
  FR4: 'fr4',
  'FR-4': 'fr4',
  'milled laminate': 'fr4Cut',
  Mask: 'mask',
  'mask-front': 'mask',
  'mask-back': 'mask',
  'solder resist': 'mask',
  'PTH copper': 'copper',
  'Ground shield A': 'copper',
  'Ground shield B': 'copper',
  'South N-1 A': 'copper',
  'South N-1 B': 'copper',
  'Contact Au': 'hardGold',
  gold: 'hardGold',
  'Ground I-bar': 'groundGold',
  'LCP shoulder': 'connector',
  'LCP guides': 'connector',
  'LCP blade': 'connector',
  'LCP key': 'connector',
  'LCP keys': 'connector',
  ferrite: 'ferrite',
  nickel: 'nickel',
  laminate: 'packageBase',
  'mould compound': 'mould',
  'coated foil': 'foil',
  'ceramic base': 'ceramic',
  'nickel electrode': 'nickel',
  'tin terminal': 'solder',
  'tin common output': 'solder',
  'tin thermal pad': 'solder',
  'LED aperture': 'frosted',
  'opal diffuser': 'frosted',
  'guide ink': 'ink',
  'LED cathode finish': 'pin',
  'white anodized': 'anodized',
  'diamond cut': 'cnc',
  'black fascia': 'blackAnodized',
  orientation: 'ink',
  'ceramic carrier': 'ceramic',
  leadframe: 'pin',
  'iron powder': 'ferrite',
  'frame PBT ABS GF30': 'polymer',
  'Sterrox LCP GF30': 'blade',
  'impeller PBT': 'blade',
  'fan frame': 'polymer',
  'fan silicone': 'rubber',
  'brass insert': 'nickelBrass',
  'package edge': 'carrierEdge',
  'fine carrier': 'carrier203',
  'blue carrier': 'carrier202',
  'die shoulder': 'dieFillet',
  'package index': 'groundGold',
  'micro ceramic': 'ceramicChip',
  'organic substrate': 'packageBase',
  mould: 'mould',
  'post-reflow alloy': 'solder',
  'marked encapsulant': 'ink',
  'lid flange': 'lid',
  'stamped lid': 'lid',
  'orientation dot': 'ink',
  'surface artwork': 'ink',
  charcoal: 'mould',
  polymer: 'polymer',
  tin: 'solder',
  aluminium: 'aluminium',
  steel: 'steel',
  'brushed aluminium': 'brushed',
  solder: 'solder',
  copper: 'copper',
  ceramic: 'ceramic',
  silicon: 'silicon',
  pin: 'pin',
  acrylic: 'pmma',
  glass: 'glass',
}
Object.assign(ids, {
  'BL099 charcoal mould': 'polymer',
  'BL099 recessed joint': 'connector',
  'BL099 rotor': 'blade',
  'BL099 channel': 'connector',
  'BL099 strut facet': 'polymer',
  'BL099 wire': 'rubber',
  'BL099 radiator pad': 'rubber',
  'BL099 speed cap': 'polymer',
  'side label': 'foil',
  'fan label': 'foil',
  'rotor label': 'foil',
  'Sterrox ribs': 'blade',
  'rotor collar': 'blade',
  'SL opaque frame': 'polymer',
  'SL motor housing': 'polymer',
  'SL silver washer': 'polished',
  'SL brushed rim': 'brushed',
  'SL mould seam': 'connector',
  'SL internal mirror': 'polished',
  'SL dark glass': 'smoke',
  'SL edge lens': 'smoke',
  'SL translucent PC': 'blade',
  'SL front guide': 'frosted',
  'SL side guide': 'frosted',
  'SL annular guide': 'frosted',
  'hard contact': 'hardGold',
  'copper land': 'copper',
  'solder fillets': 'solder',
  mark: 'ink',
  'nickel plating': 'nickel',
  'heat spreader': 'anodized',
  'cast rail': 'anodized',
  'rail return': 'anodized',
  'outer rim': 'anodized',
  'front plaque': 'brushed',
  'pin bases': 'anodized',
  'pin fins': 'anodized',
  'thermal webs': 'anodized',
  'parallel fins': 'anodized',
  'recessed shoulders': 'anodized',
  'corner seat': 'anodized',
  'machined D-pad': 'cnc',
  'metal insert': 'nickel',
  'black backplate': 'blackAnodized',
  pressing: 'pressedAl',
  'exposed test lands': 'copper',
  'edge window resist': 'mask',
  'clipped film': 'foil',
  'mask return': 'mask',
  'folded tab': 'steel',
  'turned seat': 'nickel',
  'exposed lip': 'cnc',
  'satin lid': 'pressedAl',
  'rolled rail': 'pressedAl',
  'brushed face': 'brushed',
  'extrusion web': 'anodized',
  'black oxide cross head': 'blackAnodized',
  'perimeter gasket': 'rubber',
  'folded frame': 'pressedAl',
  'top pan': 'pressedAl',
  'panel return': 'pressedAl',
  'bottom pan': 'pressedAl',
  'end flange': 'pressedAl',
  'folded spring': 'steel',
  'spring arm': 'steel',
  'spring stamp': 'steel',
  'vent lip': 'pressedAl',
  'flanged rail': 'pressedAl',
  'mounting saddle': 'pressedAl',
  countersink: 'cnc',
  'port bezel': 'connector',
  'end return': 'pressedAl',
})
for (let i = 1; i <= 16; i++) ids['authorized print ' + i] = 'foil'
const allowed = new Map(Object.entries(ids))
type FinishMap = readonly (string | null)[]
const memo = new Map<string, FinishMap>()
export function stockFinish(lib: Library, r: Pick<StockItem, 'id' | 'model' | 'original'>) {
  const tag = r.model + '-' + r.original
  const cached = memo.get(tag)
  if (cached) return cached
  let finishes: (string | null)[] = []
  try {
    if (r.original && r.id.startsWith('local.')) {
      const master = readHeader(lib.get(r.model)).desc,
        source = readHeader(lib.get(r.original)).desc
      // Only single bodies with stable material factors can be mapped by index.
      const a = source.meshes?.[0]?.primitives,
        b = master.meshes?.[0]?.primitives
      if (source.meshes?.length === 1 && a && b && a.length === b.length)
        finishes = a.map((p, i) => {
          const target = b[i]?.material
          const from = p.material == null ? undefined : source.materials?.[p.material],
            to = target == null ? undefined : master.materials?.[target]
          if (!from?.name || !to) return null
          const fields = (mat: GLTF.IMaterial) => {
            const x = mat.pbrMetallicRoughness || {}
            return [x.baseColorFactor, x.metallicFactor, x.roughnessFactor]
          }
          return hash(fields(from)) === hash(fields(to)) ? allowed.get(from.name) || null : null
        })
    }
  } catch {
    /* Source may be a CAD file. Never infer finish from its filename. */
  }
  const record = Object.freeze(finishes)
  const oldest = memo.keys().next()
  if (memo.size >= 384 && !oldest.done) memo.delete(oldest.value)
  memo.set(tag, record)
  return record
}
export function finishTable(lib: Library, doc: Project, { base = false } = {}) {
  const records: Record<string, FinishMap> = {}
  for (const item of doc.stock?.locks || []) {
    const r = stored(lib, item.key, false)
    if (r.model === item.model) {
      const map = stockFinish(lib, r)
      if (map.some(Boolean)) records[r.model] = map
    }
  }
  const im = doc.factory?.imprint
  if (!base && im?.asset && im.asset === doc.model?.hash) {
    for (const t of im.coatings || []) {
      const roles = records[t.stockModel]
      if (!roles) continue
      records[t.stockModel] = roles.map((v, j) => (j === t.front || t.shell.includes(j) ? t.material : v))
    }
  }
  return records
}
