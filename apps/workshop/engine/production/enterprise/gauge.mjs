// Independent receiving inspection. Do not import dimensions or placement
// data from the mesh generator. Tests operate on the assembled GLB in mm.
import {need,round} from '../../util.mjs'

const assert=(ok,why)=>need(ok,why,422,'GAUGE')
function close(x,want,tol,name){
 assert(Number.isFinite(x)&&Math.abs(x-want)<=tol+.00001,
   name+' 实测 '+round(x,4)+'，应为 '+want+' ± '+tol)
}
const scalar=n=>round(n,5)
function conductors(io,owner,transform){
 // Count connected gold islands after welding at 0.1 µm. The count is
 // independent of primitive batching, surface seams and unindexed faces.
 const labels=new Map(),roots=[],vertices=[]
 const find=i=>{
  let p=i
  while(roots[p]!==p)p=roots[p]
  while(i!==p){const k=roots[i];roots[i]=p;i=k}
  return p
 }
 for(const h of io.heaps){
  if(h.owner!==owner||!h.possible)continue
  assert(h.gold,'插接触点缺少可核对的镀金材质')
  const {position:a,index:b}=h
  const chunk=[]
  for(let i=0;i<a.length;i+=3){
   const v=transform(a[i]*1000,a[i+1]*1000,a[i+2]*1000)
   const k=v.map(c=>Math.round(c*10000)).join(':')
   if(!labels.has(k)){labels.set(k,roots.length);roots.push(roots.length);vertices.push(v)}
   chunk.push(labels.get(k))
  }
  for(let i=0;i<b.length;i+=3){
   const root=find(chunk[b[i]])
   roots[find(chunk[b[i+1]])]=root
   roots[find(chunk[b[i+2]])]=root
  }
 }
 const islands=new Map()
 vertices.forEach((v,i)=>{
  const k=find(i)
  if(!islands.has(k))islands.set(k,{lo:[Infinity,Infinity,Infinity],hi:[-Infinity,-Infinity,-Infinity]})
  const {lo,hi}=islands.get(k)
  for(let j=0;j<3;j++){lo[j]=Math.min(v[j],lo[j]);hi[j]=Math.max(v[j],hi[j])}
 })
 return Array.from(islands.values(),({lo,hi})=>({
  y:(lo[1]+hi[1])/2,face:lo[2]>0?1:-1,width:hi[1]-lo[1],start:-hi[0],end:-lo[0],
  z:lo[2]>0?hi[2]:lo[2],height:hi[2]-lo[2]
 }))
}
const longSerial=new Set(('P3 P4 P5 P6 P7 P10 P12 P13 S1 S4 S7 E9 E12 E15 S8 S11 S14 S16 S19 S22 S25 S28 E19 E22').split(' '))
export function enterpriseGauge(io,g,plan,offset=0){
 const [L,W]=plan.size,D=plan.thickness,edge=g.type==='sff-ta-1002-1c',u2=g.type==='sff-8639'
 const count=edge?56:u2?68:22,step=edge?.6:1.27
 assert(g.contacts===count&&g.pitch===step,'机械量规的触点数或主间距不符')
 const e3=edge&&Math.abs(W-76)<.26,short=edge&&Math.abs(W-33.75)<.26
 if(edge){
  if(e3){
   assert([112.75,142.20].some(v=>Math.abs(L-v)<=.41),'E3 机身长度不符')
   close(D,7.5,.25,'E3 1T 厚度')
  }else{
   close(W,short?33.75:38.4,.25,'E1 宽度')
   close(L,short?118.75:318.75,short?.4:.55,'E1 长度')
   assert((short?[9.5,15,25]:[9.5,18]).includes(D),'不支持此 E1 厚度的装配基准')
  }
 }else{
  close(W,69.85,.25,'2.5 英寸机身宽度')
  close(L,100.25,.35,'2.5 英寸机身长度')
 }
 const y0=edge?e3?W-27.7:12.415:W/2+4.80
 const z0=edge?short?D/2-4.75:0:2.92-D/2
 const hand=edge&&!e3?1:-1
 const start=io.total(),pins=[],keys=[]
 const islands=conductors(io,g.owner,(x,y,z)=>[x-L/2,(W/2-y-y0)*hand,(z+offset-z0)*hand])
 assert(islands.length===count,'导体数量不符，应为 '+count+'，实测 '+islands.length)
 const point=(x,y,z)=>[L-x,y0+y*hand,z0+z*hand]
 const shot=(x,y,face)=>io.segment(point(x,y,face*3.6),point(x,y,-face*3.6))
 const clear=(a,b,n)=>assert(!io.segment(point(...a),point(...b)),n+' 装配净空遭侵占')
 const probe=(x,y,face,gold,n)=>{
  const h=shot(x,y,face)
  assert(h?.id===g.owner&&h.gold===gold,n+' 的实体表面、导体或遮挡异常')
  return (h.z-z0)*hand
 }
 const verify=(name,y,face,width,z,early)=>{
  const k=islands.findIndex(t=>t.face===face&&Math.abs(t.y-y)<.12)
  assert(k>=0,'触点错位或接反 '+name)
  const p=islands.splice(k,1)[0]
  close(p.y,y,edge?.05:.075,name+' 中心')
  close(p.width,width,width===.45?.03:.05,name+' 宽度')
  close(p.start,edge?early?.88:1.28:early?.5:1,edge?.10:.15,name+' 退距')
  close(p.end,edge?3:4.9,.12,name+' 根部')
  close(p.z,z,.08,name+' 高度')
  close(p.height,edge?.035:.08,edge?.025:.05,name+' 厚度')
  for(const x of [p.start+.055,(p.start+p.end)/2,p.end-.055])
    close(probe(x,y,face,true,name),z,.08,name+' 导通面')
  probe(p.start-.12,y,face,false,name+' 前沿')
  for(const side of [-1,1])probe((p.start+p.end)/2,y+side*(width/2+.055),face,false,name+' 侧隙')
  pins.push({number:name,y:scalar(p.y),face,width:scalar(p.width),height:scalar(p.z),
   setback:scalar(p.start),length:scalar(p.end-p.start),level:early?1:2})
 }
 if(edge){
  // SFF-TA-1009 table 5-3. A1..A6 are early, B1..B6 are not.
  for(const face of [1,-1])for(let n=1;n<=28;n++)verify((face>0?'A':'B')+n,
   .60*(n-1)-8.015,face,.38,face*.785,[13,16,19,22,25,28].includes(n)||face===1&&n<7)
  for(const face of [1,-1]){
   const high=probe(.53,0,face,false,'卡边倒角'),low=probe(.09,0,face,false,'卡边倒角')
   const degrees=Math.atan((high-low)*face/.44)*180/Math.PI
   close(degrees,30,5,'导入斜面角度')
   keys.push({face,chamferDeg:scalar(degrees)})
   probe(1.2,9.16*face,1,false,'卡边外轮廓')
   clear([.08,9.01*face,1],[.08,9.01*face,-1],'卡边 45° 切角')
   clear([-.08,9.39*face,1],[e3?6.92:7.42,9.39*face,1],'侧向导入区')
   for(const y of [-8.4,0,8.4])clear([-.08,y,face*.96],[e3?6.92:7.42,y,face*.96],'卡边插入区')
  }
 }else{
  // SFF-TA-8639 fig 6-1, viewed toward the keyed face. FIT single-sided
  // device plug shares just the two outer banks, not the centre rib.
  const ps='P15 P14 P13 P12 P11 P10 P9 P8 P7 P6 P5 P4 P3 P2 P1'.split(' ')
  const ss='S7 S6 S5 S4 S3 S2 S1'.split(' ')
  for(const [names,first] of [[ps,-15.875],[ss,8.255]]){
   names.forEach((name,i)=>verify(name,first+i*1.27,1,.84,.65,longSerial.has(name)))
  }
  if(u2){
   ;['E6','E5','E4','E3','E2','E1'].forEach((name,i)=>verify(name,3.08+i*.8,1,.45,1.67,false))
   const reverse='E25 E24 E23 E22 E21 E20 E19 E18 E17 S28 S27 S26 S25 S24 S23 S22 S21 S20 S19 S18 S17 S16 S15 S14 S13 S12 S11 S10 S9 S8 E16 E15 E14 E13 E12 E11 E10 E9 E8 E7'.split(' ')
   reverse.forEach((name,i)=>verify(name,i*.8-15.72,-1,.45,-.58,longSerial.has(name)))
   close(probe(2.6,5.08,1,false,'中央键桥'),1.59,.08,'键桥')
   keys.push({center:5.08,width:4.85,bridged:true})
  }else{
   for(const y of [4.01,5.08,6.15])clear([-.1,y,0],[4.8,y,0],'SATA 两舌间隙')
   for(const y of [3.29,6.86])close(probe(2.6,y,1,false,'L 形键'),1.67,.08,'L 形键')
   keys.push({center:5.08,opening:2.41,bridged:false})
  }
  for(const face of [1,-1]){
   for(const y of [-14,0,14])clear([-.1,y,face*1.05],[4.7,y,face*1.05],'设备端插入区')
   clear([-.1,20*face,0],[4.72,20*face,0],'导轨腔')
   probe(2,21*face,1,false,'导轨外壁')
   const high=probe(.23,-10,face,false,'舌端斜面'),low=probe(.07,-10,face,false,'舌端斜面')
   close(Math.atan((high-low)*face/.16)*180/Math.PI,45,5,'舌端斜面角度')
  }
 }
 assert(islands.length===0,'存在量规外导体')
 return {id:g.id,type:g.type,owner:g.owner,contacts:count,pitch:step,pitches:u2?[1.27,.8]:[step],
  rays:io.total()-start,pins,keys,datum:point(0,0,0).map(scalar),deviations:[]}
}
