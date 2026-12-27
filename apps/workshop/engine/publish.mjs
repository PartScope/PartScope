import {readFileSync,existsSync,readdirSync} from 'node:fs'
import {join,posix as pp} from 'node:path'
import {zipSync} from 'fflate'
import {sha,hash,safeId,root,need,now,exactKey,Problem} from './util.mjs'
import {audit,ruleDigest} from './audit.mjs'
import {verifyStorage} from './library.mjs'
import {inspectModel,assessModel,readHeader} from './glb.mjs'
import {policy} from '../rules/contract.mjs'
import {addOffline} from './standalone.mjs'
import {notices} from './stock/notice.mjs'
import {displayRole} from '../lib/display-roles.js'
import {verifyStock} from './stock/bindings.mjs'
export const stringify=o=>Buffer.from(JSON.stringify(o,null,2)+'\n')
export const validVer=v=>need(typeof v==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(v)&&v,'使用三段版本号，例如 1.0.0')&&v
const allowedZipPath=r=>need(typeof r==='string'&&r.length<=250&&/^[a-zA-Z0-9._/-]+$/.test(r)&&pp.normalize(r)===r&&!r.includes('..')&&!r.startsWith('/'),'包内路径无效')
export function sanitizedGLB(input,map){
 const {desc:g,bin}=readHeader(input)
 // Rebuild the JSON chunk, stripping authoring extras and machine-specific names.
 function scrub(x){
  if(!x||typeof x!=='object')return
  delete x.extras
  if(!Array.isArray(x))delete x.name
  for(const v of Object.values(x))scrub(v)
 }
 const roles=(g.materials||[]).map(m=>displayRole(m.name))
 scrub(g)
 // KHR_materials_variants requires each entry to be named. Preserve the
 // variant index, but never pass through arbitrary authoring metadata.
 g.extensions?.KHR_materials_variants?.variants?.forEach((v,i)=>{v.name='variant_'+i})
 // Reattach only canonical process IDs from the closed display library.
 // Keep source metadata, paths and unrestricted author names out of GLB.
 roles.forEach((key,i)=>{if(key)g.materials[i].name=key})
 g.asset={version:'2.0',generator:'PartScope Workshop'}
 g.nodes.forEach((n,i)=>{n.name='mesh_'+i})
 for(const [key,index] of Object.entries(map)){g.nodes[index].name=key;g.nodes[index].extras={partscopeId:key}}
 const json=Buffer.from(JSON.stringify(g)),padding=(4-json.length%4)%4
 const newBin=28+json.length+padding
 const length=input.readUInt32LE(bin-8)
 need(length>=g.buffers[0].byteLength&&length<=g.buffers[0].byteLength+3&&bin+length===input.length,'GLB 数据段存在额外内容')
 const out=Buffer.alloc(newBin+length,32)
 input.copy(out,0,0,20);out.writeUInt32LE(out.length,8);out.writeUInt32LE(json.length+padding,12)
 json.copy(out,20)
 input.copy(out,newBin-8,bin-8)
 return out
}
function checkPublicStrings(value){
 if(typeof value==='string'){
  need(!/(?:[a-z]:[\\\/]|\\\\|file:\/\/|\/(?:Users|home|private|tmp)\/|https?:\/\/|[\w.+-]+@[\w.-]+\.\w{2,}|access_token=|[a-f0-9]{64}|\b(?:serial\s*number|S\/N|SN)\s*[:=]|序列号\s*[：:])/i.test(value),'公开字段中可能含本地路径、网址或私有标识，请检查型号、说明和规格')
 }else if(value&&typeof value==='object')for(const v of Object.values(value))checkPublicStrings(v)
}
export function product(doc,version){
 const {manufacturer,name,sku,width,height,depth,revision,variant,batch}=doc.identity
 const facts=doc.facts.filter(f=>f.status==='accepted'&&(!f.batch||batch&&exactKey(f.batch)===exactKey(batch)))
 const specs=[]
 for(const f of facts){
  if(!specs.some(g=>g.field===f.field&&g.value===f.value))specs.push({field:f.field,value:f.value,level:f.level,scope:f.batch?'sample':'model'})
 }
 const components=doc.bom.parts.filter(p=>p.physical).map(p=>({
  id:p.id,label:p.name,kind:p.kind,parent:p.parent,material:p.material,level:p.level,side:p.side,
  center:[p.x,p.y,p.z],size:[p.w,p.h,p.d],angle:p.angle,hotspot:p.hotspot,description:p.description,explode:p.explode,
  ...(p.explodeWindow?{explodeWindow:p.explodeWindow}:{})}))
 const fields={id:doc.id,name,manufacturer,sku,variant,revision,category:doc.category,components,specs}
 checkPublicStrings(fields)
 return {format:'PartScope/1.0',version,...fields,model:'model.glb',dimensions:{width,height,depth,unit:'mm'},
  sandbox:doc.sandbox,verifiedWith:policy.version,notice:doc.sandbox?'校验演练 · 非商品':'规格及位置按当前版本范围展示'}
}
export function eligible(lib,id){
 const {doc,rev}=lib.read(id)
 const a=audit(lib,doc)
 need(a.ready,'交付未通过。'+(a.issues[0]?.message||'请复核签核'),422,'BLOCKED',a.stages)
 need(!verifyStorage(lib,doc).length,'原件完整性检查失败，禁止提交',409)
 return {doc,rev,a}
}
function playerFiles(dir,prefix=''){
 const files={}
 need(existsSync(dir),'尚未构建独立展示器，请先运行 npm run build')
 for(const entry of readdirSync(dir,{withFileTypes:true})){
  const path=join(dir,entry.name),rel=prefix+entry.name
  allowedZipPath(rel)
  if(entry.isDirectory())Object.assign(files,playerFiles(path,rel+'/'))
  if(entry.isFile()&&/\.(?:html|js|css|woff2|svg|webp|txt|hdr)$/.test(rel))files[rel]=readFileSync(path)
 }
 return files
}
export async function publish(lib,id,{rev,version},options={}){
 safeId(id);validVer(version)
 lib.compare(id,rev)
 const {doc,a}=eligible(lib,id)
 need(!lib.db.prepare('SELECT 1 FROM releases WHERE project=? AND version=?').get(id,version),'该版本已存在，请提升版本号',409,'EXISTS')
 const info=product(doc,version)
 const glb=sanitizedGLB(lib.get(doc.model.hash),a.mapped)
 const checked=assessModel(doc,await inspectModel(glb))
 need(!checked.errors.length,'公开版本检查失败。'+(checked.errors[0]?.message||''))
 const dedicated=!!doc.profile
 const files=playerFiles(options.dir||join(root,dedicated?'board-dist':'player-dist'))
 if(doc.stock){
  info.componentCredits=true
  await verifyStock(lib,doc,glb)
  Object.assign(files,notices(doc.stock.locks))
 }
 if(dedicated){
  info.interactions='board.json'
  files['board.json']=Buffer.from(JSON.stringify(lib.data(doc.profile.blob)))
  if(doc.comparisons.angle?.image){
   const sharp=(await import('sharp')).default
   files['preview.webp']=await sharp(lib.get(doc.comparisons.angle.image)).resize({width:960}).webp({quality:87}).toBuffer()
   info.preview='preview.webp'
  }
 }
 need(files['index.html'],'缺少展示器页面')
 files['world/studio.hdr']=readFileSync(join(root,'web/world/studio.hdr'))
 files['product.json']=stringify(info)
 files['model.glb']=glb
 files['README.txt']=Buffer.from('PartScope '+(doc.sandbox?'— 校验样本，不是商品':'')+'\n'+info.name+'  v'+version+'\n请将本目录作为静态站点托管，通过 HTTP 打开 index.html。子目录亦可。\nEnvironment: Studio Small 09 / Poly Haven / CC0\nhttps://polyhaven.com/a/studio_small_09\n')
 await addOffline(files,info)
 const entries=Object.fromEntries(Object.entries(files).map(([key,data])=>[key,{sha256:lib.put(data),bytes:data.length}]))
 const manifest={schema:1,id,version,at:now(),sandbox:doc.sandbox,files:entries}
 const digest=hash(manifest)
 lib.tx(()=>{
  lib.compare(id,rev)
  lib.db.prepare('INSERT INTO releases VALUES(?,?,?,?,?,?)').run(id,version,manifest.at,rev,digest,JSON.stringify(manifest))
  lib.log(id,doc.sandbox?'生成校验包':'生成展示包',version)
 })
 return {digest,version,at:manifest.at,bytes:Object.values(entries).reduce((s,m)=>s+m.bytes,0)}
}
export function releaseInfo(lib,id,version){
 const r=lib.db.prepare('SELECT * FROM releases WHERE project=? AND version=?').get(safeId(id),validVer(version))
 need(r,'此项目的版本不存在',404)
 const manifest=JSON.parse(r.manifest)
 need(hash(manifest)===r.digest&&manifest.id===id&&version===manifest.version,'交付清单校验失败',409,'CORRUPT')
 return {...r,manifest}
}
export function verifyVersion(lib,id,version){
 const {manifest,digest}=releaseInfo(lib,id,version)
 let n=0
 for(const [path,m] of Object.entries(manifest.files)){
  allowedZipPath(path)
  need(lib.get(m.sha256).length===m.bytes,'交付文件发生变化 '+path,409)
  n++
 }
 return {ok:true,version,digest,count:n}
}
export function switchVersion(lib,id,{version,expected}){
 const {manifest}=releaseInfo(lib,id,version)
 need(!manifest.sandbox,'校验项目只能预览演练包，不能设为商品活动版本')
 verifyVersion(lib,id,version)
 return lib.tx(()=>{
  const current=lib.db.prepare('SELECT version FROM active WHERE project=?').get(id)
  need((current?.version||'')===(expected||''),'活动版本已变化，请刷新后重试',409,'STALE')
  if(current?.version!==version){
   lib.db.prepare('INSERT OR REPLACE INTO active VALUES(?,?,?)').run(id,version,now())
   lib.log(id,current?'切换版本':'启用版本',version)
  }
  return {version,previous:current?.version||''}
 })
}
export function releaseBlob(lib,id,version,key){
 const {manifest}=releaseInfo(lib,id,version)
 if(key==='checksums.json')return stringify(manifest)
 allowedZipPath(key)
 const m=need(Object.hasOwn(manifest.files,key)&&manifest.files[key],'没有这项资源',404)
 return lib.get(m.sha256)
}
export function buildZip(lib,id,version){
 const {manifest}=releaseInfo(lib,id,version)
 const files={'checksums.json':stringify(manifest)}
 for(const [key,data] of Object.entries(manifest.files)){
  allowedZipPath(key)
  files[key]=[lib.get(data.sha256),{level:/\.(hdr|woff2|webp)$/.test(key)?0:5,mtime:new Date(manifest.at)}]
 }
 return Buffer.from(zipSync(files,{level:5,mtime:new Date(manifest.at)}))
}
