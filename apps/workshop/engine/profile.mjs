// Production boards share the renderer and interaction contract. A profile
// references geometry and finite configuration data. No board-specific scripts.
import {validateProfile,format,routePlan,sessionFor} from '../standard/board.js'
import {need,hash,normalize} from './util.mjs'

export const profileRequired=doc=>doc.category==='board'&&!doc.sandbox
const fingerprint=doc=>hash({id:doc.id,model:doc.model?.hash,parts:doc.bom.parts.filter(p=>p.physical),identity:doc.identity,facts:doc.facts})
function link(value){
 try{
  const u=new URL(value)
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)
   &&!/(?:\.local|\.internal|\.lan)$/i.test(u.hostname)&&!/(?:token|secret|signature|authorization|key)=/i.test(u.search)
 }catch{return false}
}
function clean(value,depth=0){
 need(depth<26,'交互定义的层级过深')
 if(typeof value==='string'){
  if(link(value))return
  need(!/(?:[a-z]:[\\/]|\\\\|file:\/\/|\/(?:Users|home|private|tmp)\/|https?:\/\/|javascript:|data:[^ ]*,|[\w.+-]+@[\w.-]+\.\w{2,}|access_token=|[a-f0-9]{64}|\b(?:serial\s*number|S\/N|SN)\s*[:=]|序列号\s*[：:])/i.test(value),'交互定义中存在非公开字段或不适合分发的来源')
 }else if(value&&typeof value==='object'){
  for(const [k,v]of Object.entries(value)){
   need(!['__proto__','constructor','prototype'].includes(k),'无效属性')
   clean(v,depth+1)
  }
 }
}
function validate(doc,d){
 need(profileRequired(doc)&&doc.model,'请先检入对应的主板模型')
 need(d?.format===format&&d.engine==='glb'&&d.id===doc.id,'交互标准、板型或渲染类型不符')
 const panel=d.catalog
 need(panel&&panel.type===0&&link(panel.url)&&normalize(panel.name)===normalize(doc.identity.name),'交互清单必须带有对应产品的型号与官方来源')
 need(Array.isArray(d.parts)&&d.parts.length<=20000&&d.variants?.length>0&&d.variants.length<=512,'缺少交互分件或通道模式')
 clean(d)
 const components=doc.bom.parts.filter(q=>q.physical).map(q=>({...q,center:[q.x,q.y,q.z],size:[q.w,q.h,q.d]}))
 const issues=validateProfile(d,{id:doc.id,components})
 need(!issues.length,'交互检查失败 '+issues.slice(0,3).map(e=>e.message).join(' / '),422,'UX_INVALID')
 const byId=new Map(components.map(c=>[c.id,c]))
 for(const p of d.parts){
  if(p.source)need(link(p.source),'分件资料链接无效 '+p.id)
  if(p.anchor&&byId.has(p.id))need(p.anchor.every((v,i)=>Math.abs(v-byId.get(p.id).center[i])<.02),'交互锚点已偏离模型 '+p.id)
 }
 for(const [title,url]of [...d.references,...d.evidence||[],d.storageRef])need(title&&link(url),'缺少有效的公开资料来源 '+title)
 for(const [,rows]of panel.specs)for(const [,value,target]of rows){
  need(value!=null&&(target==null||!!d.parts[target]),'规格指向未建模的零件')
 }
 need(panel.tags?.length&&d.usb?.every(k=>d.parts.some(p=>p.id===k)),'缺少平台标签或 USB 端点')
 for(const mode of d.variants){
  for(const memoryMode of d.memory.topologies){
   const s=sessionFor(d,{values:mode.when,memoryMode})
   for(const k of Object.keys(d.routes))routePlan(s,k)
  }
 }
}
export function setProfile(lib,doc,bytes){
 need(Buffer.isBuffer(bytes)&&bytes.length<10*1024*1024,'请选择交互板型 JSON（10 MB 以内）')
 const d=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''))
 validate(doc,d)
 doc.profile={format,blob:lib.putJSON(d),model:fingerprint(doc),parts:d.parts.length,modes:d.variants.length,paths:Object.keys(d.routes).length,muxes:Object.keys(d.muxes||{}).length}
}
export function profileIssue(lib,doc){
 if(!profileRequired(doc)||!doc.model)return ''
 if(!doc.profile)return '请关联 BoardUX 交互定义，核对特写、I/O 与通道追踪'
 if(doc.profile.model!==fingerprint(doc))return '板型、清单或几何已更改，请重新核对交互定义'
 try{validate(doc,lib.data(doc.profile.blob))}catch(e){return e.message}
 return ''
}
