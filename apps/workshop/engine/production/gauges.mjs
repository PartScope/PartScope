// Mechanical acceptance works on triangles reloaded from the final GLB.
// Reference values are independent of the CAD generators. Coordinates are
// millimetres in the reference photograph, X toward the mating edge.
import {gauges} from './extensions.mjs'
import {Ray,Vector3,Box3} from 'three'
import {need,round} from '../util.mjs'
const hit=new Vector3(),v=new Vector3()
const opposite=a=>a>0?-1:1
function execute(model,offset){
 const [width,height]=model.size
 const heaps=[]
 const ray=new Ray()
 const a=new Vector3(),b=new Vector3(),c=new Vector3()
 function vertex(dst,src,i){return dst.set(src[i*3]*1000+width/2,height/2-src[i*3+1]*1000,src[i*3+2]*1000+offset)}
 // Keep only axis bounds and references to the typed mesh. A GPU or DIMM
 // assembly may contain millions of triangles; never box each vertex into
 // an independent JS object in the offline verifier.
 for(const owner of model.places)for(const prim of owner.primitives){
  const {position,index,color,metal}=prim
  const conductor=metal>=.52
  const gold=conductor&&color[0]>color[2]*1.45&&color[1]>color[2]*1.13
  const box=new Box3()
  for(let i=0;i<position.length/3;i++)box.expandByPoint(vertex(a,position,i))
  heaps.push({owner:owner.id,box,gold,conductor,possible:(prim.maxMetal??metal)>=.52,index,position})
 }
 let casts=0
 const segment=(from,to)=>{
  casts++
  ray.origin.set(...from)
  ray.direction.set(...to).sub(ray.origin)
  let limit=ray.direction.length()
  need(limit>1e-6,'量规的两个端点重合')
  ray.direction.normalize()
  const vertical=from[0]===to[0]&&from[1]===to[1]
  let got
  for(const part of heaps){
   if(!ray.intersectBox(part.box,v))continue
   if(!part.box.containsPoint(ray.origin)&&ray.origin.distanceTo(v)>limit+.00001)continue
   const {position:p,index:q}=part
   const X=(from[0]-width/2)*.001,Y=(height/2-from[1])*.001
   for(let i=0;i<q.length;i+=3){
    const j=q[i],k=q[i+1],l=q[i+2]
    if(vertical&&((p[j*3]<X&&p[k*3]<X&&p[l*3]<X)||(p[j*3]>X&&p[k*3]>X&&p[l*3]>X)||
      (p[j*3+1]<Y&&p[k*3+1]<Y&&p[l*3+1]<Y)||(p[j*3+1]>Y&&p[k*3+1]>Y&&p[l*3+1]>Y)))continue
    if(!ray.intersectTriangle(vertex(a,p,j),vertex(b,p,k),vertex(c,p,l),false,hit))continue
    const depth=hit.distanceTo(ray.origin)
    if(depth<limit){limit=depth;got={id:part.owner,metal:part.conductor,gold:part.gold,z:hit.z,depth}}
   }
  }
  return got
 }
 const at=(x,y,face=1)=>segment([x,y,face*1200],[x,y,opposite(face)*1200])
 return {segment,at,heaps,total:()=>casts}
}
const close=(v,target,delta,title)=>need(Number.isFinite(v)&&Math.abs(v-target)<=delta+.00001,title+' 实测 '+round(v,4)+'，应为 '+target+' ± '+delta+' mm',422,'GAUGE')
function bound(test,lo,hi){
 const start=!!test(lo)
 need(start!==!!test(hi),'量规没有找到边界 '+round(lo)+' 至 '+round(hi),422,'GAUGE')
 for(let i=0;i<15;i++){const mid=(lo+hi)*.5;if(!!test(mid)===start)lo=mid;else hi=mid}
 return (lo+hi)/2
}
function listMatches(pins,ids,p,offset){
 const face=Math.sign(p[ids[0]*3+2]*1000+offset)
 const y=11-p[ids[0]*3+1]*1000
 const pin=pins.find(v=>v.face===face&&Math.abs(v.y-y)<.206)
 return !!pin&&ids.every(i=>Math.abs((11-p[i*3+1]*1000)-pin.y)<.206)
}
function m2(io,g,plan,offset){
 // PCI Express M.2 1.0, 2.3.5 figs 15–19, 21; tables 3 and 4.
 const [L,H]=plan.size,bm=g.type==='m2-bm'
 need(H===22&&[30,42,60,80,110].includes(L),'此量规只适用于标准 22 mm 宽 M.2 设备',422,'GAUGE')
 const expected=bm?59:67
 need(g.contacts===expected&&g.pitch===.5,'M.2 物理触点数或节距错误',422,'GAUGE')
 const mount=(x,y)=>io.at(x,y)
 const edge=(d,y,face=1)=>io.at(L-d,y,face)
 const isGold=(d,y,face)=>{
  const a=edge(d,y,face)
  return !!a?.gold&&a.id===g.owner
 }
 const report={id:g.id,type:g.type,owner:g.owner,pins:[],keys:[],pitch:.5,contacts:expected}
 const top=bound(y=>edge(1.113,y),.35,1.482)
 const end=bound(y=>edge(1.113,y),20.528,21.65)
 close(end-top,19.85,.1,'卡边总宽')
 close((end+top)/2,11,.05,'卡边中线')
 report.edge=round(end-top,4)
 for(const y of [.74,21.31]){
  const shoulder=bound(x=>edge(x,y),3.31,4.51)
  close(shoulder,4,.15,'卡肩至前沿')
 }
 for(const y of bm?[5.375,17.125]:[17.125]){
  const deep=bound(d=>edge(d,y),2.608,4.165)
  close(deep,3.5,.15,'防呆槽深度')
  const widths=[]
  for(const d of [.697,1.383,2.676]){
   const a=bound(v=>edge(d,v),y-1.058,y),b=bound(v=>edge(d,v),y,y+1.058)
   close(b-a,1.2,.05,'防呆槽净宽')
   close((a+b)/2,y,.065,'防呆槽中心')
   widths.push(round(b-a,4))
  }
  // A blind rectangular slot of the correct nominal length also fails.
  for(const dy of [-.473,.473]){
   const radius=bound(d=>edge(d,y+dy),2.615,4.17)
   close(radius,deep-.6+Math.sqrt(.6*.6-dy*dy),.055,'防呆槽圆端')
  }
  report.keys.push({y,depth:round(deep,4),widths})
 }
 for(const face of [1,-1]){
  const list=report.pins
  let previous
  for(let i=face>0?1:2;i<=75;i+=2){
   const y=11+(i-38)*.25
   if(i>=59&&i<=66||bm&&i>=12&&i<=19){
    need(!isGold(1.61,y,face),'防呆槽出现了多余触点 '+i,422,'GAUGE');continue
   }
   const pad=(dy,d=1.492)=>isGold(d,y+dy,face)
   need(pad(0),'触点被遮挡或缺少镀层 '+i,422,'GAUGE')
   const a=bound(t=>pad(t),-.244,0),b=bound(t=>pad(t),0,.244)
   const u=bound(t=>pad(0,t),-.15,.873),w=bound(t=>pad(0,t),1.811,3.244)
   close(b-a,.35,.04,'触点 '+i+' 宽度')
   close((a+b)*.5,0,.05,'触点 '+i+' 偏位')
   // Fig. 16/17 use the board edge as the common datum for both faces.
   // A correct length measured only from the metal tip can hide a shifted root.
   const depth=face>0?2:2.5
   close(w,depth,.15,'触点 '+i+' 从板端前缘至内端的深度')
   need(u>=.0&&u<=.55001,'触点前缘退让过大 '+i,422,'GAUGE')
   const center=y+(a+b)*.5
   if(previous&&i-previous.pin===2)close(center-previous.y,.5,.036,'相邻触点节距')
   previous={pin:i,y:center}
   for(const k of [.12,.5,.88])for(const t of [-.107,.107])need(pad(t,u+k*(w-u)),'接触面不连续 '+i,422,'GAUGE')
   const visibleLength=round(w-u,4)
   list.push({pin:i,face,y:round(center,4),leading:round(u,4),width:round(b-a,4),
    depth:round(w,4),visibleLength,length:visibleLength})
  }
 }
 need(report.pins.length===expected,'M.2 实测触点数不符',422,'GAUGE')
 // Reject stray plated islands and bridges even between the probe lines.
 for(const {owner,position:p,index:q,gold,possible} of io.heaps){
  if(!possible||owner!==g.owner&&owner!==plan.base)continue
  for(let i=0;i<q.length;i+=3){
   const ids=[q[i],q[i+1],q[i+2]]
   if(ids.every(k=>p[k*3]*1000+L/2<L-3.29))continue
   need(owner===g.owner&&gold&&listMatches(report.pins,ids,p,offset),'触点区域有多余金属、跨接或镀层不符',422,'GAUGE')
  }
 }
 const zspan=(x,y)=>edge(x,y,1).z-edge(x,y,-1).z
 // Pin 1 and pin 2 overlap at 1.875 mm. Measure the *two* plated surfaces,
 // not gold to the solder mask in the gap on the opposite side.
 const thickness=zspan(1.283,1.875)
 close(thickness,.8,.08,'卡边厚度')
 const bevelTip=zspan(.028,1.833)
 need(bevelTip>=.2&&bevelTip<thickness-.08,'前缘倒角缺失或过薄',422,'GAUGE')
 const degrees=Math.atan((zspan(.184,1.833)-bevelTip)/(.156*2))*180/Math.PI
 close(degrees,20,5,'卡边倒角角度')
 report.thickness=round(thickness,4);report.bevel=round(degrees,3)
 const radii=[]
 for(let j=-7;j<=7;j++){
  const angle=j*Math.PI/16,x=Math.cos(angle),y=Math.sin(angle)
  const r=bound(r=>mount(x*r,11+y*r),1.35,2.193)
  close(r,1.75,.04,'固定半孔半径');radii.push(round(r,4))
  for(const face of [1,-1])need(io.at(x*2.316,11+y*2.316,face)?.gold,'固定端缺少接地环',422,'GAUGE')
 }
 report.radius=radii[7]
 report.land=[]
 for(const face of [1,-1]){
  const origin=face>0?0:1,r=face>0?2.75:3
  const read=dy=>bound(x=>io.at(x,11+dy,face)?.gold,origin+1.98,origin+3.37)
  const reach=read(0)
  close(reach,origin+r,.07,'固定端接地外缘')
  for(const dy of [-1.6,1.6])close(read(dy),origin+Math.sqrt(r*r-dy*dy),.075,'接地环圆心偏移')
  report.land.push(round(reach,4))
 }
 // The drawing marks a distinct 5.2 mm backside component envelope.
 // Preserve PHOTOGRAPHED thin labels outside that envelope in local drafts.
 // Never grant mechanical approval for the discrepancy. The physical 4 mm
 // insertion tongue is an unconditional no-go on both faces.
 report.deviations=[]
 for(const {owner,box} of io.heaps)if(owner!==g.owner&&owner!==plan.base){
  const setback=L-box.max.x
  const clearance=box.max.z<0?5.2:4
  if(setback>=clearance-.00001)continue
  const item=plan.parts?.find(p=>p.id===owner)
  const f=item&&plan.families.find(q=>q.id===item.family)
  const label=f?.kind==='label'&&f.material==='paper'&&f.scope==='product'&&item.side==='back'&&
    item.proof===plan.backPhoto&&box.max.z<=-.38&&box.min.z>=-.5&&setback>=4&&f.size[2]<=.10
  need(label,owner+' 侵入卡边插入区',422,'GAUGE')
  if(!report.deviations.some(d=>d.id===owner)){
   report.deviations.push({id:owner,observed:round(setback,3),limit:clearance,overlap:round(clearance-setback,3),
    note:'按实物保留背标位置。背面元件区边界偏差需复核，未通过机械签核。'})
  }
 }
 report.rays=io.total()
 return report
}
export function verifyInterfaces(model,plan,offset){
 const io=execute(model,offset)
 return plan.gauges.map(g=>{
  if(gauges.has(g.type))return gauges.get(g.type)(io,g,plan,offset)
  if(g.type!=='probe')return m2(io,g,plan,offset)
  const hits=[]
  for(const l of g.lines){
   const obj=io.segment(l.at,l.to)
   const ok=l.expect==='free'?!obj:obj?.id===g.owner&&(l.expect!=='conductor'||obj.metal)
   need(ok,g.id+' · '+(l.number||l.expect)+' 位置、材质或净空不符 '+(obj?.id||'空'),422,'GAUGE')
   hits.push({expect:l.expect,number:l.number,depth:obj&&round(obj.depth,5)})
  }
  return {id:g.id,type:g.type,contacts:g.contacts,pitch:g.pitch,rays:hits.length,hits}
 })
}
