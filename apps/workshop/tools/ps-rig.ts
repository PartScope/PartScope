#!/usr/bin/env node
import type { StationProduct, StationRig, BuildInput } from './ps/station.ts'
// Full-resolution offline review. The only output file is the requested report.
import { dirname, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ModelStore } from '@partscope/store'
import { args, run, readJSON, output, writeJSON } from './ps/common.ts'
import { chassisFor } from './ps/chassis.ts'
import { localAsset } from './ps/product-view.ts'
import { inspectRig } from './ps/rig-inspection.ts'

const pub = fileURLToPath(new URL('../../web/public/', import.meta.url))
const summary = (list: { frame: string; part: string }[]) =>
  list.map(({ frame, part }) => frame + ' / ' + part)

run(async () => {
  const [[file], opt] = args('config out', '')
  if (!file || opt.help) {
    console.log('node tools/ps-rig.ts <product.json> [--config build.json] [--out inspection.json]')
    return
  }
  const dir = dirname(resolve(file))
  const p = readJSON<StationProduct>(file)
  if (p.category !== 'chassis') throw Error('需要机箱工位的 product.json')
  const { body: chassis, issues } = chassisFor(dir, p)
  if (!chassis) throw Error(issues.join('、'))
  const store = new ModelStore()
  let products: ReturnType<ModelStore['catalog']>['products']
  try {
    products = store.catalog().products
  } finally {
    store.close()
  }
  const rigFile = resolve(dir, 'rig.json')
  const rig = existsSync(rigFile) ? readJSON<StationRig>(rigFile) : products.find((x) => x.id === p.id)?.rig
  const result = await inspectRig({
    row: { type: 7, rig, chassis, id: p.id, name: p.name, brand: p.brand, url: chassis.manual },
    products,
    source: opt.config ? readJSON<BuildInput>(opt.config) : undefined,
    bytes: localAsset(dir, p.model),
    components: p.components,
    read: (url: string) => localAsset(pub, url),
  })
  if (opt.out) writeJSON(opt.out, result)
  const { id, caseProfile, layoutType, config, unplaced, board, gpu, psu } = result
  output({
    id,
    caseProfile,
    layoutType,
    config,
    unplaced,
    case: result.outside,
    board: board && { contacts: summary(board.frameContacts), boxes: board.envelopes },
    gpu: gpu && {
      contacts: summary(gpu.frameContacts),
      board: summary(gpu.boardContacts || []),
      psu: gpu.supply && summary(gpu.supply.contacts),
      panel: gpu.panelWithin30mm,
    },
    psu: psu && { contacts: summary(psu.frameContacts), board: summary(psu.boardContacts || []) },
    notes: result.warnings,
  })
})
