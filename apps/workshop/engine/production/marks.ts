import type { SKRSContext2D } from '@napi-rs/canvas'
import { readFileSync, existsSync } from 'node:fs'
import { need, sha } from '../util.ts'
import sharp from 'sharp'
import { loadImage } from '@napi-rs/canvas'

// Masks have provenance of their own. The printer never loads paths or
// external content from an order, nor does it trace a blurred label.
export const symbols = {
  // BEGIN VECTOR

  ce: {
    source: 'https://upload.wikimedia.org/wikipedia/commons/6/66/Conformit%C3%A9_Europ%C3%A9enne_(logo).svg',
    page: 'https://commons.wikimedia.org/wiki/File%3AConformit%C3%A9_Europ%C3%A9enne_%28logo%29.svg',
    original: '2b0ae6baa1b1e14986fd2aec903105c87f6983caafcbbf99b8fc5c13ead25447',
    mask: '23dad9855bce7399c6f7eebadfebe56bc557003f5a1ab8421517da7fb5a12555',
  },
  ukca: {
    source: 'https://upload.wikimedia.org/wikipedia/commons/d/d7/UKCA_filled.svg',
    page: 'https://commons.wikimedia.org/wiki/File%3AUKCA_filled.svg',
    original: 'fff1bb00894b0a54143ba6f54bc9081f2cd17a1d0bedf1fdecc7af0994a0cfd5',
    mask: '1f4610cf4d52a188dcee79b2935d5daf58c5b6070bbd7cea46bbc47a45542cc6',
  },
  fcc: {
    source: 'https://upload.wikimedia.org/wikipedia/commons/3/39/FCC-Symbol.svg',
    page: 'https://commons.wikimedia.org/wiki/File:FCC-Symbol.svg',
    original: '1873b6a6b867f58eab0e187c090bd3130b50b04cd33837bff398dc935faba0c5',
    mask: '5b77f070918388c30082c46f7923192371b8e5b0fb2b54ed2772a9ba922a83af',
  },
  weee2: {
    source: 'https://upload.wikimedia.org/wikipedia/commons/7/7e/WEEE_symbol_vectors.svg',
    page: 'https://commons.wikimedia.org/wiki/File:WEEE_symbol_vectors.svg',
    original: '160fb900921bee176e57188611784f69e27648bf94268386ea8da815ef8951c9',
    mask: '19f7e35cbf536129ab44ab0c6874881ccc4ab548f6c95a61e754643a660fddd3',
  },
  recycling: {
    source: 'https://upload.wikimedia.org/wikipedia/commons/7/7b/Recycling_symbol.svg',
    page: 'https://commons.wikimedia.org/wiki/File%3ARecycling_symbol.svg',
    original: '79227f964c8ded56d19a0dad4b4b26741e809bb9813fc53c7e6c632e043493b1',
    mask: '15f8e34ba14b85947e702a3e211a1a9b280162f921d5551b134769323ea6f9b0',
  },
  skhynix: {
    source: 'https://upload.wikimedia.org/wikipedia/commons/2/24/SK_Hynix.svg',
    page: 'https://commons.wikimedia.org/wiki/File%3ASK_Hynix.svg',
    original: 'f906550fb533bf1d20ba73fdffdab2a210eb679577cde146247abbfdf62a78ee',
    mask: '6d8d309704ef9ac67decac009e40de576718ef1a8bfb06a4e2699ac925d5c95e',
  },
  // END VECTOR

  sabrent: {
    source:
      'https://cdn.shopify.com/s/files/1/0604/2461/8241/files/Logo_Sabrent_0cc139b9-b980-45e1-b6ec-f943e8ea04ef.png?v=1643163271',
    photo:
      'https://sbr.cwa.sellercloud.com/images/products/SB-2130-1TB/716da75f-efc0-4fe8-9722-2ca9853def68.jpg',
    original: 'ffe55ca5f216719d90a882afeeb3bbaaabf6df7510b1f2dbc0ce68248d250ff7',
    mask: '4bea0f5b49c58f7db116f90b451544179c0b5cdd8881c4a302ae3549b740534e',
  },
  'sabrent-type': {
    source:
      'https://cdn.shopify.com/s/files/1/0604/2461/8241/files/Logo_Sabrent_0cc139b9-b980-45e1-b6ec-f943e8ea04ef.png?v=1643163271',
    photo:
      'https://sbr.cwa.sellercloud.com/images/products/SB-2130-1TB/716da75f-efc0-4fe8-9722-2ca9853def68.jpg',
    original: 'ffe55ca5f216719d90a882afeeb3bbaaabf6df7510b1f2dbc0ce68248d250ff7',
    mask: '45b216e2e45a140dbc5ccf81f32c80abcc0746e2332ed131be9c0d69d7150c81',
  },
  'sabrent-sky': {
    source:
      'https://cdn.shopify.com/s/files/1/0604/2461/8241/files/Logo_Sabrent_0cc139b9-b980-45e1-b6ec-f943e8ea04ef.png?v=1643163271',
    photo:
      'https://sbr.cwa.sellercloud.com/images/products/SB-2130-1TB/716da75f-efc0-4fe8-9722-2ca9853def68.jpg',
    original: 'ffe55ca5f216719d90a882afeeb3bbaaabf6df7510b1f2dbc0ce68248d250ff7',
    mask: 'acf2d81230b66af3693ee43fde946c07b38d002f0770230e42e10cfab9879c02',
  },
  'sabrent-rocket': {
    source:
      'https://sbr.cwa.sellercloud.com/images/products/SB-2130-1TB/716da75f-efc0-4fe8-9722-2ca9853def68.jpg',
    photo:
      'https://sbr.cwa.sellercloud.com/images/products/SB-2130-1TB/716da75f-efc0-4fe8-9722-2ca9853def68.jpg',
    original: 'f6323cf20615332e2646ab9698a7de61caf9c6c765ed5e865b29ea4036ff8f2d',
    mask: '9bf7fab21d0609099df32e294b91f42b39367221c854a9bac16e7784b161cb94',
  },

  'kingbank-word': {
    source: 'https://kingbank.com/uploads/20260427/c4014a22c7868b8f049a46beeec1048a.png',
    page: 'https://kingbank.com/MemoryProduct/411.html',
    original: '9db5f3cde35f6a28eba102d492fe696d77528be18edee3673ec85f656377a6fe',
    mask: 'f82be64863db8fecccec77522bf02d256925d12e879bf307f5ab39d5425c4001',
    box: [746, 195, 2089, 472],
  },
  'kingbank-icon': {
    source: 'https://kingbank.com/uploads/20260427/c4014a22c7868b8f049a46beeec1048a.png',
    page: 'https://kingbank.com/MemoryProduct/411.html',
    original: '9db5f3cde35f6a28eba102d492fe696d77528be18edee3673ec85f656377a6fe',
    mask: 'a87029c6cfd0d3d493e16016bc74adb0f65051a276c42898ffb25c6fd683080e',
    box: [0, 0, 691, 745],
  },
  'kingbank-outer': {
    source: 'https://kingbank.com/uploads/20260427/c4014a22c7868b8f049a46beeec1048a.png',
    page: 'https://kingbank.com/MemoryProduct/411.html',
    original: '9db5f3cde35f6a28eba102d492fe696d77528be18edee3673ec85f656377a6fe',
    mask: '4d6bf5aca01317ba19385d2c96defa3b3a5dc5c32a252bfac0427be61ab2ad15',
    box: [0, 0, 691, 745],
    layer: 'outer',
  },
  'kingbank-inner': {
    source: 'https://kingbank.com/uploads/20260427/c4014a22c7868b8f049a46beeec1048a.png',
    page: 'https://kingbank.com/MemoryProduct/411.html',
    original: '9db5f3cde35f6a28eba102d492fe696d77528be18edee3673ec85f656377a6fe',
    mask: '9cde44524321aad75cea89765acb82898696776eca2e698657614b4741b530c5',
    box: [0, 0, 691, 745],
    layer: 'inner',
  },

  'kingbank-zh': {
    source: 'https://www.flykingtech.com/storage/other/20250312/ec9bd8ef0bf26e81ca2efea21e782cd0.pdf#page=1',
    page: 'https://www.kingbank.com/zh-cn',
    original: '33af6baf526771eb2e2f3a1c05c4e70257074c5076b1ab48275a5a4d229bef20',
    mask: '6669130765f7018dc9fdf5cfd0b779b152f8f086239ae9b1835e7ed5a2009e0e',
    box: [472, 68, 225, 71],
    layer: 'embedded first-page RGBA, 826 × 163',
  },
  'kingbank-blade': {
    source:
      'https://cdn.3dnews.ru/assets/external/illustrations/2026/11/20/1151570/DSCF3236.jpg?no-transform',
    page: 'https://3dnews.ru/1151570/ddr56000-na-chipah-cxmt',
    original: 'c7c6c8a2515f958e7f7006e5a45403a9686428fdff8660cbe3ee7c1b5fb4bc3e',
    mask: 'a0dc975babcdff3347b48d1944f31776968bc6e92dcf7783dae3150d45c614e5',
    box: [823, 210, 194, 178],
    layer: 'red ink',
  },

  'gpu-gigabyte': {
    source: 'https://upload.wikimedia.org/wikipedia/commons/c/c3/Gigabyte_Technology_logo_20080107.svg',
    page: 'https://commons.wikimedia.org/wiki/File%3AGigabyte_logo.svg',
    original: '49693ef6522f58af4e059afe18c1fb3ddc8e6a5b15ac724d6a7493f47d84d849',
    mask: '2fcef6aa0c23a1fa9c8e3910a9da243117ee04126375cfc8b2750b2554b29118',
  },
  'gpu-hdmi': {
    source: 'https://upload.wikimedia.org/wikipedia/commons/5/5d/High-Definition_Multimedia_Interface.svg',
    page: 'https://commons.wikimedia.org/wiki/File%3AHigh-Definition_Multimedia_Interface.svg',
    original: '2b834e375978ce36c02746a4af90efdaa67f6f9f2a1f246e6390192950242ba7',
    mask: '57df2d0ad45c46fc910b5d3b097be269cb1f90a9dd7b8c75c7b8cfccbdd01148',
  },
  'gpu-asus': {
    source: 'https://upload.wikimedia.org/wikipedia/commons/2/2e/ASUS_Logo.svg',
    page: 'https://commons.wikimedia.org/wiki/File%3AASUS_Logo.svg',
    original: '720adfe6c6cef27d05009816b28494df3949e54c3ab9e37edfa210d7e1012285',
    mask: 'e5c6dd3b9aaed1e7e7299fc71f126391488f11fc77df489bd642f89ec9d39a86',
  },
  'gpu-ite': {
    source: 'https://upload.wikimedia.org/wikipedia/commons/7/7b/ITE_Tech_logo_20140131.svg',
    page: 'https://commons.wikimedia.org/wiki/File%3AITE_Tech_logo_20140131.svg',
    original: 'e7ed349a5a2d528755e5bec3298c1ea5c48453dd0cffa2cd6d70ef8e581531a9',
    mask: '35416afc24c4de81b94c04c45a44776665851dbfcdc7190f1feb9d7763ee3b8d',
  },
  montage: {
    source: 'https://www.montage-tech.com/static/images/logo.png',
    photo: 'https://cdn.mos.cms.futurecdn.net/txmStXQA8KLSYj34sKQbnh-1200-80.jpg',
    original: '3963efeee10965bc5065f56822b70240586d1bf5df548b38ea32ff2ba67bfe7b',
    mask: '83620a868eff0e9495e80f2ab7d136aef1b77e789fbff81ded41dd1f740c6430',
  },
}
function registered(id: string): id is keyof typeof symbols {
  return Object.hasOwn(symbols, id)
}
export async function stamp(ctx: SKRSContext2D, id: string | undefined, w: number, h: number, ink: string) {
  need(id && registered(id), '厂标未登记')
  const file = new URL('../../lib/type/marks/' + id + '.png', import.meta.url)
  // The public toolkit has no trademark masks. A contributor may supply
  // their own authorized asset locally. Keep the label legible without it.
  if (!existsSync(file)) {
    ctx.save()
    ctx.fillStyle = ink
    ctx.font = Math.max(1, h * 0.72) + 'px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(id.replace(/^gpu-/, '').toUpperCase(), w / 2, h / 2, w)
    ctx.restore()
    return
  }
  const bytes = readFileSync(file)
  need(sha(bytes) === symbols[id].mask, '厂标字形已变化，请重新核对')
  const num = parseInt(ink.slice(1), 16)
  const { data, info } = await sharp(bytes).greyscale().raw().toBuffer({ resolveWithObject: true })
  const logo = await sharp({
    create: {
      width: info.width,
      height: info.height,
      channels: 3,
      background: { r: num >> 16, g: (num >> 8) & 255, b: num & 255 },
    },
  })
    .joinChannel(data, { raw: { width: info.width, height: info.height, channels: 1 } })
    .png()
    .toBuffer()
  ctx.drawImage(await loadImage(logo), 0, 0, w, h)
}
