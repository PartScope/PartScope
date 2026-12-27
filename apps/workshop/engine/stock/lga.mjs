import {ExtrudeGeometry,Path,Shape} from 'three'
import {need} from '../util.mjs'

// TE 2397198, sheets 4 (contact tips) and 5 (population). The terminal tails
// are displaced outwards relative to the tips. Values in mm; pin 1 at lower
// right. Masks are inclusive half-row spans starting at the centre seam.
// https://www.te.com/commerce/DocumentDelivery/DDEController?Action=srchrtrv&DocFormat=pdf&DocLang=English&DocNm=2397198&DocType=Customer+Drawing&PartCntxt=1-2397198-1
// Height of the insert, well shape and leaf profile are visual estimates.
// The machined bracket and the cap are separate members of the assembly.
function left(i){
 if(i<13)return i%2?[1,37,53,63,79,i===1?113:115]:[i===0?2:0,36,52,62,78,i===0?112:114]
 if(i>=41)return [[3,113],[6,110],[5,109],[6,50,64,108]][i-41]
 return i%2?[1,i>=23&&i<=33?113:115]:[i>=26&&i<=30||i===40?2:0,114]
}
function right(i){
 if(i<19)return i%2?[i===1?2:0,36,52,62,78,114]:[i===0?3:1,37,53,63,79,i===0?113:115]
 if(i>=40)return [[1,113],[2,112],[5,109],[6,110],[7,53,61,109]][i-40]
 return i%2?[0,114]:[1,115]
}
function e2(){
 const pins=[]
 for(const side of [-1,1])for(let i=0;i<45;i++){
  const rows=(side<0?left:right)(i)
  for(let k=0;k<rows.length;k+=2)for(let row=rows[k];row<=rows[k+1];row+=2){
   pins.push({x:side*(.767891+.81389*i),y:(side<0?26.92425:27.11425)-row*.4699,side})
  }
 }
 return {pins,windows:[[2.44146,6.108,25.61,4.622],[2.44146,-6.109,25.61,4.622]]}
}
export const inserts={
 'LGA4710-2':{title:'LGA4710-2 · E2 双窗针床',w:78.6,h:58,d:3.45,tip:.45,pitch:.81389,count:4710,create:e2}
}
export function pinPattern(format){
 const rule=inserts[format],data=rule.create()
 need(data.pins.length===rule.count,'针床阵列与公称触点数不同')
 return {...rule,...data}
}
function contour(C,cx,cy,w,h,r){
 const a=new C(),l=cx-w/2,b=cy-h/2,t=cy+h/2,f=cx+w/2
 a.moveTo(l+r,b);a.lineTo(f-r,b);a.quadraticCurveTo(f,b,f,b+r)
 a.lineTo(f,t-r);a.quadraticCurveTo(f,t,f-r,t)
 a.lineTo(l+r,t);a.quadraticCurveTo(l,t,l,t-r)
 a.lineTo(l,b+r);a.quadraticCurveTo(l,b,l+r,b)
 return a
}
// Rounded rectangular sections follow the folded spring. Each tip and its
// folded root form a single indexed island. Flat rectangular pads can't
// reproduce the opposed glints across the seam, even in a distant view.
function spring(m,x,y,side,z,height){
 const sections=[[.566,-.22,.17,.17],[.555,.04,.164,.14],[.472,.24,.145,.084],
  [.255,.54,.12,.073],[.085,.87,.112,.068],[.018,.94,.108,.065],[-.047,.86,.092,.059],[-.096,.68,.068,.048]]
 const p=[],n=[],tri=[],K=6
 for(let i=0;i<sections.length;i++){
  const [dx,dz,w,t]=sections[i]
  const a=sections[Math.max(i-1,0)],b=sections[Math.min(i+1,sections.length-1)]
  const vx=b[0]-a[0],vz=(b[1]-a[1])*height,inv=1/Math.hypot(vx,vz)
  const nx=vz*inv,nz=-vx*inv
  for(let k=0;k<K;k++){
   const phi=2*Math.PI*k/K,u=Math.sin(phi),v=Math.cos(phi)
   p.push(x+side*(dx+nx*v*t/2),y+side*w*u*.5,z+height*dz+nz*v*t/2)
   n.push(side*nx*v,side*u,nz*v)
   if(i){
    const q=i*K+k,r=i*K+(k+1)%K
    tri.push(q-K,r-K,r,q-K,r,q)
   }
  }
 }
 const last=(sections.length-1)*K
 for(let j=1;j<K-1;j++)tri.push(0,j+1,j,last,last+j,last+j+1)
 m.add('gold',p,n,tri)
}
export function insertMesh(format,m,solid){
 const {w,h,d,tip,pins,windows}=pinPattern(format),z=d-tip
 const face=contour(Shape,0,0,w-.12,h-.12,.7)
 for(const [x,y,a,b] of windows)face.holes.push(contour(Path,x,y,a+.12,b+.12,.34))
 const base=new ExtrudeGeometry(face,{depth:z-.12,steps:1,curveSegments:4,bevelThickness:.06,bevelSize:.06,bevelSegments:2})
 solid('polymer',base,0,0,.06)
 for(const {x,y,side} of pins){
  const root=x+side*.52
  // The land is dark around the stamped terminal, with a narrow chamfer.
  const offsets=[[-.24,-.18],[-.16,-.28],[.23,-.28],[.23,.16],[.14,.28],[-.24,.28]]
  const well=offsets.flatMap(([dx,dy])=>[root+side*dx,y+side*dy,z+.004])
  m.add('cavity',well,offsets.flatMap(()=>[0,0,1]),[0,1,2,0,2,3,0,3,4,0,4,5],[[.003,.003,.004],.01,.67])
  spring(m,x,y,side,z,tip)
 }
}
