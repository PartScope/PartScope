import type { Library } from '../../engine/library.ts'
import type { LensMedia } from './station.ts'
interface LensAudit {
  id: string
  folder: string
  lib?: Library
  ink?: Record<string, string>
  study: {
    microscopy: { layers: { source: string; crop?: number[] }[] }[]
    sources: (LensMedia & { id: string; width: number; height: number })[]
  }
}
import sharp from 'sharp'
import { plateBytes } from '../../engine/package-plates.ts'
import { localAsset } from './product-view.ts'

// An annotation alone is not a readable image. Check stored bytes after the
// local edition has been written. This report does not change model gates.
export async function verifyLensAssets({ study, lib, id, folder, ink = {} }: LensAudit) {
  const rows = study?.microscopy || [],
    layers = rows.flatMap((d) => d.layers)
  const keys = new Set(layers.map((l) => l.source))
  const issues: { source: string; reason: string }[] = []
  const summary = {
    chips: rows.length,
    layers: layers.length,
    sources: keys.size,
    public: 0,
    local: 0,
    issues,
  }
  for (const key of keys) {
    try {
      const src = study.sources.find((s) => s.id === key)
      let buffer: Buffer
      if (src?.localRef) {
        const { sheet, index } = src.localRef
        const bundled = ink[sheet + '-' + index]
        if (bundled) buffer = localAsset(folder, bundled.replace(/^pkg:\//, ''))
        else if (lib) buffer = plateBytes(lib, id, new URLSearchParams({ sheet, image: String(index) }))
        else throw Error('Missing local image library')
      } else {
        if (!src?.image || !/^(?:\.\/(?:assets|models)\/|pkg:\/)/.test(src.image))
          throw Error('未绑定本机原片或可分发的图像')
        buffer = localAsset(folder, src.image.replace(/^pkg:\//, ''))
      }
      const img = sharp(buffer, { limitInputPixels: 120000000, failOn: 'error' })
      const { width, height } = await img.metadata()
      if (width !== src.width || height !== src.height) throw Error('图像尺寸与分区资料不一致')
      const data = await img.resize(80, 80, { fit: 'fill' }).removeAlpha().raw().toBuffer()
      if (!data.some((n) => n !== data[0])) throw Error('图像内容为空')
      if (
        layers.some((l) => {
          if (l.source !== key) return false
          const [x, y, w, h] = l.crop || []
          return (
            x == null ||
            y == null ||
            w == null ||
            h == null ||
            w <= 0 ||
            h <= 0 ||
            x < 0 ||
            y < 0 ||
            x + w > width + 0.5 ||
            y + h > height + 0.5
          )
        })
      )
        throw Error('图像裁切窗口越界')
      summary[src.localRef ? 'local' : 'public']++
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      summary.issues.push({ source: key, reason: e.message })
    }
  }
  return summary
}
