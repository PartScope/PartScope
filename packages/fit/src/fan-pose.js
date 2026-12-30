import { Vector3, Quaternion, Matrix4 } from 'three'
import { adjacentFanCheck } from './fan-neighbors.js'

// Identical poses for the static trial, viewport and outlet positions.
// A seat can clamp against either side of a bracket. Its normal always
// points INTO the installed frame. Airflow is defined relative to the case.
const axis = new Vector3(0, 0, 1)
const vector = (a) => new Vector3(...a).normalize()
const twist = (turns) => new Quaternion().setFromAxisAngle(axis, (Math.PI * (turns || 0)) / 2)
export const inletAway = (seat) => !!seat.exhaust !== !!seat.outside
export const removedFanKeys = (choice, info) =>
  choice?.detachKeys && Array.isArray(info?.removableKeys) ? [...info.removableKeys] : []

export function fanBounds(seat, info, width, thickness) {
  if (!info?.diameter && seat.pattern && seat.installedSpan) return [...seat.installedSpan]
  const axes = new Matrix4().makeRotationFromQuaternion(caseFanQuaternion(seat, info)).elements
  return [0, 1, 2].map((i) =>
    Number(
      ((Math.abs(axes[i]) + Math.abs(axes[i + 4])) * width + Math.abs(axes[i + 8]) * thickness).toFixed(6),
    ),
  )
}

export function caseFanQuaternion(seat, info) {
  const target = vector(seat.into)
  if (!inletAway(seat)) target.negate()
  return new Quaternion()
    .setFromUnitVectors(vector(info.inlet || [0, 0, 1]), target)
    .multiply(twist(seat.quarter))
}

export function rotorQuaternion(item) {
  const z = vector(item.inlet),
    y = vector(item.up),
    x = y.clone().cross(z).normalize()
  return new Quaternion()
    .setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
    .multiply(twist(item.choice.quarter))
    .multiply(new Quaternion().setFromUnitVectors(vector(item.info.inlet || [0, 0, 1]), axis))
}

// Keep the static table package-local. This also lets an added or upgraded
// peer bring evidence for older hosts, without exposing private SKUs.
function solvePair(first, second, normal) {
  for (const info of [first.info, second.info]) {
    if (!info.fanPairs) continue
    const report = adjacentFanCheck(info.fanPairs, first, second, normal)
    if (report.state !== 'unknown') return report
  }
  return { state: 'unknown' }
}
function mounted(unit) {
  const { row, choice, info, site, seat } = unit
  return {
    product: row?.product,
    center: site ? unit.hub : seat.hub,
    info,
    rot: site ? rotorQuaternion(unit) : caseFanQuaternion(seat, info),
    bare: !!choice.bare,
    removedKeys: removedFanKeys(choice, info),
  }
}
export function fanContact(first, second) {
  const a = first.site || first.seat,
    b = second.site || second.seat
  if (!a || !b || !first.info || !second.info || a.owner === 'cooler' || b.owner === 'cooler') return
  const spacing = first.info.diameter
  if (
    !spacing ||
    spacing !== second.info.diameter ||
    !a.into?.every((v, i) => v === b.into?.[i]) ||
    Math.abs(Math.hypot(...a.at.map((v, i) => v - b.at[i])) - spacing) > 0.005 ||
    Math.abs(a.into.reduce((s, x, i) => s + x * (a.at[i] - b.at[i]), 0)) > 0.005
  )
    return
  const report = solvePair(mounted(first), mounted(second), a.into)
  if (report.state === 'clear') return
  const title = a.label + ' 与 ' + b.label
  if (report.state === 'unknown')
    return {
      level: 'check',
      title: title + ' 需核对边缘',
      detail: '相邻孔组的间距与扇框标称尺寸相同。这对风扇缺少当前转角的实模记录，请检查边框、锁键与出线。',
      report,
    }
  const { kind, parts } = report
  const message = {
    rigid: ['bad', '风框相交', '请调整线位，或更换其中一只风扇。'],
    key: ['bad', '锁键相碰', '请调整线位，或在相关风扇的选项中拆下锁键。'],
    pad: ['check', '减振垫接触', '安装时请检查减振垫压缩量。'],
    wire: ['check', '出线受挤', '请调整线位或沿扇框线槽整理引线。'],
  }[kind]
  return {
    level: message[0],
    title: title + ' ' + message[1],
    detail: message[2] + '相关部件为 ' + parts.join('、') + '。',
    report,
  }
}
