// Evidence for a mould compound / marking variant is attached to a particular
// frame. Keep raw filenames local. Only the declared, decoded images can be served.
import {existsSync,readFileSync,realpathSync} from 'node:fs'
import {resolve,relative,isAbsolute,sep} from 'node:path'
import sharp from 'sharp'
import {need,uid,safeId} from './util.mjs'
const plain=v=>typeof v==='string'?v.trim().slice(0,1500):''
const validURL=url=>typeof url==='string'&&/^https?:\/\//i.test(url)?url:undefined
const issue=(list,id,msg)=>list.push(id+' · '+msg)
const fields=['raw','restored','ink','proof','installedInk','side']
export function localMedia(dir,filename){
 need(typeof filename==='string'&&filename.length>0&&!isAbsolute(filename),'请使用相对文件名')
 const path=realpathSync(resolve(dir,filename)),sub=relative(realpathSync(dir),path)
 need(sub&&sub!=='..'&&!sub.startsWith('..'+sep)&&!isAbsolute(sub),'图片必须在工件目录内')
 return path
}
export async function packagePlates(dir,p,{put,materials=[],include}={}){
 const path=resolve(dir,'packages.json'),warnings=[],plates=[],pictures=new Map(),used=new Set()
 if(!existsSync(path))return {plates,warnings}
 const ids=new Set(p.components.map(q=>q.id))
 async function file(name){
  if(!put||!name)return
  const key=localMedia(dir,name)
  if(!pictures.has(key)){
   const src=sharp(key,{limitInputPixels:64000000,failOn:'error'}),m=await src.metadata()
   need(['png','jpeg','webp','avif'].includes(m.format)&&m.width&&m.height&&(!m.pages||m.pages===1),'需要单帧常规图片')
   const data=await src.rotate().resize({width:4096,height:4096,fit:'inside',withoutEnlargement:true}).webp({lossless:!!m.hasAlpha,quality:96,effort:3}).toBuffer()
   const url=await put(data,pictures.size)
   pictures.set(key,{url,width:m.width,height:m.height,alpha:m.hasAlpha})
  }
  return pictures.get(key)
 }
 let raw
 try{raw=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))}catch{return {plates,warnings:['封装对照清单无法读取，保留当前帧']}}
 if(!Array.isArray(raw.packages))return {plates,warnings:['封装对照清单缺少 packages 数组']}
 for(const q of raw.packages){
  const id=plain(q?.id)
  if(!id||used.has(id)){warnings.push('封装编号缺失或重复 '+id);continue}
  used.add(id)
  const parts=(Array.isArray(q.parts)?q.parts:[]).filter(k=>ids.has(k))
  if(!parts.length){issue(warnings,id,'没有可定位的模型分件');continue}
  const relationship=['same-device','same-package','comparison','unresolved'].includes(q.relationship)?q.relationship:'unresolved'
  const source={title:plain(q.source?.title),url:validURL(q.source?.url),crop:q.source?.crop?.length===4&&q.source.crop.every?.(Number.isFinite)?q.source.crop:undefined}
  if(q.source?.owner==='measurement'){
   const origin=plain(q.source.origin)
   need(origin&&!/(?:[a-z]:[\\/]|file:|\\\\|^\/)/i.test(origin),'请用工程名称和测量方法描述丝印来源，勿导出本机路径')
   Object.assign(source,{owner:'measurement',origin})
  }
  const lines=a=>(Array.isArray(a)?a:[]).slice(0,32).map(v=>({text:plain(v?.text||v),family:plain(v?.family),weight:String(v?.weight||''),rect:Array.isArray(v?.rect)?v.rect.slice(0,4):undefined})).filter(v=>v.text)
  const plate={id,parts,label:plain(q.label)||id,grade:q.grade,relationship,source,lines:lines(q.lines),installedLines:lines(q.installedLines),
    note:plain(q.note),installedNote:plain(q.installedNote),sample:materials.some(m=>m.extras?.partscopeMarkId===id&&m.extras?.partscopeMark==='sample'),images:{}}
  if(relationship==='unresolved'){
   if(!plate.note)issue(warnings,id,'请说明未辨认的部分')
  }else{
   if(!source.crop||!source.title)issue(warnings,id,'待补原片来源与裁框')
   if(!q.raw||!q.restored||!q.proof)issue(warnings,id,'缺少原片、去光底材或上模微距')
   if(plate.lines.length&&(!q.ink||plate.lines.some(l=>!l.family)))issue(warnings,id,'有可读文字，待补字层或字族')
  }
  for(const k of fields)if(q[k]&&(!include||include(q,k))){
   try{
    const image=await file(q[k])
    if(image){
     plate.images[k]=image
     if((k==='ink'||k==='installedInk')&&!image.alpha)issue(warnings,id,'字层缺透明通道')
    }
   }catch{issue(warnings,id,'无法读取图片 '+k)}
  }
  plates.push(plate)
 }
 return {plates,warnings}
}
export async function previewPlates(lib,dir,p,materials){
 if(!dir||!existsSync(resolve(dir,'packages.json')))return {plates:[],warnings:[]}
 const key=uid('ink'),images=[]
 const result=await packagePlates(dir,p,{materials,put:(data,i)=>{
  images.push(lib.put(data))
  return '/api/crew/'+p.id+'/ink?sheet='+key+'&image='+i
 }})
 if(images.length)lib.cache('ink/'+p.id+'/'+key,{images})
 return result
}
export function plateBytes(lib,id,params){
 const key=safeId(params.get('sheet')),index=Number(params.get('image'))
 need(/^ink-[\da-f]{14}$/.test(key)&&Number.isSafeInteger(index)&&index>=0,'未找到该版图片',404)
 const data=lib.cache('ink/'+safeId(id)+'/'+key)
 need(data?.images?.[index],'找不到该版封装原片',404)
 return lib.get(data.images[index])
}
