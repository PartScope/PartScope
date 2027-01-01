import { type Locale } from '@partscope/i18n/scene'
import type { ClassicFrame, ClassicPick, ClassicProduct, ClassicState } from '../classic-types.ts'
import type { InputOperations, Viewport } from './messages.ts'
import type {
  LedProfile,
  StageCommand,
  StageFrame,
  StageHit,
  StageModel,
  StagePlan,
  StageRemote,
  StageStatus,
} from './types.ts'

export interface ClassicUpdate {
  state: ClassicState
  tipHeight?: number
}
export interface PackageOptions extends Pick<StageRemote, 'covered' | 'casePose'> {
  pick: (hit: StageHit) => void
  hover: (hit: StageHit | null) => void
  blockers: Set<string> | null
  fallback: () => void
}
export type ClassicPayload = ClassicUpdate & {
  mode: 'classic'
  product: ClassicProduct
  transform?: ClassicState['transform']
}
export type PackagePayload = Pick<StageRemote, 'casePose' | 'covered' | 'blockers'> & {
  mode: 'package'
  source: string
  data: StageModel
}
export type PreviewPayload = ClassicPayload | PackagePayload
export type PreviewInit = Viewport &
  PreviewPayload &
  Pick<StageRemote, 'canvas' | 'base' | 'reduce' | 'probe'> & {
    profiles: Record<string, LedProfile>
    locale: Locale
  }

export interface PreviewInput extends InputOperations {
  init: PreviewInit
  act: StageCommand
  arrange: StagePlan
  capture: undefined
  action: string
  update: ClassicUpdate
  photo: undefined
  refreshOptics: ClassicProduct['optics']
}
export interface PreviewOutput {
  frame: StageFrame
  pick: StageHit
  hover: StageHit | null
  status: StageStatus
  blob: Blob
  captureFail: string
  classicFrame: ClassicFrame
  classicPick: Parameters<ClassicPick>
  classicHover: number
  visibilityGroups: number[][]
  ready: boolean | undefined
  save: { blob: Blob; name: string }
  error: string
}
