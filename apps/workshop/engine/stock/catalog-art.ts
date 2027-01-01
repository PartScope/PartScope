// A portrait is derived from the assembled asset. The approval sheet is kept
// intact, including its original background, pose and inspection annotations.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { thumbnail } from './preview.ts'
import { recipe } from './catalog-pose.ts'
// Filter only the portrait copy. The delivery retains every interchangeable insert.
export async function assembledArt(model: Buffer, hidden?: readonly string[]) {
  if (!hidden?.length) return model
  const [{ NodeIO }, { ALL_EXTENSIONS }] = await Promise.all([
    import('@gltf-transform/core'),
    import('@gltf-transform/extensions'),
  ])
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  const doc = await io.readBinary(model),
    skip = new Set(hidden)
  for (const node of doc.getRoot().listNodes()) {
    const id = node.getExtras().partscopeId
    if (skip.has((typeof id === 'string' && id) || node.getName())) node.dispose()
  }
  return Buffer.from(await io.writeBinary(doc))
}
type ArtInput = { id: string; type?: number; category?: string; model: Buffer; hidden?: readonly string[] }
export async function catalogArt(
  site: string,
  { id, type, category, model, hidden }: ArtInput,
  warnings: string[] = [],
) {
  model = await assembledArt(model, hidden)
  const module = join(site, 'tools/portraits.ts')
  if (existsSync(module)) {
    try {
      const { portrait }: Pick<typeof import('../../../web/tools/portraits.ts'), 'portrait'> = await import(
        pathToFileURL(module).href
      )
      return { recipe, renderer: 'webgl', image: await portrait({ id, type, category, model }) }
    } catch (caughtReason) {
      const error = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      warnings.push('影棚渲染不可用，改用同机位离线渲染 · ' + error.message.slice(0, 130))
    }
  }
  return { recipe, renderer: 'cpu', image: await thumbnail(model, false, category ?? type) }
}
