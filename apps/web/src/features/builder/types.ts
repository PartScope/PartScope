import { title } from '@partscope/fit/inventory'
import type { ComponentType } from 'react'
import type {
  BuildConfig,
  Evaluation,
  FanGroup,
  FanLines,
  HardwareRole,
  Inventory,
  InventoryRow,
  MemorySeats,
  RoutingSettings,
} from '@partscope/fit/types'
import type { Locale } from '@partscope/i18n'
import type { AssemblyStatus } from '@partscope/renderer/assembly/types'
import type { StudioPreset, StudioSettings } from '@partscope/renderer/assembly/sync'
import type { RouteReport } from './route-summary.ts'
import type useWiringTrial from './useWiringTrial.ts'

export const hardwareRole = (key: string): key is HardwareRole => Object.hasOwn(title, key)
export const partName = (key: string) => (hardwareRole(key) ? title[key] : key)
export type Panel = boolean | 'routing' | 'lighting'
export type DiskFocus = { id?: string; rack?: string; seat?: string; card?: string }
export type Choice =
  | HardwareRole
  | { role: 'gpu'; key?: string }
  | { role: 'fan'; slot?: string }
  | ({ role: 'second'; slot?: string } & Omit<DiskFocus, 'id'>)
export type Choose = (item: Choice) => void
export type Change = (next: BuildConfig) => void
export type PartIcon = ComponentType
export interface PhotoProps {
  row?: InventoryRow | null
  Icon: PartIcon
}
export interface PickerProps {
  config: BuildConfig
  index: Inventory
  result: Evaluation
  change: Change
  choose: Choose
  Photo: ComponentType<PhotoProps>
}
export type PanelReport = Pick<AssemblyStatus, 'config' | 'waiting'> & Partial<AssemblyStatus>
export type ProgressChannel = ReturnType<typeof import('./route-progress.ts').createRouteProgress>
export type Wiring = ReturnType<typeof useWiringTrial>
export type Adjust = (update: StudioSettings) => void
export interface SelectorProps extends Omit<PickerProps, 'Photo'> {
  active: HardwareRole
  initialRecent: boolean
  fanFocus: { id: string } | null
  diskFocus: DiskFocus | null
  gpuFocus: { key: string } | null
  edit: Change
  check: Panel
  setCheck: (panel: Panel) => void
  icons: Record<HardwareRole, PartIcon>
  studio: StudioPreset
  report: PanelReport | null
  openCamera: () => void
  openLights: () => void
  adjust: Adjust
  wiring: Wiring
  routeProgress: ProgressChannel
}
export interface WiringControls {
  locale: Locale
  routing: RoutingSettings
  update: (
    ...args:
      ['turns', string, number | '' | null] | [Exclude<keyof RoutingSettings, 'turns'>, string, string | null]
  ) => void
  plan: ReturnType<typeof import('@partscope/fit/fan-wiring').fanWiringState>
}
export interface TrialReport extends RouteReport<BuildConfig> {
  routingIssues?: readonly string[]
  fanLines?: FanLines
  fanTurns?: readonly { slot: string; quarter: number; reason?: string }[]
  screws?: { checks?: readonly { basis?: string }[] }
}
export interface SplitterOption {
  kind: 'splitter'
  candidate: BuildConfig
  group: FanGroup
  unknown: boolean
}
export interface Orientation {
  candidate: BuildConfig
  turn?: number
  radiator: boolean
  gpu: boolean
}
export interface RailMove {
  gpu: boolean
  id: string
  label: string
  offset: number
  change: boolean
  previous: number
}
export type MountOption = Orientation &
  ({ kind?: 'direction'; move?: never } | { kind: 'rail'; move: RailMove })
export type TrialOption = SplitterOption | MountOption

export function memoryPositions(json?: string): MemorySeats | undefined {
  if (!json) return
  const seats: MemorySeats = JSON.parse(json)
  return seats
}
