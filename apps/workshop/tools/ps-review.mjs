// Local handout. The optional --attach updates captions on existing releases,
// never publishes candidates and never changes queue state.
import {existsSync,readFileSync} from 'node:fs'
import {resolve,dirname,extname,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {workbenchSnapshot,slotDir,fixedSlots} from '../engine/skill-slots.mjs'
import {liveSnapshot,liveBytes} from '../engine/live.mjs'
import {revise} from '@partscope/publisher'
import {ModelStore} from '@partscope/store'
import {sceneFor} from './ps/product-view.mjs'

import {args,library,output,save,run,writeJSON,readJSON} from './ps/common.mjs'

const help='ps-review --out review.html [--brief review-notes.json] [--base http://127.0.0.1:5193/] [--slots 1,2,3] [--attach]'
const urlOf=value=>{
 try{
  const url=new URL(value)
  if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password)return url.href
 }catch{}
}
const jsonAt=file=>existsSync(file)?readJSON(file):null
export function embeddedJson(value){
 return JSON.stringify(value).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026')
}
const picture=async (file,limit=1440)=>{
 if(!file||!existsSync(file))return
 if(!['.png','.jpg','.jpeg','.webp'].includes(extname(file).toLowerCase()))throw Error('复核图只接受静态图像')
 const data=await sharp(file).rotate().resize({width:limit,height:limit,fit:'inside',withoutEnlargement:true}).webp({quality:91}).toBuffer()
 return 'data:image/webp;base64,'+data.toString('base64')
}
function collect(lib,s,base){
 const dir=slotDir(s),p=jsonAt(resolve(dir,'product.json')),q=jsonAt(resolve(dir,'inspection.json'))
 const frame=s.frame,root=base+'#live/'+encodeURIComponent(s.id)
 const trial=frame?lib.cache('skill-trial/'+s.id+'/'+frame):null
 const r={slot:s.slot,id:s.id,name:p?.name||s.name,brand:p?.brand,sku:p?.sku,category:s.category,frame,state:s.state,references:s.references,live:root,chat:base+'#workshop/crew/'+encodeURIComponent(s.id)}
 if(!p||p.id!==s.id||!frame||!q||q.id!==s.id)return {...r,issue:'待送帧或复检'}
 const snap=liveSnapshot(lib,s.id,null,false)
 const match=snap.seq===frame&&snap.model?.skill&&liveBytes(lib,s.id,snap.model.hash).equals(readFileSync(resolve(dir,p.model)))
 const error=!match?'工位文件和预览版本不同':q.parts!==p.components.length||q.triangles!==s.triangles||!q.ok?'待复检':trial?.data?.hash!==snap.model.hash||trial?.data?.components?.length!==p.components.length?'试装待更新':null
 if(error)return {...r,issue:error}
 const links=(trial.evidence||[]).map(([title,url])=>[title,urlOf(url)]).filter(([a,b])=>a&&b)
 const contacts=q.contacts?.map(c=>({owner:c.owner,count:c.count,checks:c.checks.map(({name,amount,hits,expect,ok})=>({name,amount,hits,expect,ok}))}))
 const catalog=s.state==='released'&&s.catalog?base+'#'+encodeURIComponent(s.id):null
 return {...r,trial:root+'/trial',catalog,links,scope:p.scopeNote,parts:q.parts,triangles:q.triangles,materials:q.materials,grades:q.grades,contacts,
  warnings:q.warnings,findings:q.findings,hotspots:trial.parts?.length,plates:trial.data?.skill?.packages?.length,study:trial.optics?.dies?.length||trial.assembly?.dies?.length,power:trial.power?.nodes?.length}
}
export async function annotate(store,rows,notes){
 // No additions to the product list. A verdict only annotates its own
 // already released asset, leaving unreviewed and older products alone.
 const allowed=['maker','memory','grade','cell','generation','form','rank','pmic','capacity','bus','die']
 const updated=new Set()
 for(const r of rows){
  const note=notes?.[r.id]
  if(!r.catalog||r.issue||!note||!note.highlight||!note.limit||note.frame!==r.frame)continue
  await revise(store,r.id,async({manifest,folder,read,json})=>{
  const rec=await read(manifest.entries.catalog)
  if(manifest.adapter!=='workbench'||!rec.scripted)throw Error('此模型并非工坊交付 '+r.id)
  const before=JSON.stringify(rec)
  let changed=false
  const dir=slotDir(fixedSlots().find(s=>s.id===r.id)),product=readJSON(resolve(dir,'product.json'))
  const bytes=readFileSync(resolve(dir,product.model))
  if(!bytes.equals(readFileSync(resolve(folder,manifest.entries.geometry))))throw Error('已发布模型与所审版本不一致 '+r.id)
  const viewer=await read(manifest.entries.viewer)
  if(viewer.data.components.length!==r.parts||viewer.data.triangles!==r.triangles||viewer.data.components.some((c,i)=>c.id!==product.components[i].id||c.description!==product.components[i].description))throw Error('已发布分件与所审版本不一致 '+r.id)
  if(viewer.assembly?.areas&&viewer.scene){
   // Version only the scene metadata when a previously released GLB gains
   // new camera rules. Older copies of the catalogue remain usable.
   const scene=sceneFor(product,viewer.assembly.areas,jsonAt(resolve(dir,'catalog.json'))?.exterior,viewer.chassis||rec.chassis)
   if(JSON.stringify(scene)!==JSON.stringify(viewer.scene)){
    viewer.scene=scene
    await json(manifest.entries.viewer,viewer)
    changed=true
   }
  }
  rec.modelReview={frame:r.frame,parts:r.parts,grades:r.grades,highlight:note.highlight,limit:note.limit,inside:note.inside}
  for(const k of allowed)if(typeof note.facets?.[k]==='string'&&note.facets[k])rec[k]=note.facets[k]
  if(JSON.stringify(rec)!==before){
   await json(manifest.entries.catalog,rec)
   changed=true
  }
  return changed?undefined:false
  })
  updated.add(r.id)
 }
 if(!updated.size)throw Error('未找到与复核记录对应的已发布版本')
 return [...updated]
}
export async function buildReview(lib,{out,brief,base='http://127.0.0.1:5193/',slots,attach=false}){
 if(!out||extname(out).toLowerCase()!=='.html')throw Error(help)
 base=urlOf(base)
 if(!base||!base.endsWith('/')||new URL(base).hash||new URL(base).search)throw Error('请提供站点根地址')
 const plan=brief?readJSON(brief):{},here=brief?dirname(resolve(brief)):process.cwd()
 const selected=slots?.split(',').map(Number)
 const list=workbenchSnapshot(lib).slots.filter(s=>!selected||selected.includes(s.slot))
 if(!list.length)throw Error('没有选择可复核的工位')
 const rows=[],media={}
 for(const s of list){
  const row=collect(lib,s,base)
  const note=plan.items?.[s.id]||{}
  const bound=!!note.frame&&note.frame===s.frame&&!row.issue
  row.title=note.title||row.name
  row.highlight=bound?note.highlight:null
  row.limit=bound?note.limit:null
  const imgs=media[s.id]=[]
  const add=async(title,file,caption,limit)=>{
   const src=await picture(file,limit)
   if(src)imgs.push({title,caption,src})
  }
  if(!row.issue){
   if(bound){
    for(const item of note.shots||[])await add(item.title,resolve(here,item.file),item.caption,2048)
    row.targets=(note.targets||[]).map(([label,id,view])=>[label,row.live+'/part/'+encodeURIComponent(id)+'?view='+encodeURIComponent(view)+'&step='+row.frame])
   }
   for(const [key,label] of [['hero','整件'],['inside','内部'],['port','局部']])await add(label,resolve(slotDir(s),'proof',key+'.jpg'))
  }
  rows.push(row)
 }
 const at=new Date().toISOString(),extra=[]
 for(const x of plan.extra||[]){
  const link=x.route?.startsWith('#')?base+x.route:null
  extra.push({title:x.title,text:x.text,link,url:urlOf(x.url),label:x.label,src:await picture(x.file&&resolve(here,x.file),1760)})
 }
 const data={at,home:base+'#workshop/crew',focus:plan.focus,rows,extra:extra.map(({src,...v})=>v)}
 const page=readFileSync(new URL('./ps/review.html',import.meta.url),'utf8')
 if(!page.includes('/*REVIEW_DATA*/'))throw Error('复核页缺少数据位置')
 if(attach){
  const store=new ModelStore()
  try{await annotate(store,rows,plan.items)}finally{store.close()}
 }
 save(out,page.replace('/*REVIEW_DATA*/',()=>embeddedJson({...data,media,extra})))
 writeJSON(resolve(dirname(out),basename(out,extname(out))+'.json'),data)
 return {out,slots:rows.length,ready:rows.filter(r=>r.trial).length,issues:rows.filter(r=>r.issue).map(r=>[r.slot,r.issue])}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await run(async()=>{
 const [,o]=args('out brief base slots','attach')
 if(o.help)return output(help)
 const lib=library()
 try{output(await buildReview(lib,o))}finally{lib.close()}
})
