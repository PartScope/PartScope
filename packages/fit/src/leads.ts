import type { Vector3, Quaternion } from 'three'
import type { Triple, Plug, ExitVariant, FanInfo, Wire, FanPose, FixedLead } from './types.ts'

export interface FanSocket {
  id: string
  amps?: number | null
  pins?: number
  usage?: string
  tach?: boolean
}
export interface FanHub {
  id: string
  label: string
  control?: string[]
  maxOutputWatts?: number | null
  ratedAmps?: number | null
  requiresPwmTach?: boolean
  ports: FanSocket[]
}
export interface FanChannel {
  slot: string
  slots?: string[]
  device?: string
  label: string
  owner?: string
  factory?: boolean
  location?: string
  amps?: number | null
  pins?: number | null
  bank: string[]
  board: string[]
  factoryPort?: string
  problem?: string
}
export interface FanWiring {
  fans: FanChannel[]
  hub?: FanHub | null
  occupied?: FanSocket[]
  ports?: FanSocket[]
}
export type FanLines =
  FanWiring | { fanWiring?: FanWiring; line?: { fanWiring?: FanWiring } }[] | undefined | null
export interface WiredFan extends FanChannel {
  explicit?: string
  hubPort?: string
  header?: string
  target?: string
  error?: string
}
export interface Splitter {
  header?: string
  id: string
  label: string
  usage?: string
  outputs?: number
  amps: number | null
  tach?: string
  source?: string
  ratingSource?: string
  note?: string
}
export interface FanGroup extends Splitter {
  members: WiredFan[]
  choices: string[]
  locked?: boolean
  header?: string
  controlOnly?: boolean
  error?: string
  direct?: boolean
  split?: boolean
  summary?: string
  capacity?: number | null
}

export interface FanPort extends FanSocket {
  defaultSpeed?: string
  seat: Vector3
  up: Vector3
  axis: Vector3
  at?: Triple | Vector3
  usage: string
  acceptsFan?: boolean
  type?: string
  volts?: number
  pitch?: number
  hub?: string
  sharedControl?: string | null
  label?: string
  source?: string
  slots?: string[]
  pwmTach?: boolean
  factory?: { slot: string }
  extensionLength?: number
}
export type HeaderPort = Omit<FanPort, 'at' | 'seat' | 'usage'> & {
  at: Vector3
  seat?: Vector3
  usage?: string
}
export type FanRail = NonNullable<NonNullable<FanInfo['lead']>['rail']>
export interface LeadFrame {
  center: Vector3
  rot: Quaternion
}
export interface FanCable {
  exits?: { offset: Triple; axis: Triple }[]
  offset?: Triple
  center?: Triple
  boot?: boolean
  outletCores?: Wire['outletCores']
  ribbon?: FixedLead['ribbon']
  bootEnd?: Triple
  bootSize?: Triple
  bootUp?: Triple
  chain?: { family: string; order: number; limit: number }
  spec?: string
  location?: string
  only?: string
  id?: string
  label?: string
  at?: Triple
  axis?: Triple
  origin?: Triple
  device?: string
  fixed?: Triple[]
  usage?: string
  limit?: number
  pitch?: number
  pins?: number
  volts?: number
  cores?: number
  amps?: number | null
  ratedAmps?: number
  startingCurrent?: number
  ampBasis?: string
  labelAmps?: number
  wireLength?: number
  length?: number
  lead?: number | FanInfo['lead']
  labelSource?: string
  ratingSource?: string
  lengthGrade?: string
  exitGrade?: string
  source?: string
  note?: string
  radius?: number
  minBendRadius?: number
  maxBendDegPer10?: number
  bendGrade?: string
  strainRadius?: number
  fromStraight?: number
  toStraight?: number
  exit?: Triple
  exitAxis?: Triple
  outletZones?: string[]
  hideWhenRouted?: string[]
  referenceEndpoints?: number
  extensionLength?: number
  extensionJoint?: { size: Triple; tolerance?: number }
  plug?: { size?: number[]; opening?: number[]; pitch?: number; type?: string }
  rail?: FanRail
}
export interface FanInput {
  module?: {
    center: Triple
    size: Triple
    rotation: number[]
    min: Triple
    max: Triple
    latches: FanRail['adapter']['latches']
    contacts: FanRail['adapter']['contacts']
    source: string
  }
  outlets?: Wire['outlets']
  ribbon?: FixedLead['ribbon']
  boot?: Plug
  trialTurn?: number
  frame?: FanPose & LeadFrame
  rail?: FanRail
  slot: string
  slots?: string[]
  owner: string
  usage: string
  lead: FanCable
  at?: Vector3 | null
  axis?: Vector3 | null
  location?: string
  device?: string
  ledAmps?: number
  factory?: boolean
  control?: string
  fromOwner?: string
  source?: string
  fanTurns?: ExitVariant[]
  problem?: string
  exitBridge?: boolean
  fixedOverlap?: number
  rim?: Triple
}
export interface FanOption {
  p: FanPort
  fit: { tip: Vector3; plug: Plug }
  priority: number
  span: number
  budget: number | null
}
export type FanLineBase = Omit<Partial<Wire>, 'amps' | 'cores'> & {
  amps?: number | null
  cores?: number | null
} & { kind: string; slot: string; owner: string; usage: string; family: string }
export type FanFailure = FanLineBase & { id: string; unavailable: string; unassessed: boolean }
export interface FanRequest {
  input: FanInput
  title: string
  base: FanLineBase
  options: FanOption[]
  failure?: FanFailure
  fail: (reason: string, unassessed?: boolean) => FanRequest & { failure: FanFailure }
  match?: FanOption
  hubNote?: string
}
