import type { HardwareProduct } from '@partscope/fit/types'
import { getObject } from '../remote.ts'
// TextureLoader needs an HTML image. Both workers decode the very same
// texture URLs with bounded concurrency and explicitly release bitmap storage.
export async function recipeImages(product: HardwareProduct, base: string, signal: AbortSignal) {
  const entries = Object.entries(product.recipe?.textures || {})
  const images: Record<string, ImageBitmap> = Object.create(null)
  const cancel = new AbortController()
  const release = () => {
    cancel.abort()
    for (const img of Object.values(images)) img.close()
  }
  const stop = () => cancel.abort(signal.reason)
  signal.throwIfAborted()
  signal.addEventListener('abort', stop, { once: true })
  async function next() {
    while (entries.length) {
      const [id, path] = entries.shift()!
      const url = new URL(path, base)
      const response = /\/objects\/[a-f0-9]{64}\./.test(url.pathname)
        ? new Response(await getObject(url.href, cancel.signal))
        : await fetch(url, { signal: cancel.signal })
      if (!response.ok) throw Error('材质加载失败 ' + response.status)
      // ImageBitmap ignores UNPACK_FLIP_Y_WEBGL. Flip exactly once here.
      const bitmap = await createImageBitmap(await response.blob(), {
        imageOrientation: 'flipY',
        premultiplyAlpha: 'none',
      })
      if (cancel.signal.aborted) {
        bitmap.close()
        cancel.signal.throwIfAborted()
      }
      images[id] = bitmap
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(entries.length, 3) }, next))
    signal.throwIfAborted()
    return { options: { base, images, createCanvas: () => new OffscreenCanvas(1, 1) }, release }
  } catch (error) {
    release()
    throw error
  } finally {
    signal.removeEventListener('abort', stop)
  }
}
