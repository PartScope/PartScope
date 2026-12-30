import {join,resolve} from 'node:path'
import {existsSync,readFileSync,statSync} from 'node:fs'
import {root,safeId,need,now,uid,atomic,text} from './util.mjs'
import {referencesFor} from './station-references.mjs'
import {newProject} from './project.mjs'

const path=resolve(root,'products')
const read=(file,fallback)=>{try{return JSON.parse(readFileSync(file,'utf8').replace(/^\ufeff/,''))}catch(e){if(e.code==='ENOENT'&&fallback!==undefined)return fallback;throw e}}
const write=(file,data)=>atomic(file,JSON.stringify(data,null,2)+'\n')
export const slotConfig=()=>read(join(path,'team.json'),{concurrency:10,sessionAgents:3,order:[]})
export const fixedSlots=()=>read(join(path,'slots.json'),[])
export const slotDir=row=>join(path,safeId(row.dir))
export function stateOf(row){return read(join(slotDir(row),'state.json'),{state:'queued',note:'等待独立建模 Agent'})}
export function mark(row,state,note,extra={}){
 need(['queued','assigned','building','proof','staged','review','changes','released','paused'].includes(state),'不支持的工位状态')
 const file=join(slotDir(row),'state.json')
 const prev=stateOf(row)
 const next={...prev,...extra,state,note,at:now()}
 if(state==='queued')delete next.agent
 write(file,next)
 return next
}
export function addSlot(lib,{id,category,slug,identity,focus}){
 const cfg=slotConfig(),rows=fixedSlots()
 safeId(id);safeId(slug)
 need(!rows.some(s=>s.id===id),'已有相同产品')
 // A fixed station retains its history after publication. The number of
 // reserved workspaces is independent of simultaneous build processes.
 const capacity=cfg.capacity??cfg.concurrency
 need(Number.isSafeInteger(capacity)&&rows.length<capacity,'当前固定工位已满')
 const slot=Array.from({length:capacity},(_,i)=>i+1).find(i=>!rows.some(s=>s.slot===i))
 const dir=String(slot).padStart(2,'0')+'-'+slug
 if(!lib.head(id))newProject(lib,{id,category,identity})
 const {doc,rev}=lib.read(id)
 need(doc.category===category&&doc.identity.name===identity.name,'项目编号已被占用')
 const row={slot,id,visualReview:1,job:uid('skill'),dir,name:doc.identity.name,sku:doc.identity.sku,category,rev,frame:0,focus}
 mark(row,'queued','已入固定工位，等待独立建模 Agent')
 write(join(path,'slots.json'),[...rows,row])
 return row
}
const modified=file=>{try{return statSync(file).mtimeMs}catch{return 0}}
export function workbenchSnapshot(lib){
 const conf=slotConfig()
 const slots=fixedSlots().flatMap(row=>{
   if(!lib.head(row.id))return []
   const s=stateOf(row),dir=slotDir(row)
   const stamp=file=>modified(join(dir,file))
   const program=stamp('build.mjs'),asset=stamp('product.glb'),plan=stamp('plan.md'),proof=stamp('proof/sheet.jpg'),comparison=stamp('proof/compare.jpg')
   const time=Math.max(program,asset,plan,proof,stamp('messages.json'),Date.parse(s.at)||0)
   const latest=lib.db.prepare("SELECT rev, json_array_length(content,'$.sources') n FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1").get(row.id)
   const pending=['assigned','building','proof'].includes(s.state)
   const phase=s.state==='proof'&&asset>proof&&program?'building':s.state
   return [{...row,...s,state:phase,active:pending,rev:latest.rev,references:latest.n,supplement:referencesFor(lib,row.id,latest.rev).length,plan:!!plan,program:!!program,asset:!!asset,proof:!!proof&&proof>=asset,comparison:!!comparison&&comparison>=asset,at:time?new Date(time).toISOString():null,rank:conf.order.indexOf(row.slot)+1}]
 })
 return {...conf,slots,active:slots.filter(s=>s.active).length,queued:slots.filter(s=>s.state==='queued').length}
}
export function proofFile(id,what){
 const row=fixedSlots().find(s=>s.id===id)
 need(row&&['sheet','compare'].includes(what),'无对应工位或图片',404)
 const file=join(slotDir(row),'proof',what+'.jpg')
 need(existsSync(file),'尚未生成预览',404)
 return file
}
export function assigned(lib,id){
 const row=fixedSlots().find(s=>s.id===id||s.job===id)
 need(row&&lib.head(row.id),'找不到固定工位',404)
 return row
}
// Only the live signal may reuse an earlier snapshot. Mutations and exports
// still require a fresh, valid roster from fixedSlots().
export function watchDeskVersion(version = deskVersion, warn = console.warn) {
 let previous = '', waiting = false
 return () => {
  try {
   previous = version()
   waiting = false
  } catch (error) {
   if (!waiting) warn('工位清单暂时不可用，保留上次预览，稍后重试。', error.code || error.name)
   waiting = true
  }
  return previous
 }
}
export function deskVersion(){
 return fixedSlots().map(row=>['state.json','messages.json','plan.md','build.mjs','product.glb','proof/sheet.jpg','proof/compare.jpg'].map(p=>modified(join(slotDir(row),p))).join('.')).join('|')
}
export const messages=row=>read(join(slotDir(row),'messages.json'),[])
export function addNote(row,role,body,image,{context,nonce}={}){
 const dir=slotDir(row),message=text(body||'','工位留言',8000)
 need(message||image,'请输入文字或粘贴图片')
 if(nonce){
  need(typeof nonce==='string'&&/^[0-9a-f-]{24,48}$/i.test(nonce),'反馈编号异常')
  const known=messages(row).find(n=>n.nonce===nonce&&n.role===role)
  if(known)return known
 }
 if(context){
  need(context.id===row.id&&JSON.stringify(context).length<=4096,'反馈工位与预览不符')
  if(context.point)need(Array.isArray(context.point)&&context.point.length===2&&context.point.every(n=>Number.isFinite(n)&&n>=0&&n<=1),'标记点超出截图范围')
 }
 const id=uid('note')
 if(image)atomic(join(dir,'feedback',id+'.png'),image)
 const note={id,role,body:message,at:now(),nonce,context,image:image?'feedback/'+id+'.png':undefined}
 write(join(dir,'messages.json'),[...messages(row),note])
 return note
}
export function noteImage(row,id){
 const n=messages(row).find(n=>n.id===id&&n.image)
 need(n&&/^note-[a-f0-9]+$/.test(id),'未找到附图',404)
 return readFileSync(join(slotDir(row),'feedback',id+'.png'))
}
export function details(row){
 const dir=slotDir(row)
 const note=name=>{const path=join(dir,name+'.md');return existsSync(path)?readFileSync(path,'utf8').slice(0,14000):''}
 return {plan:note('plan'),review:note('review'),messages:messages(row)}
}
