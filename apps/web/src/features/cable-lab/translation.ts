// SPDX-License-Identifier: AGPL-3.0-only
import { english as translate, formatMessage, getLocale, type MessageId } from '@partscope/i18n'

// Archived scenes contain compound labels, e.g. a hub name, a port, and RPM feedback.
// Match cable vocabulary first so board and builder terms cannot mask a longer label.
const modelLabels = [
  'cable.frontIO',
  'cable.frontAudio',
  'cable.radiatorTrio',
  'cable.radiatorRear',
  'cable.radiatorMiddle',
  'cable.radiatorFront',
  'cable.radiatorCpu',
  'cable.caseHub',
  'cable.upperRight',
  'cable.lowerRight',
  'cable.bottomRear',
  'cable.bottomFront',
  'cable.cpuSlot',
  'cable.upperFront',
  'cable.shroudFrontOpening',
  'cable.frontFanSlot',
  'cable.shroudRearOpening',
  'cable.displaySlit',
  'cable.underShroud',
  'cable.trayRailGap',
  'cable.frontMeshGap',
  'cable.lowerStrap',
  'cable.middleStrap',
  'cable.upperStrap',
  'cable.topStrap',
  'cable.trayEps',
  'cable.topFrontSlot',
  'cable.accessRight',
  'cable.underTrayGpu',
  'cable.topRearSlot',
  'cable.trayPsuGap',
  'cable.upperFrontFoot',
  'cable.lowerFrontFoot',
  'cable.upperRearFoot',
  'cable.lowerRearFoot',
  'cable.rearSlot',
  'cable.underCutout',
  'cable.pcieGap',
  'cable.upperRailTie',
  'cable.lowerRailTie',
  'cable.rearLowerRailTie',
  'cable.lowerPsuTie',
  'cable.rpmFeedback',
  'cable.pwmLead',
  'cable.pwmHub',
  'cable.internalExtension',
  'cable.radiatorChain',
  'cable.radiatorFan',
  'cable.shortLead',
  'cable.pwmBridge',
  'cable.endLink',
  'cable.frontPosition',
  'cable.psuShroud',
  'cable.top',
  'cable.bottom',
  'cable.secondaryOutput',
  'cable.rpmOutput',
  'cable.unknownOpening',
  'cable.openingTooNarrow',
  'cable.blocked',
  'cable.envelope',
  'cable.individualWires',
  'cable.missedOpening',
  'cable.freeRouting',
  'cable.noCompatiblePath',
] as const satisfies readonly MessageId[]

const names = new Map(modelLabels.map((id) => [formatMessage('zh-CN', id), formatMessage('en', id)]))
const token = new RegExp(
  [...names.keys()]
    .sort((a, b) => b.length - a.length)
    .map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|'),
  'gu',
)

// Only format a copy at a display boundary. The scene's original IDs remain solver inputs.
const han = /\p{Script=Han}/u
export function english(text: string) {
  if (!han.test(text)) return text
  // The shared formatter also recognizes numbered branches and rail slots.
  const exact = names.get(text) ?? translate(text)
  if (!han.test(exact)) return exact
  return translate(text.replace(token, (key) => names.get(key) ?? key).replaceAll('、', ', '))
}

export function modelText(text: string) {
  return getLocale() === 'en' ? english(text) : text
}
