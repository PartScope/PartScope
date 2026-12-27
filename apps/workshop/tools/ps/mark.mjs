import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {existsSync} from 'node:fs'
import {localAsset} from './product-view.mjs'
import {pathToFileURL} from 'node:url'
import sharp from 'sharp'
import {root} from '../../engine/util.mjs'

// Optional presentation metadata. Neither a missing mark nor an absent
// station checkout should stop the workshop from previewing or publishing.
export async function markNotice(product,site=resolve(root,'../web'),custom=false){
 const src=join(site,'src/branding')
 const item=typeof product==='string'?{brand:product}:product||{}
 let current=item.brand||'品牌未填写'
 try{
  const {productBrands}=await import(pathToFileURL(join(src,'brand-key.js')))
  const marks=JSON.parse(await readFile(join(src,'brands.json'),'utf8'))
  const entries=productBrands(item,marks)
  const missing=[]
  if(!entries.length&&!custom)missing.push(current)
  for(const [i,{name,key}] of entries.entries()){
   if(!i&&custom)continue
   current=name
   const mark=Object.hasOwn(marks,key)&&marks[key]
   if(!mark){missing.push(name);continue}
   if(mark.textOnly===true&&!mark.file&&typeof mark.cn==='string')continue
   if(!/^[\w.-]+\.(svg|webp|png|jpe?g)$/i.test(mark.file)||!(mark.w>0))throw Error('文件名或显示宽度无效')
   await sharp(await readFile(join(src,'marks',mark.file))).resize(48,28,{fit:'inside'}).raw().toBuffer()
  }
  if(missing.length)return '品牌标识 · '+missing.join('、')+' 尚未登记，详情页将显示文字。请在 apps/web/src/branding/brands.json 和 marks 中补齐。'
 }catch{
  return '品牌标识 · '+current+' 的图鉴配置或图像无法读取，请核对 apps/web/src/branding/brands.json 和 marks。'
 }
}

// Trial and release must read the same version of the package's own artwork.
// Brand data is optional. A bad supplemental file falls back to the registry.
export async function productMark(dir,p,save){
 if(!existsSync(resolve(dir,'vendor.webp')))return
 let data
 try{
  data=localAsset(dir,'vendor.webp')
  const image=sharp(data)
  if((await image.metadata()).format!=='webp')return
  await image.resize(48,28,{fit:'inside'}).raw().toBuffer()
 }catch{return}
 const width=Number(p.brandWidth)
 return {src:await save('vendor.webp',data),cn:p.brandNameCN||'',width:width>0&&Number.isFinite(width)?width:84}
}
