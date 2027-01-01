import type { RecipeKit } from './types.ts'
import type { MeshStandardMaterial } from 'three'
import * as T from 'three'
import { markMould } from '../studio/surface.ts'

// Render registered lettering separately from the body. Only one texture
// belongs to the current card; the glyphs share a material per ink family.
export function attachInk(k: RecipeKit, book = k.product.inkBook) {
  if (!book || book.product !== k.id || book.sku !== k.product.sku) return
  const map = k.load(book.product + '-ink-' + book.image.slice(0, 14))
  map.name = book.product + ' · TTF screen and laser markings'
  map.anisotropy = 12
  const placements = new Map(book.placements.map((t) => [t[0], t]))
  const types = new Map(book.table.map((t) => [t.key, t]))
  const layer = new Map<string, MeshStandardMaterial>()
  const audit: NonNullable<typeof k.settings.printed> = (k.settings.printed = [])
  function ink(area: string) {
    if (layer.has(area)) return layer.get(area)!
    const material = new T.MeshStandardMaterial({
      map,
      roughness: area === 'die' ? 0.47 : 0.68,
      metalness: area === 'die' ? 0.21 : 0,
      transparent: true,
      depthWrite: false,
      alphaTest: 0.018,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
    material.name = 'PartScope/transfer/' + area
    layer.set(area, material)
    return material
  }
  k.printAngle = (index: number | string) => placements.get(index)?.[6]
  k.imprint = (
    parent: T.Group,
    index: number | string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
  ) => {
    const place = placements.get(index)
    if (!place) return false
    const [, px, py, , , back, angle, key, kind] = place
    const art = types.get(key)
    // If a future board moves a site, omit the outdated label. The build
    // test independently verifies that there are no dropped or repeated sites.
    if (!art || Math.abs(x - px) > 0.025 || Math.abs(y - py) > 0.025 || w <= 0 || h <= 0) return false
    const turned = angle % 180 !== 0
    const tag = { index, key, kind, back, angle }
    const record = { ...tag, x, y, z, w, h, part: parent.name }
    if (kind === 'ddr') {
      const body = parent.children.find(
        (m): m is T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> =>
          m instanceof T.Mesh &&
          m.material instanceof T.MeshStandardMaterial &&
          ['gddr7-fbga266', 'micron-d8bzf'].includes(m.userData.profile) &&
          m.material.userData?.finish === 'mould',
      )
      if (!body || back || parent.userData.fbga?.angle !== angle) return false
      markMould(body.material, {
        map,
        code: key,
        box: [
          (art.x + 0.5) / book.width,
          1 - (art.y + art.h - 0.5) / book.height,
          (art.w - 1) / book.width,
          (art.h - 1) / book.height,
        ],
        extent: [turned ? h : w, turned ? w : h, 0.55],
      })
      body.userData.ink = tag
      audit.push({ ...record, z: body.position.z + 0.55, method: 'laser' })
      return true
    }
    const geometry = new T.PlaneGeometry(turned ? h : w, turned ? w : h)
    const uv = geometry.getAttribute('uv')
    for (let j = 0; j < uv.count; j++) {
      const s = (art.x + 0.5 + uv.getX(j) * (art.w - 1)) / book.width
      const t = (art.y + 0.5 + (1 - uv.getY(j)) * (art.h - 1)) / book.height
      uv.setXY(j, s, 1 - t)
    }
    const part = k.add(parent, geometry, ink(art.area), x, y, z)
    part.rotation.set(0, back ? Math.PI : 0, (-angle * Math.PI) / 180, 'YXZ')
    part.name = 'transfer/' + key + '/' + index
    part.userData.ink = tag
    audit.push({ ...record, method: 'film' })
    return true
  }
}
