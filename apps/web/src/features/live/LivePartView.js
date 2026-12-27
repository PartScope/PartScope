import {drawingMotion} from '@partscope/renderer/studio/motion-space'
// A studio frame can change motion, camera, lighting and ownership while
// reusing the GLB. Keep that revision separate from the asset/cache key.
export function liveEdition(model,sequence){
 if(!model?.skill||!Number.isInteger(sequence)||sequence<=0)return model
 return {...model,edition:(model.edition||model.hash)+'@frame-'+sequence}
}
// Live views are non-persistent camera / assembly plans. Only release
// vectors supplied by the particular frame are allowed to move a part.
export const hasDonor=p=>p?.source?.kind==='donor'||p?.source?.kind==='donor-overlay'||/^DNR_/.test(p?.id||'')
export const exteriorPart=p=>p?.role?.startsWith('exterior-')===true
// Keep the edge, keyed substrate and the entire authorized sample when
// uncovering a DIMM. Some separately built optical parts are trim or lights.
export function bareParts(model){
 if(model.skill?.hide?.length)return new Set(model.skill.hide)
 return new Set(model.components.filter(p=>!hasDonor(p)&&
  (exteriorPart(p)&&(p.kind!=='trim'||travels(p))||['guard','spreader','label'].includes(p.kind))).map(p=>p.id))
}
export function backAssembly(model){return coverAssembly(model,'back')}
export function coverAssembly(model,side){
 if(!model?.components.some(exteriorPart)||!['front','back'].includes(side))return
 const shells=model.components.filter(p=>!hasDonor(p)&&p.kind==='spreader'&&p.side===side)
 if(shells?.length!==1)return
 const root=shells[0]
 const attached=model.components.filter(p=>p!==root&&!hasDonor(p)&&p.side===root.side&&
  (p.parent===root.id||exteriorPart(p)&&!p.parent&&(
   p.kind==='trim'&&travels(p)&&p.explode.every((v,i)=>v===root.explode?.[i])||
   p.kind==='label'&&vector(p.center)&&vector(root.center)&&vector(root.size)&&
   (p.center[2]-root.center[2])*(side==='back'?-1:1)>0&&
   [0,1].every(i=>Math.abs(p.center[i]-root.center[i])<=root.size[i]/2))))
 return {root,ids:[root.id,...attached.map(p=>p.id)]}
}
export const overlayPart=p=>p?.source?.kind==='donor-overlay'
export const shield=p=>p?.id==='IO_SHIELD'||p?.role==='io-shield'||/^(?:io[-_]?panel|rear[-_]io[-_]shield)$/i.test(p?.id)
const vector=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)
export const travels=p=>vector(p?.explode)&&p.explode.some(x=>Math.abs(x)>.001)
const keys=new Set(['detail','solo','pull','remove','inside','front','back','explode','covered','lift','uncover','reverseCard','outside'])
const normalize=v=>v.normalize('NFKC').toLowerCase().replace(/[-_/.·\s]+/g,'')
export function partLink(id,part,view='detail',seq,frame,saved=false){
 const params=new URLSearchParams({view:keys.has(view)?view:'detail'})
 if(saved){
  params.set('source','saved')
  if(/^[a-f0-9]{64}$/.test(frame))params.set('frame',frame)
 }else if(Number.isSafeInteger(seq)&&seq>0){
  params.set('step',String(seq))
  if(/^[a-f0-9]{64}$/.test(frame))params.set('frame',frame)
 }
 return '#live/'+encodeURIComponent(id)+'/part/'+encodeURIComponent(part)+'?'+params.toString()
}
export function readPartLink(hash){
 const [fragment,query]=String(hash).split('?')
 const [area,name,entry,raw,extra]=fragment.split('/')
 if(!['#live','#progress'].includes(area)||!name||entry!=='part'||!raw||extra)return null
 try{
  const args=new URLSearchParams(query),id=decodeURIComponent(name),part=decodeURIComponent(raw)
  const view=args.get('view')||'detail',step=args.get('step'),frame=args.get('frame')
  if(!/^[A-Za-z0-9_.-]{1,120}$/.test(id)||part.length>120||/[/\\\u0000-\u001f]/.test(part)||
    !keys.has(view)||step!==null&&!/^[1-9]\d{0,7}$/.test(step)||frame!==null&&!/^[a-f0-9]{64}$/.test(frame))return null
  const saved=args.get('source')==='saved'
  if(saved&&step)return null
  return {id,part,view,seq:step?Number(step):null,frame,...(saved?{saved:true}:{})}
 }catch{return null}
}
// An assembly worker can publish e.g. an I/O-only frame and then a
// chipset-only one. Resolve to an actual snapshot, never blend the two.
export function resolvePart(s,r){
 if(!s||!r||r.id!==s.id&&r.id!=='current')return
 const contains=m=>m?.components?.some(p=>p.id===r.part)
 if(r.saved)return contains(s.saved)&&(!r.frame||s.saved.hash===r.frame)?{saved:true}:{stale:true}
 if(r.seq){
  const step=s.steps?.find(t=>t.seq===r.seq)
  return step&&(!r.frame||r.frame===step.hash)?{step}:{stale:true}
 }
 if(contains(s.model))return
 if(r.frame)return {stale:true}
 const step=s.steps?.find(t=>t.seq===s.partFrames?.[r.part])
 if(step)return {step}
 if(contains(s.saved))return {saved:true}
}
export function candidates(model,query,group='all'){
 const q=normalize(query||'')
 const rank=p=>normalize(p.id)===q?0:shield(p)?1:p.hotspot?2:3
 return (model?.components||[]).filter(p=>{
  if(group==='relative'&&!hasDonor(p)||group==='target'&&hasDonor(p)||group==='movable'&&!travels(p))return false
  return !q||normalize([p.id,p.label,p.marking,p.role,p.source?.stockKey].filter(v=>typeof v==='string').join(' ')).includes(q)
 }).sort((a,b)=>rank(a)-rank(b))
}
export function origins(stream,model){
 const all=model?.components||[],sample=all.filter(hasDonor)
 if(!sample.length)return null
 const overlay=sample.filter(overlayPart).length
 const layout=sample.filter(p=>!overlayPart(p)&&p.kind!=='base')
 const example=sample.find(p=>p.source?.origin)||sample[0]
 const origin=example?.source?.origin
 const valid=v=>typeof v==='string'&&v.trim()?v.slice(0,120):''
 // A family name alone cannot establish the finish of either unit.
 const gold=/金色|金款|\bgold\b/i.test(stream?.name||'')
 const silver=/银色样板|银色参照|\bsilver\b/i.test(stream?.label||'')||
  sample.some(p=>/银色样板|银色参照|\bsilver\b/i.test(p.source?.detail||''))
 return {total:sample.length,layout:layout.length,overlay,remaining:all.length-sample.length,
  target:valid(origin?.target)||valid(origin?.targetLabel)||(gold?'金色实物外观':'目标实物外观'),
  donor:valid(origin?.label)||valid(origin?.sourceLabel)||valid(origin)||(silver?'银色样板内构':'样板内部布局'),
  stock:new Set(layout.map(p=>p.source?.stockKey).filter(Boolean)).size}
}
function facade(model,p){
 const s=model.components.find(shield)
 if(!s||!vector(s.center)||!vector(s.size))return
 // The normal follows the measured thin axis and the nearest board edge.
 // The card can sit on either side. No SKU-specific model coordinates.
 const xAxis=s.size[0]<s.size[1],axis=xAxis?0:1,cross=xAxis?1:0
 const range=xAxis?model.dimensions.width:model.dimensions.height
 const side=s.center[axis]<range/2?-1:1
 const covers=member=>member&&member.side!=='back'&&vector(member.center)&&vector(member.size)&&
  ['socket','other'].includes(member.kind)&&member.size[cross]<s.size[cross]*.65&&member.id!==s.id&&
  Math.abs(member.center[cross]-s.center[cross])<s.size[cross]*.52&&
  Math.abs(member.center[axis]-s.center[axis])<member.size[axis]*.5+s.size[axis]+2
 if(!shield(p)&&!covers(p))return
 const ports=model.components.filter(covers).map(q=>q.id)
 const outward=xAxis?[side,0,0]:[0,-side,0]
 return {outward,ports,axis}
}
// Only link a separately registered, co-located package and heat spreader
// in this frame. A board can have several chipsets or no package mesh yet.
export function coverFor(model,p){
 if(!p||!['ic','chip','chipset'].includes(p.kind)||!vector(p.center)||!vector(p.size))return
 // A registered TIM under a heatsink links both entities even with opaque ids.
 // A cooler that merely overlaps a nearby IC in projection isn't sufficient.
 const contact=model?.components?.filter(q=>q.parent&&q.side===p.side&&vector(q.center)&&vector(q.size)&&
  /^(tim[-_]|thermal[-_])|导热接触层|导热垫/i.test(q.id+' '+q.label)&&
  [0,1].every(k=>Math.abs(q.center[k]-p.center[k])<Math.min(p.size[k],q.size[k])*.35)&&
  Math.abs((q.center[2]-p.center[2])*(p.side==='back'?-1:1)-(q.size[2]+p.size[2])*.5)<.35)
 return model?.components?.find(q=>q.kind==='spreader'&&
  (/_PCH$/.test(p.id)&&q.id===p.id.slice(0,-4)&&q.parent===p.parent||contact.some(c=>c.parent===q.id))&&
  q.side===p.side&&vector(q.center)&&vector(q.size)&&
  (q.center[2]-p.center[2])*(p.side==='back'?-1:1)>0&&
  [0,1].every(k=>Math.abs(q.center[k]-p.center[k])+p.size[k]*.5<=q.size[k]*.5))
}
export function packagedChip(model,cover){
 if(!cover||cover.kind!=='spreader')return
 return model.components.find(p=>coverFor(model,p)===cover)
}
// A studio layout sets each owner's world position and visibility independently,
// even for nested GLB nodes. Carry only explicitly registered descendants.
function assemblyIds(all,root,include){
 const children=new Map()
 for(const p of all){
  if(!p.parent||include&&!include(p))continue
  if(!children.has(p.parent))children.set(p.parent,[])
  children.get(p.parent).push(p.id)
 }
 const ids=new Set([root.id])
 // Set iteration visits newly appended descendants and terminates on cycles.
 for(const id of ids)for(const child of children.get(id)||[])ids.add(child)
 return ids
}
// A cartridge and its attached hardware move as a rigid assembly when
// unplugging. Keep the fixed socket in place, even when it was picked.
export function plugInCard(model){
 const all=model?.components||[]
 const root=all.find(p=>p.id==='DIMM2_CARD'&&p.parent==='DIMM2')
 const socket=root&&all.find(p=>p.id===root.parent)
 if(!socket||!vector(root.center)||!vector(socket.center)||!vector(root.size)||
    Math.abs(root.center[0]-socket.center[0])>.5||root.size[0]>=root.size[2])return
 const ids=assemblyIds(all,root,p=>p!==socket&&p.id!=='PCB')
 const members=all.filter(p=>ids.has(p.id))
 return {root,socket,members,ids}
}
export function partPlan(model,p,view='detail',{tight=false,instant=false}={}){
 if(!p||!model?.components?.includes(p)||!keys.has(view))throw Error('本帧未找到指定部件')
 const id=p.id,solo=view==='solo',pull=view==='pull',remove=view==='remove'
 const planForSocket=model.skill?.boardPoses?.sockets?.[id]?.[view==='explode'?'lift':view]
 if(planForSocket)return {...planForSocket,lit:new Set(),hidden:new Set(planForSocket.hidden||[]),instant,resetMuted:true}
 const plug=plugInCard(model)
 if(plug&&(p===plug.root||p===plug.socket)){
  const {root,socket,ids,members}=plug
  const shown=[...ids],up=tight?[0,1,0]:[0,0,1]
  const plan={view:'detail',target:id,resetMuted:true,instant,duration:440,up,
   frame:[socket.id,...shown],direction:tight?[1,-.36,.82]:[1,-.32,.58],
   fit:tight?1.24:1.13,fitY:tight?1.43:1.24,hidden:new Set()}
  if(view==='detail'){
   // On the inboard side the edge cover does not occlude the seating
   // interface. Show the cartridge above the four adjacent DIMM slots.
   plan.direction=tight?[-1,-.28,.78]:[-1,-.49,.62]
   plan.yaw=-125
   plan.fitY=tight?1.46:1.19
   plan.fitX=tight?1.15:1.22
  }else if(pull){
   if(!travels(root)||root.explode[2]<=0||root.explode[0]||root.explode[1])throw Error('本帧未登记竖直拔出方向')
   plan.offset=Object.fromEntries(shown.map(k=>[k,drawingMotion(model,root.explode)]))
   plan.direction=tight?[1,-.26,.54]:[1,-.3,.34]
  }else if(solo){
   plan.frame=p===socket?[socket.id]:shown
   plan.hidden=new Set(model.components.filter(q=>!plan.frame.includes(q.id)).map(q=>q.id))
   plan.direction=p===socket?[1,-.3,1.35]:[1,-.23,.29]
  }else if(remove){
   plan.frame=socket.id
   plan.hidden=ids
   plan.direction=tight?[.36,-.21,1]:[.78,-.12,1.7]
  }else if(view==='uncover'||view==='reverseCard'){
   // The two sockets face opposite ways. Lift the same rigid group clear
   // of the edge shroud before changing camera side. Never mirror a PCB.
   const inside=view==='reverseCard'
   plan.hidden=new Set(members.filter(q=>q.kind==='spreader'||q.id==='DIMM2_HINGE').map(q=>q.id))
   plan.frame=shown.filter(id=>!plan.hidden.has(id))
   if(travels(root)&&root.explode[2]>0&&!root.explode[0]&&!root.explode[1])
    plan.offset=Object.fromEntries(shown.map(k=>[k,drawingMotion(model,root.explode)]))
   else for(const q of model.components)if(!ids.has(q.id))plan.hidden.add(q.id)
   plan.direction=[inside?-1:1,inside?.1:-.1,.16]
   if(inside)plan.yaw=-125
   plan.fitY=tight?1.45:1.15
  }
  return plan
 }
 if(view==='uncover'||view==='reverseCard'||view==='outside')throw Error('本帧未包含已装配的扩展卡')
 if(pull&&!travels(p))throw Error('本帧没有登记该件的分离向量')
 const front=facade(model,p),io=shield(p)&&front
 const back=p.side==='back'?-1:1
 const direction=front?[...front.outward]:[.14,-.26,back]
 const up=front?[0,0,1]:[0,1,0]
 if(front){
  if(pull){direction[2]=.98;direction[1-front.axis]=-.17}
  else if(solo){direction[2]=.11;direction[1-front.axis]=-.12}
  else if(remove)direction[2]=.23
  else direction[2]=.018
 }
 const plan={view:'detail',frame:id,target:id,resetMuted:true,direction,up,instant,duration:430,
  fit:tight?1.14:io?1.21:1.49,fitY:io?pull?1.17:1.38:undefined,yaw:back<0?170:0}
 // A bare component must remain reachable when detached. Only a cover
 // itself or a rear-panel operation should reassemble the outside shell.
 const layers=model.skill?.hide
 const uncovered=layers?.length&&!layers.includes(id)&&!front?new Set(layers):new Set()
 if(front||p.kind==='guard'||p.kind==='spreader'||p.kind==='label')plan.hidden=new Set()
 const plate=coverAssembly(model,p.side)
 if(plate?.root===p&&(pull||remove||solo)){
  // A fitted label stays on the plate. Selecting the label itself still
  // permits an independent close-up and its own longer release vector.
  const base=model.components.find(q=>hasDonor(q)&&q.kind==='base'&&q.id==='DNR_PCB')
  if(solo){
   plan.frame=plate.ids.filter(k=>model.components.find(m=>m.id===k)?.kind!=='label')
   plan.hidden=new Set(model.components.filter(q=>!plan.frame.includes(q.id)).map(q=>q.id))
  }else if(pull){
   plan.offset=Object.fromEntries(plate.ids.map(k=>[k,drawingMotion(model,p.explode)]))
   plan.direction=tight?[.16,-.76,.82*back]:[.22,-.91,.82*back]
   plan.up=[0,1,0]
   plan.frame=base?[...plate.ids,base.id]:plate.ids
   plan.fit=tight?1.07:1.26
  }else{
   plan.hidden=new Set(plate.ids)
   plan.frame=base?.id||id
   plan.direction=[.04,-.12,back]
   plan.fit=tight?1.09:1.28
  }
  return plan
 }
 const cover=coverFor(model,p)
 if(view==='covered'||view==='lift'||cover&&view==='detail'){
  if(!cover)throw Error('本帧缺少与封装对应的散热装甲')
  const retainers=model.components.filter(q=>q.parent===cover.id&&q.id!==p.id||
   q.kind==='fastener'&&q.id===cover.id+'_RETAINERS'&&q.parent===p.parent)
  plan.hidden=new Set()
  if(view==='detail')plan.hidden=new Set([cover.id,...retainers.map(q=>q.id)])
  if(view==='covered'){
   plan.frame=cover.id
   plan.fit=tight?1.1:1.23
   plan.direction=[.17,-.42,back]
  }
  if(view==='lift'){
   if(!travels(cover))throw Error('本帧未登记散热装甲的分离方向')
   plan.offset={[cover.id]:drawingMotion(model,cover.explode)}
   for(const q of retainers)plan.offset[q.id]=drawingMotion(model,travels(q)?q.explode:cover.explode)
   plan.frame=[cover.id,id]
   plan.direction=[.24,-1,.35*back]
   plan.up=[0,0,back]
   plan.fit=tight?1.05:1.14
  }
  return plan
 }
 const ids=assemblyIds(model.components,p)
 // Taking a complete assembly out is a single rigid motion. Child release
 // vectors still apply when inspecting the child or exploding the entire model.
 for(const key of ids)uncovered.delete(key)
 if(solo){
  if(ids.size>1)plan.frame=[...ids]
  plan.hidden=new Set(model.components.filter(q=>!ids.has(q.id)).map(q=>q.id))
 }else if(pull){
  plan.offset=Object.fromEntries([...ids].map(key=>[key,drawingMotion(model,p.explode)]))
  plan.hidden=uncovered
  // Use a visible context around the original opening, plus the moved
  // shield. The rest of the rear-panel connectors remain assembled.
  if(io&&front.ports.length)plan.frame=[id,...front.ports]
  else if(vector(p.center)){
   plan.center=p.center.map((v,i)=>v+drawingMotion(model,p.explode)[i]*.5)
   plan.fit=1.26
   plan.width=Math.max(...p.size)+Math.hypot(...p.explode)
  }
 }else if(remove){
  if(model.components.length<2)throw Error('本帧只有一个实体，无法查看移除后的装配')
  plan.hidden=new Set([...uncovered,...ids])
  if(io&&front.ports.length)plan.frame=front.ports
  else if(vector(p.center)){
   plan.center=[...p.center];plan.fit=1.31
   plan.width=Math.max(...p.size)*1.33
  }
 }else if(view==='detail'&&ids.size>1){
  plan.frame=[...ids]
  plan.hidden??=uncovered
 }
 return plan
}
export function overviewView(stage,model,view,target='',opts={}){
 const plan=view==='explode'&&model.skill?.boardPoses?.explode
 if(!plan)return false
 stage.arrange({...plan,target,hidden:new Set(plan.hidden||[]),lit:new Set(),instant:!!opts.instant,resetMuted:true})
 return true
}
export function stageView(stage,model,p,view,opts={}){
 if(!stage)return
 if(view==='explode'&&model.skill?.boardPoses?.sockets?.[p.id])return stage.arrange(partPlan(model,p,view,opts))
 if(['inside','front','back','explode'].includes(view)){
  if(overviewView(stage,model,view,p.id,opts))return
  stage.act('view',view)
  stage.act('select',p.id)
  return
 }
 stage.arrange(partPlan(model,p,view,opts))
}
