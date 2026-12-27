// Refresh only the derived assembly mesh if an old package batched a
// removable cap (or its label) into a permanent board mesh.
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { socketCovers } from '@partscope/fit/cpu-seat'
import { buildFitAsset, removableOwners } from '../engine/stock/fit-asset.mjs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

function missing(bytes, lids) {
  const glb = gunzipSync(bytes)
  const { nodes } = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  const keys = new Set(nodes.map((n) => n.extras?.partscopeId || n.name))
  return lids.filter((id) => !keys.has(id))
}

const [id, mode] = process.argv.slice(2)
if (!id || !['--check', '--apply'].includes(mode) || (id === '--all' && mode !== '--check'))
  throw Error('ps-fit-covers <id> --check | --apply, ps-fit-covers --all --check')
const store = new ModelStore()
try {
  const boards = store.catalog().products.filter((p) => p.type === 0 && (id === '--all' || p.id === id))
  if (!boards.length) throw Error('未找到在用主板 ' + id)
  for (const p of boards) {
    const m = store.files(p.id)
    if (!m.entries.fit) continue
    const file = (k) => readFile(join(store.location(m), m.entries[k]))
    const { data, profile } = m.entries.viewer ? JSON.parse(await file('viewer')) : p
    const owners = new Set(data?.components?.map((c) => c.id))
    const removable = removableOwners(p.rig?.info)
    const lids = [...socketCovers(data, profile), ...removable, ...(profile?.drives||[]).flatMap(d=>[d.cover,...(d.coverParts||[])])].filter((x) => owners.has(x))
    const lost = missing(await file('fit'), lids)
    if (!lost.length) continue
    console.log(p.id, m.version, '与插座分离', lost.join(', '))
    if (mode === '--check') continue
    const { asset, stats } = await buildFitAsset(
      await file('geometry'),
      'board',
      profile,
      removable,
      data,
    )
    if (missing(asset, lids).length) throw Error('装机模型仍缺可移除组件')
    const next = await revise(
      store,
      p.id,
      async (draft) => {
        await draft.put(m.entries.fit, asset)
      },
      m.version,
    )
    console.log(p.id, next.version, stats)
  }
} finally {
  store.close()
}
