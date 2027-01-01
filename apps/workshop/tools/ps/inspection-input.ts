import type {
  AssemblyAsset,
  HardwareProduct,
  ModelData,
  ModelComponent,
  RigFields,
  BoardInfo,
} from '@partscope/fit/types'
import { indexable, isRecord } from '../../../web/src/platform/products.ts'
import { at } from '../../engine/coordinates.ts'

export type InspectionPart = Pick<ModelComponent, 'id' | 'label' | 'name' | 'kind'>
export type InspectionViewer = AssemblyAsset & { data: ModelData }
export type InspectionCandidate = Pick<HardwareProduct, 'id' | 'name' | 'type'> & {
  brand?: string
  assembly?: { hash?: string }
  _bundle?: { version: string }
}

// Unpublished candidates carry the mechanical description before the display
// index and package metadata are assigned. Complete only those index fields.
export function inspectionProduct(input: unknown): HardwareProduct {
  if (!isRecord(input)) throw Error('Invalid inspection catalog entry')
  if (input.rig !== undefined && !isRecord(input.rig)) throw Error('Invalid inspection rig')
  if (input._bundle !== undefined && !isRecord(input._bundle)) throw Error('Invalid inspection package')
  return at(
    indexable([
      {
        brand: '',
        tags: [],
        parts: [],
        specs: [],
        ...input,
        ...(input.rig ? { rig: { name: input.name, ...input.rig } } : {}),
        _bundle: { source: '', version: '', ...input._bundle },
      },
    ]),
    0,
  )
}

export function boardInfo(info?: RigFields): info is BoardInfo {
  return !!info && typeof info.socket === 'string' && typeof info.w === 'number' && typeof info.h === 'number'
}

export function inspectionViewer(bytes: Uint8Array): InspectionViewer {
  const viewer: InspectionViewer = JSON.parse(Buffer.from(bytes).toString('utf8'))
  if (!Array.isArray(viewer?.data?.components)) throw Error('Missing viewer components')
  return viewer
}
