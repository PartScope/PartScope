import type { StationRig } from './station.ts'
import type { FanSite } from '@partscope/fit/types'
import { readJSON as read } from './common.ts'
interface FanProof {
  site: string
  version: string
  fan: string
  targetPitch: number
  quarter: number
  thick: number
  hoodLift: unknown[]
  withoutCoverHits: unknown[]
  seatGap: number | null
}
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { validateFanSites } from '@partscope/fit/cooling-fans'
import { validateFinishes } from '@partscope/fit/finishes'
import { readHeader } from '../../engine/glb.ts'

// Trial and catalog deliveries go through the same named-material check.
// A historic frame keeps the options verified against its own GLB.
export function bindOptions(dir: string, rig: Partial<StationRig>, source: Buffer | (() => Buffer)) {
  const file = resolve(dir, 'finishes.json')
  const seats = resolve(dir, 'fan-sites.json')
  if (!existsSync(file) && !existsSync(seats)) return rig
  const { desc } = readHeader(typeof source === 'function' ? source() : source)
  if (existsSync(file)) rig.finishes = validateFinishes(read(file), desc.materials || [])
  if (existsSync(seats)) {
    const mounting = resolve(dir, 'rig.json')
    if (!rig.info && existsSync(mounting)) rig.info = read<StationRig>(mounting).info
    if (!rig.info) throw Error('风扇安装位缺少 rig.json 中的安装基准')
    const ids = new Set(
      (desc.nodes || [])
        .map((n) => n.extras?.partscopeId || n.name)
        .filter((id): id is string => typeof id === 'string'),
    )
    rig.info.fanSites = validateFanSites(read(seats), ids, rig.info)
    const proof = resolve(dir, 'proof/swap.json')
    if (existsSync(proof)) {
      const trials = read<{ trials: FanProof[] }>(proof).trials
      for (const s of rig.info.fanSites) {
        const hits = new Map<string, NonNullable<FanSite['samples']>[number]>()
        if (!Array.isArray(trials)) continue
        for (const t of trials) {
          if (
            t.site !== s.id ||
            !t.version ||
            !t.fan ||
            t.targetPitch !== s.pitch ||
            !Number.isInteger(t.quarter) ||
            !Number.isFinite(t.thick) ||
            t.quarter < 0 ||
            t.quarter > 3 ||
            !Array.isArray(t.hoodLift) ||
            !Array.isArray(t.withoutCoverHits)
          )
            continue
          const key = t.fan + '/' + t.version + '/' + t.thick
          const group = hits.get(key) || { id: t.fan, version: t.version, depth: t.thick, turns: [] }
          if (!t.hoodLift.length && !t.withoutCoverHits.length && t.seatGap !== null && t.seatGap < 0.05)
            group.turns.push(t.quarter)
          hits.set(key, group)
        }
        if (hits.size) s.samples = [...hits.values()]
      }
    }
  }
  return rig
}
