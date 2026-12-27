// The authorized image has its own registration. Do not add its source,
// marked positions or keepouts to the target BOM or target image list.
import {hash,need,round,safeId} from '../../util.mjs'
import {sample} from './annotation-frame.mjs'
import {donorAnnotationState} from './annotation.mjs'

const zoneNames={hole:'安装孔',key:'键槽',contact:'触点净空',latch:'锁扣净空'}
export function donorLayer(key,m){
 safeId(key)
 const s=m.source
 need(s?.role==='layout'&&s.level==='inferred'&&s.transform?.usage==='layout'&&m.level==='inferred'&&
  m.frame?.face==='back'&&m.registration&&m.proof,'授权布局缺少独立标定')
 const src={id:s.id,width:s.width,height:s.height,label:s.title||'银色参照板 · 可见布局',side:'back',hash:s.hash,
  category:'teardown',role:'teardown',mode:'native',registered:true,canProject:false,
  view:'bare',level:'inferred',rms:s.transform.rms,maxCheck:s.transform.maxCheck,
  image:'/api/crew/'+key+'/donor-image?'+new URLSearchParams({source:s.id,hash:s.hash})}
 function marker(p,zone){
  need(p.proof===src.id&&p.sourceHash===src.hash&&p.level==='inferred'&&(zone||p.side==='back'),
   '实测来源或贴装面已更新')
  const mm=[p.x,p.y],px=sample(m.frame,s.transform,mm).map(q=>round(q,3))
  const [x,y,w,h]=p.sourceBox
  need([...mm,...px,x,y,w,h].every(Number.isFinite)&&w>0&&h>0&&x>=0&&y>=0&&
   x+w<=s.width+.01&&y+h<=s.height+.01&&px[0]>=x-.1&&px[0]<=x+w+.1&&px[1]>=y-.1&&px[1]<=y+h+.1,
   '标注不在该份实拍范围内 '+p.id)
  return {id:p.id,label:zone?zoneNames[p.category]||'避让区':p.name,category:zone?'zone':'part',
   family:p.category,kind:p.kind,level:'inferred',side:'back',source:s.id,sourceHash:s.hash,mode:'native',mm,px,box:p.sourceBox,
   size:p.r?null:[p.w,p.h],rotation:p.angle??null,radius:p.r??null,z:p.z,depth:p.d??null,
   note:p.detail||'沿用实拍机械基准，仅显示已标注的避让范围。',uncertainty:p.uncertainty||null}
 }
 const data={kind:'donor',state:'draft',phase:m.phase,level:'inferred',registration:m.registration,
  proof:m.proof,digest:m.proof,progress:m.progress,inventory:m.inventory,sources:[src],
  parts:m.parts.map(p=>marker(p,false)),zones:m.zones.map(p=>marker(p,true)),observations:[],
  missing:[...m.limits,...m.unresolved.map(u=>u.region+' · '+u.detail)],issues:m.issues||[]}
 return {...data,version:hash({key,proof:m.proof,registration:m.registration,source:s.hash,phase:m.phase})}
}
export function donorOverlay(lib,id,job){
 const grant=job.donor?.grant
 if(!grant)return
 try{
  need(grant.job===job.order.key&&grant.id===id,'参照授权与当前工单不符')
  const m=donorAnnotationState(lib,id,grant)
  need(m.phase!=='blocked',m.issues?.[0]||'参照版次已失效')
  lib.get(m.source.hash)
  return donorLayer(job.order.key,m)
 }catch(e){
  const issues=[e.code?e.message:'参照标注尚不可用']
  return {kind:'donor',state:'stale',level:'inferred',issues,sources:[],parts:[],zones:[],missing:[],
   version:hash([id,job.order.key,issues])}
 }
}
