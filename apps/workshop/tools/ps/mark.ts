import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { localAsset } from './product-view.ts'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { root } from '../../engine/util.ts'

// Optional presentation metadata. Neither a missing mark nor an absent
// station checkout should stop the workshop from previewing or publishing.
export async function markNotice(
  product: string | { brand: string; id?: string; coBrands?: string[]; cn?: string },
  site = resolve(root, '../web'),
  custom = false,
) {
  const src = join(site, 'src/branding')
  const item = typeof product === 'string' ? { brand: product, id: '' } : { ...product, id: product.id ?? '' }
  let current = item.brand || '品牌未填写'
  try {
    const { productBrands }: typeof import('../../../web/src/branding/brand-key.ts') = await import(
      pathToFileURL(join(src, 'brand-key.ts')).href
    )
    const marks: Record<string, { textOnly?: boolean; cn?: string; file?: string; w?: number }> = JSON.parse(
      await readFile(join(src, 'brands.json'), 'utf8'),
    )
    const entries = productBrands(item, marks)
    const missing: string[] = []
    if (!entries.length && !custom) missing.push(current)
    for (const [i, { name, key }] of entries.entries()) {
      if (!i && custom) continue
      current = name
      const mark = Object.hasOwn(marks, key) && marks[key]
      if (!mark) {
        missing.push(name)
        continue
      }
      if (mark.textOnly === true && !mark.file && typeof mark.cn === 'string') continue
      if (!mark.file || !/^[\w.-]+\.(svg|webp|png|jpe?g)$/i.test(mark.file) || !((mark.w ?? 0) > 0))
        throw Error('文件名或显示宽度无效')
      await sharp(await readFile(join(src, 'marks', mark.file)))
        .resize(48, 28, { fit: 'inside' })
        .raw()
        .toBuffer()
    }
    if (missing.length)
      return (
        '品牌标识 · ' +
        missing.join('、') +
        ' 尚未登记，详情页将显示文字。请在 apps/web/src/branding/brands.json 和 marks 中补齐。'
      )
  } catch {
    return (
      '品牌标识 · ' +
      current +
      ' 的图鉴配置或图像无法读取，请核对 apps/web/src/branding/brands.json 和 marks。'
    )
  }
}

// Trial and release must read the same version of the package's own artwork.
// Brand data is optional. A bad supplemental file falls back to the registry.
export async function productMark(
  dir: string,
  p: { brandWidth?: number; brandNameCN?: string },
  save: (name: string, data: Buffer) => string | Promise<string>,
) {
  if (!existsSync(resolve(dir, 'vendor.webp'))) return
  let data: Buffer
  try {
    data = localAsset(dir, 'vendor.webp')
    const image = sharp(data)
    if ((await image.metadata()).format !== 'webp') return
    await image.resize(48, 28, { fit: 'inside' }).raw().toBuffer()
  } catch {
    return
  }
  const width = Number(p.brandWidth)
  return {
    src: await save('vendor.webp', data),
    cn: p.brandNameCN || '',
    width: width > 0 && Number.isFinite(width) ? width : 84,
  }
}
