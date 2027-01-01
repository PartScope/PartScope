import type { StageRecord } from './checkpoint.ts'
import type { Source } from '../project-types.ts'
// A dossier without a verified GLB can still be compared against the
// actual catalogued originals, even offline. Use only the version's images
// and reuse their existing display rasters. Never send raw source files.
import type { Library } from '../library.ts'
import sharp from 'sharp'
import { smallRaster } from './annotation-media.ts'

export async function referencePictures(lib: Library, r: Pick<StageRecord, 'id' | 'rev' | 'sources'>) {
  if (!r?.id || !r.rev || !r.sources?.length) return []
  const shots: { id: string; view: string; label: string; hash: string; aligned: boolean; image: string }[] =
    []
  try {
    const saved = lib.read(r.id, r.rev).doc,
      latest = lib.read(r.id).doc
    const eligible = new Set(latest.sources.filter((s) => !s.quarantine && !s.productionLog).map((s) => s.id))
    const captured = new Set(r.sources.map((s) => s.id))
    const options = saved.sources.filter(
      (s): s is Source & { display: string } =>
        !s.parent &&
        !s.quarantine &&
        !s.productionLog &&
        s.format === 'image' &&
        !!s.display &&
        ['photo', 'teardown'].includes(s.role) &&
        captured.has(s.id) &&
        eligible.has(s.id) &&
        lib.present(s.display) &&
        lib.present(s.hash),
    )
    const index = (s: Source) => Number(!!saved.align[s.id]) * 10 ** 10 + (s.width || 0) * (s.height || 0)
    options.sort((a, b) => index(b) - index(a))
    const selected: typeof options = [],
      used = new Set<string>()
    for (const view of ['front', 'back', 'bare', 'angle', 'side', 'detail']) {
      const s = options.find((s) => s.view === view && !used.has(s.hash))
      if (s) {
        selected.push(s)
        used.add(s.hash)
      }
      if (selected.length === 4) break
    }
    if (!selected.length && options[0]) selected.push(options[0])
    for (const s of selected)
      try {
        const image = await smallRaster(async () => {
          const img = sharp(lib.get(s.display), {
            limitInputPixels: 150000000,
            pages: 1,
            sequentialRead: true,
          })
          try {
            return await img
              .resize({ width: 1440, height: 1120, fit: 'inside', withoutEnlargement: true })
              .webp({ quality: 88, effort: 3 })
              .toBuffer()
          } finally {
            img.destroy()
          }
        })
        shots.push({
          id: s.id,
          view: s.view,
          label: s.label,
          hash: s.hash,
          aligned: !!saved.align[s.id],
          image: image.toString('base64'),
        })
      } catch {} // Do not lose the rest of a stage when one photo goes missing.
  } catch {
    return []
  }
  return shots
}
