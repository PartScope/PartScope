// SPDX-License-Identifier: AGPL-3.0-only
import { msgText } from '@partscope/i18n'
import { english, getLocale } from '@partscope/i18n'
import type { Locale } from '@partscope/i18n'
const han = /[\p{Script=Han}]/u
const words: readonly (readonly [string, string])[] = [
  ['双路分线器', '2-way splitter '],
  ['分线器', 'Splitter '],
  ['机箱风扇集线器', 'Case fan hub'],
  ['风扇集线器', 'Fan hub'],
  ['前置', 'Front '],
  ['后置', 'Rear '],
  ['顶部', 'Top '],
  ['底部', 'Bottom '],
  ['侧面', 'Side '],
  ['冷排', 'Radiator '],
  ['风扇', 'Fan '],
  ['机箱', 'Case '],
  ['原装', 'Stock '],
  ['散热器', 'Cooler '],
  ['出线', 'Lead '],
  ['电源', 'PSU '],
  ['主板', 'Board '],
  ['显卡', 'GPU '],
  ['背线', 'Rear '],
  ['上方', 'Above '],
  ['下方', 'Below '],
  ['穿线孔', 'Grommet '],
  ['左上', 'Upper left '],
  ['右上', 'Upper right '],
  ['左下', 'Lower left '],
  ['右下', 'Lower right '],
  ['（', '('],
  ['）', ')'],
  ['，', ', '],
  ['。', '. '],
]
export function wiringLabel(locale: Locale, label: string | null | undefined, fallback: string) {
  if (!label) return fallback
  if (locale === 'zh-CN' || !han.test(label)) return label
  const translated = english(String(label))
  if (!han.test(translated) && translated.trim()) return translated
  let text = String(label)
  for (const [cn, english] of words) text = text.replaceAll(cn, english)
  if (han.test(text))
    return fallback && !han.test(fallback)
      ? fallback
      : text
          .replace(/[\p{Script=Han}]+/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim() || '—'
  return text.replace(/\s+/g, ' ').trim()
}
export const routeLabel = (text: string | undefined, fallback: string) =>
  wiringLabel(getLocale(), text, fallback)
const reasons: readonly (readonly [string, string])[] = [
  ['无法完整通过指定穿线孔', 'Cannot pass through the required opening'],
  ['缺少实际导线轨迹', 'Individual conductor paths unavailable'],
  ['指定孔位未整束通过', 'Some conductors missed the required opening'],
  ['当前配置没有可供指定的引线', 'No matching lead in this build'],
  ['当前布局没有该穿线孔', 'No matching opening in this layout'],
  [
    '该角度与安装孔、卡扣或固定线束不匹配',
    'This angle conflicts with mounting holes, clips or fixed connectors',
  ],
  ['管线计算失败，清单已保留。', 'Routing failed. The parts list was kept. '],
  ['当前机箱没有可用的风扇 Hub', 'No available case hub'],
  ['合计负载超过', 'Total load exceeds '],
  ['无法接入 Hub 的测速端', 'Cannot use the RPM port on the hub'],
  ['没有符合针脚和电流要求的空闲 Hub 接口', 'No free hub socket matches the pins and current'],
  ['未识别的接线目标', 'Unknown connection'],
  [
    '四针测速口需接 PWM 风扇，当前无法回传转速，联动调速待核。',
    'A PWM fan is required for RPM feedback. Verify speed control.',
  ],
  ['测速口空置，无法回传转速。', 'No fan on the RPM port. No speed feedback.'],
  ['原测速支路已移除，请重新选择', 'RPM source removed. Choose another fan.'],
  ['只有两个输出端，请更换其中一把风扇的接法', 'has only two outputs. Move one fan to another connection.'],
  ['的另一端留空', 'has a spare output'],
  ['混接三针和四针风扇，调速模式需核对', 'Mixed 3/4-pin fans. Verify speed control.'],
  ['已占用或不支持机箱风扇', 'Header in use or incompatible'],
  ['已分给', 'assigned to '],
  ['，无法重复接入', ', unavailable for '],
  ['超出可用插座额定电流，请核对独立供电', 'exceeds header ratings. Check separate power.'],
  [
    '没有空闲的对应风扇插座，请核对分线器、测速支路与总电流',
    'No matching header. Check splitters, RPM source and load.',
  ],
  ['的电流信息不全，请核对实物与手册', 'Current rating incomplete. Check the hardware manual.'],
  [
    '默认全速，调速请优先选择可控风扇口',
    'Full speed by default. Choose a controllable header for speed control.',
  ],
  ['为兼用水泵插座，请核对调速模式', 'Shared pump header. Check speed control.'],
  ['无法接入', 'cannot use'],
  ['超过', 'exceeds'],
  ['合计', 'total'],
  [' 的 ', ' rated at '],
  ['折弯过急', 'Bend too tight'],
  ['无可行路径', 'No clear path'],
  ['无法绕开障碍物', 'No collision-free path'],
  ['无法避让', 'No clearance'],
  ['插头干涉', 'Plug interference'],
]
export function wiringReason(
  locale: Locale,
  detail: string | undefined,
  fallback = 'Check the selected connection and clearance.',
) {
  if (!detail) return ''
  if (locale === 'zh-CN') return detail
  let text = String(detail)
  if (!han.test(text)) return text
  for (const [cn, english] of reasons) text = text.replaceAll(cn, english)
  return wiringLabel(locale, text, fallback)
}
export type WiringFailure = {
  code: 'invalid' | 'missing' | 'opening' | 'angle' | 'unchecked' | 'failed' | 'issue' | 'error'
  id?: string
  detail?: string
  row?: { name?: string; connectionKey?: string }
}
export function failureText(locale: Locale, failure: WiringFailure) {
  const { code, row, id, detail } = failure
  const label = row ? wiringLabel(locale, row.name, row.connectionKey ?? '') : wiringLabel(locale, id, '')
  const messages = {
    invalid: msgText('builder.someSettingsAreNoLongerValidResetAnd'),
    missing: msgText('builder.thisLeadIsNoLongerPresentClearIts'),
    opening: msgText('builder.theSelectedOpeningWasNotReached'),
    angle: msgText('builder.theSelectedRotationIsUnavailable'),
    unchecked: msgText('builder.endpointOrDimensionsUnverified'),
    failed: msgText('builder.noClearPath'),
    issue: msgText('builder.wiringConstraintsNotMet'),
    error: msgText('builder.routingFailedTryAgain'),
  }
  return [label, wiringReason(locale, detail, messages[code]) || messages[code]].filter(Boolean).join(' · ')
}
