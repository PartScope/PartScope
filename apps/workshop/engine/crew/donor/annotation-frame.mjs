import {prefabBlueprint} from '../prefab/geometry.mjs'
import {need,round,hash} from '../../util.mjs'
import {project,bounds,rectCorners,inCircle,overlap,dist} from '../../../lib/spatial.js'
export const mm=x=>round(x,5)
export const locate=(frame,fit,p)=>{
 const [u,v]=project(fit.pxToMM,p)
 return [frame.edgeX+frame.pcbWidth/2-u,frame.bottom-v]
}
export const sample=(frame,fit,[x,y])=>project(fit.mmToPX,[frame.edgeX+frame.pcbWidth/2-x,frame.bottom-y])
export function sourceBox(points){
 const b=bounds(points)
 return [b.x,b.y,b.w,b.h].map(x=>round(x,3))
}
export function boardFrame(lib,id,fit){
 const current=need(lib.cache('crew/prefab/geometry/1/'+id),'请先完成目标外观的板边预制')
 const bp=prefabBlueprint(lib,id,current.proof)
 need(!bp.changed&&bp.partial&&bp.edge?.profile==='d5-udimm'&&bp.edge.flip&&bp.edge.banks.join()==='69,75'&&
  bp.edge.pins===288&&bp.edge.mechanics===fit.mechanics,'金色预制版次、机械凭据或触点方向已改变')
 const base=need(bp.parts.find(p=>p.id==='EDGE_PCB'),'缺少已预制的露边')
 const edges=['EDGE_LEFT','EDGE_RIGHT'].map(k=>need(bp.parts.find(p=>p.id===k),'缺少实测板耳 '+k))
 const {x,z,w,d}=base,bottom=bp.edge.bottom
 const measured=edges.map(p=>mm(p.y-p.h/2))
 const top=mm((measured[0]+measured[1])/2)
 need(Math.abs(w-133.35)<.001&&Math.abs(d-1.23)<.002&&Math.abs(x-bp.size[0]/2)<.81&&
  Math.abs(bp.edge.key-(x-1.425))<.01&&Math.abs(top+31.25-bottom)<.25&&
  edges.every(p=>Math.abs(p.z-z)<.002&&Math.abs(p.d-d)<.002),'金色板框与银色机械基准不符，不能强行缩放或移位')
 return {prefab:bp.digest,size:bp.size,pcbWidth:w,pcbHeight:mm(bottom-top),top,left:mm(x-w/2),right:mm(x+w/2),bottom,edgeX:x,
  z,thickness:d,keyX:bp.edge.key,seatZ:mm(z-d/2),face:'back',banks:[69,75],rimBottom:mm(base.y-base.h/2),
  topEvidence:{method:'visible-ear-mean',values:measured,proof:edges.map(p=>p.proof),level:'inferred',
   limit:'取两端实测板耳的上界均值。散热器遮住的内轮廓未知，不能推定额外孔位或器件。'},
  edgeStock:bp.edge.stock,orientation:'金色正视左上为原点，X 向右，Y 向下。银色板观测面朝背侧，绕 Y 轴旋转 180°。Z 以基板中面为基准。'}
}
export function keepouts(frame,source){
 const {transform:fit}=source
 const {left,right,edgeX,bottom,z,thickness:d,pcbWidth:w,keyX}=frame
 const zones=[]
 function add(id,category,x,y,w,h,point){
  const circle=category==='hole'
  const box={x:mm(x),y:mm(y),w:mm(w),h:mm(h),angle:0}
  const raw=rectCorners(box).map(p=>sample(frame,fit,p))
  const supporting=point?need(fit.points.find(k=>k.name===point),'缺少基板独立定位点 '+point):null
  zones.push({id,category,kind:circle?'bore':'keepout',shape:circle?'circle':'rect',...box,
   z,d,proof:source.id,sourceHash:source.hash,level:'inferred',sourceBox:sourceBox(raw),
   ...(supporting?{datum:supporting.name,observed:supporting.px}:{}),
   ...(circle?{r:.75,annulus:null}:{})})
 }
 for(const [sign,side,opposite] of [[-1,'LEFT','right'],[1,'RIGHT','left']]){
  add('HOLE_'+side,'hole',edgeX+sign*(w/2-1.75),bottom-2.25,1.50,1.50,'hole-'+opposite)
  for(const [tag,y] of [['UPPER',16.10],['LOWER',9.50]]){
   add('LATCH_'+side+'_'+tag,'latch',edgeX+sign*(w/2-1.05),bottom-y,2.10,3.00,tag.toLowerCase()+'-'+opposite)
  }
 }
 // Reserved width at the flared opening, not a rectangular cut template.
 add('KEY','key',keyX,bottom-3.85/2,1.90,3.85)
 add('CONTACT','contact',(left+right)/2,bottom-1.325,w,2.65)
 return zones
}
export function interference(parts,zones){
 const issues=[]
 for(let i=0;i<parts.length;i++){
  const a=parts[i]
  for(const z of zones)if(z.shape==='circle'?inCircle(a,z):overlap(a,z,.0001))issues.push(a.id+' 进入禁放区 '+z.id)
  for(let j=0;j<i;j++){
   const b=parts[j]
   if(dist([a.x,a.y],[b.x,b.y])>Math.hypot(a.w,a.h)/2+Math.hypot(b.w,b.h)/2)continue
   if(overlap(a,b,.02))issues.push(a.id+' 与 '+b.id+' 实测外形重叠，需回原图核实上表面与焊盘')
  }
 }
 return issues
}
export function annotationBasis(lib,id,metrics){
 need(metrics.phase==='ready'&&metrics.verification?.digest,'两份参考原件尚未通过独立机械复测')
 const source=need(metrics.available.find(v=>v.role==='layout'),'没有经过核准的银色裸板实拍')
 const fit=source.transform
 need(source.level==='inferred'&&fit?.usage==='layout'&&fit?.face==='pin1'&&fit?.banks.join()==='75,69','裸板像素坐标和实际方向已变化')
 const frame=boardFrame(lib,id,fit),zones=keepouts(frame,source)
 const proof=hash({reference:metrics.proof,source,zones,frame,version:'PartScope/donor-annotation/1'})
 return {source,fit,frame,zones,proof,registration:metrics.proof,limits:metrics.limits}
}
