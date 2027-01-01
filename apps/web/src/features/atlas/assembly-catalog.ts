import { isRecord, type IndexedProduct } from '../../platform/products.ts'
import type { Pair, ModelData } from '@partscope/fit/types'
import { modelJSON } from '@partscope/renderer/remote'
import { microscope } from '@partscope/renderer/microscopy'
import { replaceCatalog } from '../../platform/data.ts'
export async function refreshAssemblies(signal: AbortSignal) {
  const { loadCatalog } = await import('../../platform/http.ts')
  replaceCatalog((await loadCatalog(signal)).products)
  return true
}
interface ImageSource {
  image?: string
  localRef?: { sheet: string; index: number }
}
export interface MicroSource extends ImageSource {
  id: string
  title?: string
  origin?: string
  owner?: string
  url?: string
  detail?: string
  width: number
  height: number
}
type Region = {
  id: string
  label: string
  grade: string
  source: string
  description: string
  detail: string
  correspondence?: string
  points: Pair[]
}
interface Layer {
  id: string
  source: string
  name: string
  kind?: string
  crop: [number, number, number, number]
  caption: string
  regions: Region[]
}
export interface DieStudy {
  id: string
  name: string
  subtitle?: string
  orientation: string
  description: string
  relationship?: string
  layers: Layer[]
}
export interface OpticsRecord {
  microscopy: DieStudy[]
  sources: MicroSource[]
}
type AssemblyData = Pick<ModelData, 'components' | 'finishes' | 'lighting'> & {
  print?: ModelData['print'] & { url?: string; model?: string }
}
type Owner = Pick<IndexedProduct, 'id' | 'ink'> & { _bundle?: IndexedProduct['_bundle'] }
export function opticsSources<S extends ImageSource, D>(
  p: Owner,
  study: { microscopy: D[]; sources: S[] },
  studio = import.meta.env?.MODE === 'studio',
) {
  if (!study?.microscopy || !study?.sources) throw Error('当前型号没有可用的显微分区资料')
  return {
    ...study,
    sources: study.sources.map((source): S & ImageSource => {
      const ref = source.localRef
      if (
        studio &&
        ref &&
        /^ink-[0-9a-f]{14}$/.test(ref.sheet) &&
        Number.isSafeInteger(ref.index) &&
        ref.index >= 0
      ) {
        const image = p.ink?.[ref.sheet + '-' + ref.index]
        if (image) return { ...source, image }
        if (p._bundle) return source
        return {
          ...source,
          image: '/api/crew/' + encodeURIComponent(p.id) + '/ink?sheet=' + ref.sheet + '&image=' + ref.index,
        }
      }
      return source
    }),
  }
}
function studyData(value: unknown): OpticsRecord {
  if (
    !isRecord(value) ||
    !Array.isArray(value.microscopy) ||
    !Array.isArray(value.sources) ||
    !value.sources.every((src: unknown) => isRecord(src) && typeof src.id === 'string') ||
    !value.microscopy.every(
      (die: unknown) =>
        isRecord(die) &&
        typeof die.id === 'string' &&
        typeof die.name === 'string' &&
        Array.isArray(die.layers) &&
        die.layers.every(
          (layer: unknown) =>
            isRecord(layer) &&
            Array.isArray(layer.crop) &&
            layer.crop.length === 4 &&
            layer.crop.every(Number.isFinite) &&
            Array.isArray(layer.regions) &&
            layer.regions.every(
              (region: unknown) =>
                isRecord(region) &&
                Array.isArray(region.points) &&
                region.points.every(
                  (pt: unknown) => Array.isArray(pt) && pt.length === 2 && pt.every(Number.isFinite),
                ),
            ),
        ),
    )
  )
    throw Error('Invalid microscopy record')
  return { microscopy: value.microscopy, sources: value.sources }
}

export function readAssembly(p: IndexedProduct, signal: AbortSignal, kind: 'model'): Promise<AssemblyData>
export function readAssembly(p: IndexedProduct, signal: AbortSignal): Promise<OpticsRecord>
export async function readAssembly(
  p: IndexedProduct,
  signal: AbortSignal,
  kind: 'model' | 'optics' = 'optics',
) {
  if (kind === 'optics' && p.scripted && p.study) return opticsSources(p, studyData(p.study))
  if (kind === 'optics' && p.scripted && p.viewerUrl) {
    const entry = await modelJSON(p.viewerUrl, signal)
    if (!isRecord(entry) || !entry.study) throw Error('当前模型未附显微资料')
    return opticsSources(p, studyData(entry.study))
  }
  const local = kind === 'optics' && !!p.optics && microscope(p) === p.optics
  const api = !local
    ? 'factory/' + p.id + '?rev=' + p.assembly?.rev
    : 'optics/' + p.optics?.id + '?rev=' + p.optics?.rev
  const url = local ? p.opticsUrl : p.assemblyUrl
  const d: unknown = url
    ? await modelJSON(url, signal)
    : await fetch('/api/' + api, { signal, cache: 'no-store' }).then((r) => {
        if (!r.ok) throw Error('工坊数据已更新，请刷新后重试')
        return r.json()
      })
  if (!isRecord(d)) throw Error('Invalid model data')
  if (local) {
    if (d.sku !== p.sku || d.product !== p.id) throw Error('研究型号已变更，请核对产品批次')
    return studyData(d)
  }
  if (!d.ready || !isRecord(d.receipt) || d.receipt.asset !== p.assembly?.hash)
    throw Error(
      Array.isArray(d.issues) && typeof d.issues[0] === 'string'
        ? d.issues[0]
        : '装配证明已变化，请从工坊重新检入',
    )
  if (kind === 'optics') return studyData(d)
  if (
    !Array.isArray(d.components) ||
    !d.components.every((c: unknown) => isRecord(c) && typeof c.id === 'string')
  )
    throw Error('Invalid assembly components')
  return d as AssemblyData
}
