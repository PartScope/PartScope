import { existsSync } from 'node:fs'
import type { BoardInfo } from '@partscope/fit/types'
import { readJSON } from './common.ts'
import { resolve } from 'node:path'
import { pcieSurveyIssues } from '@partscope/contract/pcie'

// Keep observations on the station. The fit library consumes just the
// measured values, constraints and part ids recorded in rig.json.
export function boardSlotFindings(dir: string, product: unknown, ids: Set<string>) {
  const file = resolve(dir, 'rig.json')
  if (!existsSync(file)) return ['缺 rig.json，须逐槽登记 PCIe 结构与障碍']
  const { info } = readJSON<{
    info?: Pick<BoardInfo, 'rules' | 'peg' | 'expansionSlots'> & {
      noExpansionSlots?: boolean
      slotEvidence?: string
    }
  }>(file)
  if (
    info?.noExpansionSlots === true &&
    info?.slotEvidence?.trim() &&
    !info.peg &&
    !info.expansionSlots?.length
  )
    return []
  const slots = info?.expansionSlots
  if (!Array.isArray(slots) || !slots.length)
    return ['缺 PCIe 逐槽量测。无插槽的主板须在 rig.info 声明 noExpansionSlots 与 slotEvidence']
  const findings = pcieSurveyIssues(slots, ids)
  const seats = info?.rules?.frame?.seats
  for (const s of slots) {
    if (!s?.id) continue
    const at = seats?.[s.id]?.at
    if (!Array.isArray(at) || at.length !== 3 || !at.every(Number.isFinite))
      findings.push(s.id + ' 缺 PCIe 实际插合基准')
    if (!s.survey?.trim?.()) findings.push(s.id + ' 缺 PCIe 开尾、拆盖和障碍量测依据')
  }
  return findings
}
