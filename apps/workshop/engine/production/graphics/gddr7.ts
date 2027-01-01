import type { SurfaceStyle } from '../../stock/shape.ts'
// Mechanical comparison for 16 Gbit, 266-ball GDDR7. No pin functions.
// X is the 14 mm axis. Origin at the seating plane. The 2 mm interruption
// comes from photo registration. Joint radius and reflow height are estimates.
import { LatheGeometry, Vector2 } from 'three'
import { weld } from '@gltf-transform/functions'
import { io, readGLB } from '../../stock/shape.ts'
import { solids } from '../solids.ts'

export const gddr7Id = 'gddr7-fbga266'
export const gddr7Profile = {
  id: gddr7Id,
  version: '1.0.0',
  group: 'semiconductor',
  mount: 'smd',
  title: 'GDDR7 · 266 FBGA · 14 × 12 mm · 两组 7 × 19',
  footprint: 'FBGA-266_14x12_P0.73x0.75_C2.0',
  size: [14, 12, 1.1],
  pins: 266,
  pitch: 0.73,
  fit: {
    pitchMm: [0.73, 0.75],
    centralMm: 2,
    columns: 19,
    rowsPerHalf: 7,
    body: [13.93, 11.93],
    seating: 0.21,
  },
  sources: [
    {
      title: 'Micron GDDR7 Product Brief · 封装和两个方向的节距',
      url: 'https://assets.micron.com/adobe/assets/urn%3Aaaid%3Aaem%3A087330f6-6d71-4575-b622-cb10f20cdaf0/original/as/gddr7-product-brief.pdf',
      page: 2,
    },
    {
      title: 'Samsung GDDR7 · K4VAF325ZC-SC28 正反面照片',
      url: 'https://www.tomshardware.com/pc-components/gpus/what-is-gddr7-memory',
    },
    {
      title: 'Samsung K4VAF325ZC-SC32 · 266-FBGA 规格页存档图',
      url: 'https://i2hard.ru/upload/sprint.editor/566/iasck47tha69o0kife6g19ciju244t3j.jpg',
    },
  ],
  note: 'SC28 样片底面数出 266 球，中央两排中心距按照片估读 2 mm。包络和节距取同规格 GDDR7 参考，焊后外径、高度、塑封层厚为估计。未指定网络。',
}
export async function makeGddr7() {
  const { add, rect, write } = solids()
  // A reflowed joint has flattened ends, two wetting radii, and a convex waist.
  const contour: [number, number][] = [
    [0, 0],
    [0.129, 0],
    [0.161, 0.015],
    [0.192, 0.059],
    [0.202, 0.105],
    [0.192, 0.151],
    [0.161, 0.195],
    [0.129, 0.21],
    [0, 0.21],
  ]
  const bump = new LatheGeometry(
    contour.map((a) => new Vector2(...a)),
    12,
  ).rotateX(Math.PI / 2)
  const alloy: SurfaceStyle = [[0.63, 0.61, 0.565], 0.93, 0.285]
  for (const d of [-1, 1])
    for (let r = 0; r < 7; r++)
      for (let c = -9; c <= 9; c++) {
        add('post-reflow alloy', bump.clone().translate(c * 0.73, d * (1 + r * 0.75), 0.0), alloy)
      }
  bump.dispose()
  rect('organic substrate', 0, 0, 0.3, 14, 12, 0.18, 0.038, [[0.013, 0.031, 0.025], 0.015, 0.49])
  rect('mould compound', 0, 0, 0.745, 13.93, 11.93, 0.71, 0.084, [[0.031, 0.03, 0.035], 0.01, 0.635])
  const item = await write()
  const { doc } = await readGLB(item.bytes)
  await doc.transform(weld())
  return { ...item, bytes: Buffer.from(await io().writeBinary(doc)) }
}
