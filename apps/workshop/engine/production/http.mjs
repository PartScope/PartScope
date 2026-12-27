import {printView} from './display.mjs'
export {printView} from './display.mjs'
import {lightView} from './lighting.mjs'
import {finishTable} from './finish-map.mjs'
import {sha} from '../util.mjs'
import {readHeader} from '../glb.mjs'
import {Worker} from 'node:worker_threads'
import {Problem,need,safeId} from '../util.mjs'
import {status} from './flow.mjs'
import {fromBOM} from '../live.mjs'
import {privateObject} from '../stream.mjs'
import {archiveKey} from '../stock/catalog-pose.mjs'
import {summary} from '../project.mjs'

// Only the current lightweight projection lives here. Cross-process saves,
// reverts and worker commits advance rev, even if the digest repeats.
export function projectIndex(lib){
 const rows=new Map()
 const heads=lib.db.prepare('SELECT id, MAX(rev) rev FROM revisions GROUP BY id ORDER BY id')
 return ()=>{
  const pending=new Set(rows.keys())
  const list=heads.all().map(({id,rev})=>{
   pending.delete(id)
   if(rows.get(id)?.rev!==rev)rows.set(id,summary(lib,id))
   return rows.get(id)
  })
  for(const k of pending)rows.delete(k)
  return list.filter(p=>!p.opticalStudy)
 }
}
const cover=s=>/^\/assets\/[0-9a-z_\/-]+\.webp$/i.test(s||'')?s:''
const link=s=>/^https?:\/\//i.test(s||'')?s:''
function overview(lib,row){
 const {doc,rev}=lib.read(row.id)
 const f=doc.factory
 if(!f?.receipt||f.receipt.asset!==doc.model?.hash)return
 const p=lib.data(f.plan)
 const out={id:row.id,rev,manufacturer:row.manufacturer,name:row.name,sku:row.sku,variant:row.variant,category:row.category,
  coverage:p.coverage,lighting:lightView(doc),hash:f.receipt.asset,print:printView(doc,lib,p),exterior:p.assemblyDatum==='envelope'&&row.category==='ssd'&&!p.families.some(f=>f.kind==='ic'),cover:cover(doc.cover)||'/api/factory/'+row.id+'/cover?hash='+f.receipt.asset,width:doc.identity.width,height:doc.identity.height,depth:doc.identity.depth,
  areas:p.areas,scope:p.scope,phases:p.phases,receipt:f.receipt,report:f.report,missing:p.missing,
  url:link(doc.sources.find(s=>s.owner==='maker'&&s.url)?.url||doc.sources.find(s=>s.url)?.url),
  links:[...new Set(doc.sources.map(s=>link(s.url)).filter(Boolean))],
  dies:p.microscopy.map(({id,name,area,subtitle,layers,relationship})=>({id,name,area,subtitle,relationship,kind:layers[0].kind||'die',architecture:layers.some(q=>q.kind==='architecture')}))}
 return out
}
export function details(lib,id,rev){
 const {doc,rev:current}=lib.read(id)
 if(rev!=null)need(Number(rev)===current,'已更新工程，请刷新后查看当前照片与模型',409,'STALE')
 const ui=status(lib,id)
 if(!doc.factory)return ui
 const plan=lib.data(doc.factory.plan)
 const sources=plan.sources.map(({id:key,hash,role,note,registration})=>{
  const s=doc.sources.find(t=>t.hash===hash&&!t.quarantine)
  return {id:key,hash,role,note,registration,label:s?.label,format:s?.format,width:s?.width,height:s?.height,
   url:link(s?.url),image:s?.display?'/api/projects/'+id+'/source/'+s.id+'/image?hash='+s.display:''}
 })
 const {parts,families,missing,microscopy,areas,phases,zones,scope,size,thickness}=plan
 return {...ui,lighting:lightView(doc),print:printView(doc,lib,plan),finishes:finishTable(lib,doc),components:ui.ready?fromBOM(doc.bom.parts):[],sources,parts,families,missing,microscopy,areas,phases,zones,scope,size,thickness}
}
function action(input,thumbnail=false){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL(thumbnail?'./thumbnail.mjs':'./worker.mjs',import.meta.url),{workerData:input})
  worker.once('error',reject)
  worker.once('message',({result,error})=>{
   if(error)reject(new Problem(error.message,error.status||409,error.code))
   else resolve(result)
  })
  worker.once('exit',()=>reject(new Problem('装配线程已退出，请检查实物证据和锁定清单',500)))
 })
}
export function serveFactory(lib,reply,projects){
 const active=new Set()
 const data=new Map(),thumbnails=new Map()
 let thumbnailQueue=Promise.resolve()
 const ops=new Set(['check','submit','rescan','lock','preview','checkin'])
 return async(res,id,op,url,p)=>{
  if(!p&&!id){
   const list=[]
   for(const item of projects()){
    if(item.assembly!=='proof'){data.delete(item.id);continue}
    if(data.get(item.id)?.rev!==item.rev)data.set(item.id,overview(lib,item))
    const o=data.get(item.id)
    if(o)list.push(o)
   }
   return reply(res,list)
  }
  safeId(id)
  if(!p&&op==='sheet'){
   const {doc}=lib.read(id),v=printView(doc)
   need(v&&v.model===url.searchParams.get('hash'),'排印层已变化，请刷新',409,'STALE')
   const {index,face}=Object.fromEntries(url.searchParams)
   need(/^\d{1,3}$/.test(index)&&['before','after'].includes(face),'请指定原始图层或重绘图层')
   const t=doc.factory.imprint.textures[+index]
   need(t?.redrawn,'未重绘此区域',404)
   const digest=face==='before'?t.reference:t.sha256
   const data=lib.get(face==='before'?v.base:v.model)
   const {desc,bin}=readHeader(data)
   for(const m of desc.images||[]){
    const b=desc.bufferViews[m.bufferView],start=bin+(b.byteOffset||0)
    const slice=data.subarray(start,start+b.byteLength)
    if(!['image/png','image/jpeg'].includes(m.mimeType)||sha(slice)!==digest)continue
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Content-Type',m.mimeType);res.setHeader('Content-Length',slice.length)
    res.end(slice)
    return
   }
   throw new Problem('原始纹理未能和排印记录匹配',409,'STALE')
  }
  if(!p&&op==='print'){
   const v=printView(lib.read(id).doc)
   need(v&&v.model===url.searchParams.get('hash'),'重绘图层与工单版本不符',409,'STALE')
   return privateObject(lib,res,v.model,'model/gltf-binary')
  }
  if(!p&&op==='cover'){
   const digest=url.searchParams.get('hash')
   const {doc}=lib.read(id)
   need(digest&&doc.factory?.receipt?.asset===digest&&doc.model?.hash===digest,'封面与工单版本不符',409,'STALE')
   const flip=doc.factory?.presentation?.turn===180
   const portrait=lib.cache(archiveKey(digest,flip?180:0))
   if(portrait?.image)return privateObject(lib,res,portrait.image,'image/webp')
   const key=digest+'-'+flip
   if(!thumbnails.has(key)){
    const run=thumbnailQueue.then(()=>action({path:lib.path(digest),digest,flip,category:doc.category},true))
    thumbnailQueue=run.then(()=>{},()=>thumbnails.delete(key))
    if(thumbnails.size>=48)thumbnails.delete(thumbnails.keys().next().value)
    thumbnails.set(key,run)
   }
   const bytes=await thumbnails.get(key)
   if(!res.destroyed){
    res.setHeader('Content-Type','image/webp')
    res.setHeader('Content-Length',bytes.byteLength)
    res.setHeader('Cache-Control','private, no-store')
    res.end(bytes)
   }
   return
  }
  if(!p){
   need(!op,'装配页面不存在',404)
   return reply(res,details(lib,id,url.searchParams.get('rev')))
  }
  need(ops.has(op),'不支持该装配操作',404)
  need(Number.isInteger(p.rev)&&p.rev>0,'请先选择工程修订')
  lib.compare(id,p.rev)
  need(active.size<2&&!active.has(id),'已有装配任务正在运行',409,'BUSY')
  active.add(id)
  try{return reply(res,await action({base:lib.base,id,op,p}))}
  finally{active.delete(id)}
 }
}
