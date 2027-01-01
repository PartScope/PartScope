import type { GLTF } from '@gltf-transform/core'
import type { ModelData, BoardProfile } from '@partscope/fit/types'
import { indexable } from '../../web/src/platform/products.ts'
// Refresh only the derived assembly mesh if an old package batched a
// removable cap (or its label) into a permanent board mesh.
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { socketCovers } from '@partscope/fit/cpu-seat'
import { buildFitAsset, removableOwners } from '../engine/stock/fit-asset.ts'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

function missing(bytes: Buffer, lids: string[]) {
  const glb = gunzipSync(bytes)
  const { nodes = [] }: GLTF.IGLTF = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  const keys = new Set(nodes.map((n) => n.extras?.partscopeId || n.name))
  return lids.filter((id) => !keys.has(id))
}

const [id, mode] = process.argv.slice(2)
if (!id || !mode || !['--check', '--apply'].includes(mode) || (id === '--all' && mode !== '--check'))
  throw Error('ps-fit-covers <id> --check | --apply, ps-fit-covers --all --check')
const store = new ModelStore()
try {
  const boards = indexable(store.catalog().products).filter(
    (p) => p.type === 0 && (id === '--all' || p.id === id),
  )
  if (!boards.length) throw Error('未找到在用主板 ' + id)
  for (const p of boards) {
    const m = store.files(p.id)
    const fit = m.entries.fit
    if (!fit) continue
    const file = (name: string) => readFile(join(store.location(m), name))
    const { data, profile } = m.entries.viewer
      ? await file(m.entries.viewer).then((b): { data: ModelData; profile?: BoardProfile } =>
          JSON.parse(b.toString('utf8')),
        )
      : p
    const owners = new Set(data?.components?.map((c) => c.id))
    const removable = removableOwners(p.rig?.info)
    const lids = [
      ...socketCovers(data, profile),
      ...removable,
      ...(profile?.drives || []).flatMap((d) => [d.cover, ...(d.coverParts || [])]),
    ].filter((x) => owners.has(x))
    const lost = missing(await file(fit), lids)
    if (!lost.length) continue
    console.log(p.id, m.version, '与插座分离', lost.join(', '))
    if (mode === '--check') continue
    const { asset, stats } = await buildFitAsset(
      await file(m.entries.geometry),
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
        await draft.put(fit, asset)
      },
      m.version,
    )
    if (next) console.log(p.id, next.version, stats)
  }
} finally {
  store.close()
}
