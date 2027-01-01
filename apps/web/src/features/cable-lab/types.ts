// SPDX-License-Identifier: AGPL-3.0-only
import type { Locale } from '@partscope/i18n'
import type {
  Barrier,
  Bounds,
  CableTray,
  FanSocket,
  InstalledWire,
  Plug,
  RoutingSettings,
  RoutingWorld,
  Triple,
  Wire,
} from '@partscope/fit/types'
import type { SolveOptions } from '@partscope/fit/loom/corridor'
import type frames from './frames.json'

export type Side = 'f' | 'r'
export type Images = Record<Side, { image: string; z: string; meta: (typeof frames)[number]['images']['f'] }>
export type Preferences = Required<Pick<RoutingSettings, 'targets' | 'headers' | 'rpm' | 'windows'>>
export type LabLine = Wire & { id: string; family: string; rear?: boolean; deck?: boolean; split?: boolean }
export interface LabWire extends InstalledWire {
  line: LabLine
  connection?: string
  hubPort?: string
  seed?: number
  limit?: { radius: number }
}
export type FanWire = LabWire & { line: { slot: string } }
export interface Header extends FanSocket {
  amps: number
  source: string
  to: Triple
  toAxis: Triple
  plugs: Plug[]
}
export interface Socket extends Pick<Plug, 'at' | 'axis' | 'up'> {
  id: string
  amps: number
  source?: string
}
export interface HubPort extends Socket {
  label: string
  slots: string[]
}
export interface Bank {
  ports: Header[]
  hub: { ratedAmps: number; ports: HubPort[] }
}
export interface Connection {
  id: string
  label: string
  members: FanWire[]
  tach: string
  amps: number
  preferred?: string
  controlOnly?: boolean
  capacity?: number
  ports?: Record<string, HubPort>
  direct?: boolean
  split?: boolean
  seat?: Header
  header?: string
}
export type Seated = Connection & { seat: Header }
export interface LabScene {
  name: string
  world: RoutingWorld & { bounds: Bounds; obstacles: Barrier[]; tray: CableTray }
  sol: LabWire[]
  adapters?: {
    id: string
    tach: string
    header?: string
    volume: Barrier
    core: Triple
    axis: Triple
    side: Triple
  }[]
  junctions?: { center: Triple }[]
  check?: ReturnType<typeof import('@partscope/fit/loom/relax').audit>
}
export type Solution = Pick<LabScene, 'sol' | 'adapters' | 'junctions'>
export interface LabContext {
  thumb: string
  base: LabScene
  bank?: Bank | null
  images: Images
  old: Record<Side, string> | null
  live: LabScene
  applied: Preferences
  prefs: Preferences
  focus: string
  sel: string
  notice?: [string, string] | null
}
export interface SolveRequest extends Pick<LabContext, 'base' | 'bank' | 'prefs'> {
  locale?: Locale
}
export interface LabOptions extends SolveOptions {
  adapter?: number
  reverse?: number
  debugTrace?: boolean
  fresh?: boolean
  progress?: (line: string, j: number, total: number) => void
}
export type Attempt = [
  string,
  string | undefined,
  ReturnType<typeof import('@partscope/fit/loom/corridor').solveOne>['log'],
]
export type Trace = { line: string; id?: string; ok?: boolean; why?: string; debug?: Attempt[] }[]
export interface SolveResult {
  openingTooNarrow?: boolean
  d?: LabScene | null
  trace?: Trace
  errors: string[]
  alerts: string[]
}
export type SolveResponse =
  | { step: { line: string; j: number; total: number; m: number; max: number } }
  | { ready: Solution; trace?: Trace; alerts: string[]; elapsed: number }
  | { errors: string[]; elapsed?: number; alerts?: string[]; detail?: string }

export function mapPoint(fn: (i: 0 | 1 | 2) => number): Triple {
  return [fn(0), fn(1), fn(2)]
}

export function add(a: Triple, b: Triple, scale = 1): Triple {
  return mapPoint((i) => a[i] + b[i] * scale)
}
