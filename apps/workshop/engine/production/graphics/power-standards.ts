import { powerFootprint, headerSize, reverseHeaders, headerPlacement } from './power-profile.ts'
import { power12v2x6 } from './power.ts'
import { validatePower12v2x6 } from './power-gauge.ts'
const spec = 'https://cdrdv2-public.intel.com/613768/613768_2.11.pdf'
const proof = [
  { title: 'Intel 613768 · 12V-2x6 PCB Header · Figures 5-7, 5-8', url: spec, page: 65 },
  { title: 'Intel 613768 · H++ · contact geometry, Figures 5-9, 5-10', url: spec, page: 66 },
  {
    title: 'Wieson AC2211-17 · PCIe Gen5.1 R/A Reverse DIP · 同类反向结构',
    url: 'https://www.wieson.com/products-view.php?sn=812',
  },
]
const references = {
  covered: [
    {
      title: 'iXBT · ROG Astral RTX 5080 OC · 正反面电源座和焊脚',
      url: 'https://www.ixbt.com/3dv/asus-rog-astral-geforce-rtx-5080-oc-review.html',
    },
  ],
  open: [
    {
      title: 'WATERFORCE 32G · 实物插座背部、焊脚和 P6 空位',
      url: 'https://www.reddit.com/r/watercooling/comments/1n7kdvy/aorus_5090_waterforce_teardown_part_2_the_cleaned/',
    },
  ],
}
export const standards = Object.entries(reverseHeaders).map(([card, { id, version, note }]) => {
  const v = version === 'covered' ? '加盖式' : '露针式'
  return {
    id,
    title: 'PCIe CEM 5.1 · 12V-2x6 H++ · 反向直角板座 · ' + v,
    version: '1.0.0',
    group: 'connector',
    mount: 'tht',
    footprint: powerFootprint(version),
    pins: 16,
    pitch: 3,
    size: [...headerSize],
    sources: [...proof, ...references[version]],
    fit: headerPlacement(card),
    note:
      '插合面依据 Intel 613768 图 5-7 至 5-10，反向孔型参考同类实物。' +
      note +
      ' 未确认插座原厂料号。仅作外观及名义尺寸复核，未做电气或插合认证。',
    make: () => power12v2x6(version),
    validate: (bytes: Buffer) => validatePower12v2x6(bytes, version),
  }
})
