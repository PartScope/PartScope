import {basename,dirname} from 'node:path'
import {readFileSync,realpathSync,statSync} from 'node:fs'
import {resolve} from 'node:path'
import sharp from 'sharp'
import {need,sha,hash,safeId,safeURL} from '../util.mjs'

// Raw heights are a restricted local material aid. No RGB source content,
// lettering or invented backside is accepted as relief. Absence = neutral.
const read=p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const valid=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
function local(root,file){
 need(basename(file)===file&&/^[A-Za-z0-9_.-]+$/.test(file),'请使用清单目录内的文件')
 const p=realpathSync(resolve(root,file))
 need(dirname(p)===root&&statSync(p).size<8e6,'纹理文件范围或大小有误')
 return p
}
export async function registerRelief(lib,path,id,rev){
 const {doc}=lib.read(safeId(id))
 lib.compare(id,rev)
 const o=need(doc.optics,'请先为本机样品登记独立的显微参考')
 need(!doc.approval&&o.sku===lib.read(o.product).doc.identity.sku,'工程已签核或型号已变动')
 const root=realpathSync(dirname(path)),manifest=read(path)
 need(manifest.format==='PartScope/optical-surface/1'&&manifest.products?.[o.product]?.sku===o.sku,'表面采集与样品不匹配')
 const maps=manifest.maps.filter(t=>t.product===o.product)
 need(maps.length>=1&&maps.length<=2&&new Set(maps.map(t=>t.side)).size===maps.length,'表面不唯一')
 const table=[]
 for(const m of maps){
  need(['front','back'].includes(m.side)&&m.id===o.product+'-'+m.side&&m.file===m.id+'.png'&&valid(m.sha256),'纹理编号不正确')
  const bytes=readFileSync(local(root,m.file))
  need(sha(bytes)===m.sha256&&bytes.length===m.bytes,'采集面图指纹变化')
  const evidence=read(local(root,m.id+'.evidence.json'))
  need(evidence.sha256===m.sha256&&evidence.id===m.id&&evidence.sources?.length&&evidence.sources.every(q=>valid(q.digest)&&safeURL(q.url)),'缺少原件标识')
  const pose=evidence.pose
  need(pose?.checkCount>=2&&pose.heldOutMaxMm>=0&&pose.heldOutMaxMm<=.8,'没有独立留出点或误差超过表面应用限值')
  const image=sharp(bytes,{limitInputPixels:12000000}),meta=await image.metadata()
  const [x,y,w,h]=m.domainMm
  need(meta.format==='png'&&meta.width===m.pixels[0]&&meta.height===m.pixels[1]&&x===0&&y===0&&w>0&&h>0&&w*m.density===meta.width&&h*m.density===meta.height&&m.density>=2,'坐标系、像素密度或尺寸不正确')
  const raw=await image.removeAlpha().raw().toBuffer()
  let supported=0
  need(raw.length===meta.width*meta.height*3,'应仅包含 3 个标量通道')
  for(let i=0;i<raw.length;i+=3){
   if(raw[i+2])supported++
   else if(raw[i]!==128||raw[i+1]!==128)need(false,'无置信度区域必须为中性值')
  }
  const coverage=100*supported*3/raw.length
  need(coverage>0&&coverage<65,'缺少有效遮罩或存在全幅原图')
  table.push({side:m.side,domainMm:m.domainMm,pixels:m.pixels,density:m.density,coverage,check:pose.heldOutMaxMm,
   model:lib.put(bytes),basis:lib.putJSON(evidence)})
 }
 if(hash(o.surfaces||[])!==hash(table)){
  o.surfaces=table
  rev=lib.commit(doc,rev,'按本机实拍登记阻焊面微高度与粗糙度置信蒙版').rev
 }
 return {id,product:o.product,rev,maps:table}
}
export function serveRelief(lib,reply,res,id,side,url){
 const {doc,rev}=lib.read(safeId(id)),o=need(doc.optics,'无此表面资料',404)
 const record=need(o.surfaces?.find(t=>t.side===side),'缺少该面的纹理',404)
 need(o.sku===lib.read(o.product).doc.identity.sku&&rev===Number(url.searchParams.get('rev'))&&url.searchParams.get('hash')===record.model,'纹理修订已改变，请刷新',409)
 res.setHeader('Cache-Control','private, no-store')
 return reply(res,lib.get(record.model),'image/png')
}
