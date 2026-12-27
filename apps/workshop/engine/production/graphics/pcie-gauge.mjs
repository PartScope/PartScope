// Dimensional inspection re-reads the production GLB. Its independent CEM
// coordinates intentionally do not come from the geometry generator.
import {getBounds} from '@gltf-transform/core'
import {readGLB,mm,span,centered} from '../../stock/shape.mjs'
import {need,round} from '../../util.mjs'

// Table 6-1, CEM R5.0, side viewed from the add-in card (B = primary).
const grounds={
 A:new Set([4,12,15,18,20,23,24,27,28,31,34,37,38,41,42,45,46,49,51,54,55,58,59,62,63,66,67,70,71,74,75,78,79,82]),
 B:new Set([4,7,13,16,18,21,22,25,26,29,32,35,36,39,40,43,44,47,49,52,53,56,57,60,61,64,65,68,69,72,73,76,77,80])
}
const check=(test,why)=>need(test,'PCIe CEM 5.0 x16 · '+why,422,'GAUGE')
const within=(v,n,d,why,verify=check)=>verify(Number.isFinite(v)&&Math.abs(v-n)<=d+1e-5,why+'，实测 '+round(v,5)+' mm，要求 '+n+' ± '+d+' mm')
const pos=n=>n<=11?.65+(n-1):13.65+(n-12)
export function pcieX16Gauge(io,g,plan,offset=0){
 const begin=io.total(),part=plan.parts.find(p=>p.id===g.owner)
 check(g.contacts===164&&g.pitch===1,'双面共 164 针，节距 1.00 mm')
 check(part&&part.side==='front'&&String(part.angle??0)==='0','采用元件面 B 朝上，挡板在左的正面坐标')
 const x0=part.x-42.15,y0=part.y+3.5,z0=part.z??0
 const at=(x,y,face=1)=>io.at(x0+x,y0-y,face)
 const surface=(x,y,face,gold,why)=>{
  const a=at(x,y,face)
  check(a?.id===g.owner&&(gold?a.gold:!a.metal),why+' ('+round(x,4)+', '+round(y,4)+')')
  return face*(a.z-z0)
 }
 const vacant=(x,y,why)=>check(!at(x,y),why)
 const report={id:g.id,type:g.type,owner:g.owner,contacts:164,pitch:1,pins:[],keys:[],rateGTs:32,standard:'PCI Express CEM 5.0 v1.0, 2021-06-09'}
 // Every surface-metal triangle in the 3 mm wipe area belongs to a
 // single land. This catches bridges and isolated stray plating even
 // if their geometry slips between normal probe positions.
 const [w,h]=plan.size,lands=new Map(),dies=[]
 for(const {position,index,possible,owner,gold,box} of io.heaps){
  if(!possible||box.max.x<x0||box.min.x>x0+84.3||box.max.y<y0-7||box.min.y>y0)continue
  const xmin=box.min.x-x0,xmax=box.max.x-x0
  if(owner===g.owner&&xmin<13.8&&xmax>83.7&&box.max.z-box.min.z<.04){
   dies.push({b:y0-box.max.y,t:y0-box.min.y,lo:box.min.z-z0,hi:box.max.z-z0})
  }
  for(let i=0;i<index.length;i+=3){
   const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3
   const z=position[a+2]*1000+offset-z0
   if(Math.abs(z)<.751)continue
   const y=h/2-y0,y1=position[a+1]*1000-y,y2=position[b+1]*1000-y,y3=position[c+1]*1000-y
   const low=Math.min(y1,y2,y3),high=Math.max(y1,y2,y3)
   if(high<2.601||low>5.599)continue
   const x=w/2-x0,x1=position[a]*1000+x,x2=position[b]*1000+x,x3=position[c]*1000+x
   const l=Math.min(x1,x2,x3),r=Math.max(x1,x2,x3)
   if(r<=0||l>=84.3)continue
   const face=z>0?'B':'A'
   const n=Math.round(x1-.65)+1-(x1>12.15?2:0),key=face+n
   check(n>=1&&n<=82&&gold&&owner===g.owner&&l>=pos(n)-.321&&r<=pos(n)+.321,key+' 接触区串连、杂铜或遮挡')
   const p=lands.get(key)||{l,r,low,high}
   p.l=Math.min(l,p.l);p.r=Math.max(r,p.r)
   p.low=Math.min(p.low,low);p.high=Math.max(p.high,high)
   lands.set(key,p)
  }
 }
 check(lands.size===164,'金手指数量不符，实测 '+lands.size)
 for(const face of [1,-1]){
  const side=face===1?'B':'A'
  const buried=dies.filter(q=>Math.sign(q.hi)===face)
  check(buried.some(q=>q.b<=2.6&&q.t>=5.6&&Math.max(Math.abs(q.lo),Math.abs(q.hi))<=.23),side+' 侧缺少全长深层屏蔽平面')
  check(buried.some(q=>Math.abs(q.t-2.4)<.01&&Math.abs(q.t-q.b-.71)<.01&&Math.min(Math.abs(q.lo),Math.abs(q.hi))>.24),side+' 侧缺少 N-1 横向接地条')
  let previous
  for(let n=1;n<=82;n++){
   const key=side+n,x=pos(n),gnd=grounds[side].has(n)&&n>=12
   const p=lands.get(key),measured=(p.l+p.r)/2
   within(measured,x,.021,key+' 指位')
   within(p.r-p.l,.60,.038,key+' 指宽')
   within(p.high-p.low,3,.038,key+' 有效长度')
   within(p.high,5.60,.038,key+' 北端基准')
   if(n>1)within(measured-previous,n===12?3:1,.038,key+' 节距')
   previous=measured
   for(const dx of [-.26,.26])for(const y of [2.625,4.1,5.575])
    within(surface(x+dx,y,face,true,key+' 接触镀层不连续'),.785,.005,key+' 镀层面高度')
   const type=gnd?' 未连接接地条':' 出现不应有的延长触指'
   for(const y of [2.52,5.62])surface(x,y,face,gnd,key+type)
   if(gnd)for(const y of [2.14,5.90])surface(x,y,face,true,key+' 未接入 I 形汇流条')
   report.pins.push({pin:key,face,x:round(measured,4),width:round(p.r-p.l,4),length:round(p.high-p.low,4),leading:round(p.low,4),ground:grounds[side].has(n)})
  }
 }
 for(const y of [.7,3.98,6.96]){
  for(const x of [-.021,11.221,12.15,13.079,84.321])vacant(x,y,'卡边外轮廓或键槽被挡住')
  for(const x of [.021,11.179,13.121,84.279])check(at(x,y)?.id===g.owner,'舌宽不符')
 }
 for(const [x,sign] of [[0,1],[11.2,-1],[13.1,1],[84.3,-1]]){
  vacant(x+sign*.22,.25,'缺少 0.50 × 45° 角切口')
  check(at(x+sign*.28,.25)?.id===g.owner,'角切口过大')
 }
 for(const x of [4.65,23.65,57.65,81.65]){
  for(const face of [1,-1]){
   const z=y=>surface(x,y,face,false,'前缘不应有镀层')
   const a=z(.05),b=z(1.05)
   const degrees=Math.atan(b-a)*180/Math.PI
   check(Math.abs(degrees-20)<.5,'插入端斜角偏离 20°')
   within((z(1.56)-a)/(b-a)+.05,1.30,.015,'楔形切深')
   report.bevel=round(degrees,3)
  }
  vacant(x,-.01,'插入前缘过长')
 }
 report.edge=84.3
 report.thickness=round(at(39.65,4,1).z-at(39.65,4,-1).z,4)
 within(report.thickness,1.57,.01,'触点外侧总厚')
 report.keys.push({x:12.15,width:1.90,openTo:7})
 for(const y of [2.14,5.90])for(let i=0;i<70;i++){
  const x=14.15+i
  vacant(x,y,'地过孔未贯穿 '+round(x,2)+' / '+y)
  for(const face of [1,-1])surface(x+.159,y,face,true,'接地过孔焊环缺失')
  const sleeve=io.segment([x0+x,y0-y,z0],[x0+x+.119,y0-y,z0])
  check(sleeve?.id===g.owner&&sleeve.metal&&Math.abs(sleeve.depth-.10)<.004,'地过孔镀铜筒缺失')
 }
 report.vias={south:70,north:70,finishedBore:.2,barWidth:.71}
 report.rays=io.total()-begin
 return report
}
export async function inspectStock(bytes,size,gauge){
 const {scene}=await readGLB(bytes)
 const box=getBounds(scene)
 const verify=gauge.type==='pcie-x16'?check:(valid,why)=>need(valid,gauge.type+' · '+why,422,'GAUGE')
 mm(span(box)).forEach((v,i)=>within(v,size[i],.001,'单件包围盒 '+i,verify))
 mm(centered(box)).forEach((v,i)=>within(v,0,.001,'单件中心 '+i,verify))
 const nodes=scene.listChildren(),node=nodes[0]
 verify(nodes.length===1&&node.getMesh()&&!node.listChildren().length&&
  node.getWorldMatrix().every((v,i)=>Math.abs(v-(i%5===0?1:0))<1e-7),'需要已应用变换的独立单件')
 const primitives=node.getMesh().listPrimitives().map(prim=>{
  const mat=prim.getMaterial()
  verify(mat&&prim.getIndices()&&prim.getAttribute('POSITION'),'缺少索引或实体材质')
  return {position:prim.getAttribute('POSITION').getArray(),index:prim.getIndices().getArray(),color:mat.getBaseColorFactor(),metal:mat.getMetallicFactor()}
 })
 const {verifyInterfaces}=await import('../gauges.mjs')
 const model={size,places:[{id:'unit',primitives}]}
 const plan={size,base:'unit',parts:[{id:'unit',x:size[0]/2,y:size[1]/2,z:0,side:'front',angle:'0'}],gauges:[{id:'verify-'+gauge.type,owner:'unit',...gauge}]}
 return verifyInterfaces(model,plan,0)[0]
}
export const validatePcieX16=bytes=>inspectStock(bytes,[84.3,7,1.57],{type:'pcie-x16',contacts:164,pitch:1})
