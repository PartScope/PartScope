// Actual add-in card interfaces, in mm. They are generated independently of
// the board and are accepted only after reading back the public stock bytes.
import {LatheGeometry,Vector2,Shape,ExtrudeGeometry} from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {weld} from '@gltf-transform/functions'
import {solids} from '../solids.mjs'
import {need,sha} from '../../util.mjs'
import {readGLB,io} from '../../stock/shape.mjs'
import {x16Pinout} from './pcie.mjs'
import {power12v2x6} from './power.mjs'
import {ad103} from './noctua4080-survey.mjs'

async function pack(f){
 const v=await f.write()
 const {doc}=await readGLB(v.bytes)
 await doc.transform(weld())
 return {...v,bytes:Buffer.from(await io().writeBinary(doc))}
}

// PCIe CEM 4.0 §9.2.6, Figure 78. Reuse only the numbered x16 pin
// datums. There is no 32 GT/s I-bar fence on this 16 GT/s specimen.
export async function cem4(){
 const f=solids(),core=[[.35,.245,.089],.035,.537],cut=[[.542,.378,.153],.03,.516]
 const crease=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]
 for(const [l,r] of [[0,11.2],[13.1,84.3]]){
  const section=y=>{
   const z=.75-Math.max(1.3-y,0)*Math.tan(Math.PI/9)
   const c=Math.max(.5-y,0)
   return [[l+c,y,-z],[l+c,y,z],[r-c,y,z],[r-c,y,-z]]
  }
  for(const [a,b] of [[0,.5],[.5,1.3],[1.3,7]]){
   const faces=crease.filter((_,i)=>i>1||i===0&&a===0||i===1&&b===7)
   f.poly(a<1.3?'FR4 bevel':'FR4',[...section(a),...section(b)],faces,a<1.3?cut:core)
  }
  for(const d of [-1,1])f.rect('Mask',(l+r)/2,-6.314,d*.759,r-l,1.372,.018,.007,[[.01,.014,.017],.03,.53])
 }
 const m=[[.864,.548,.154],.938,.213]
 for(const {number,x,side} of x16Pinout){
  const from=['A1','B81'].includes(number)?2.40:1.69
  const z=side==='B'?.7675:-.7675
  // Individual polished contact with a rounded entry. Round-over of
  // the stamping silhouette is visible in DE-14, radii are fitted.
  const s=new Shape(),l=x-.35,r=x+.35,t=5.6
  s.moveTo(l,from+.18);s.quadraticCurveTo(l,from,l+.18,from)
  s.lineTo(r-.18,from);s.quadraticCurveTo(r,from,r,from+.18)
  s.lineTo(r,t-.034);s.quadraticCurveTo(r,t,r-.034,t);s.lineTo(l+.034,t)
  s.quadraticCurveTo(l,t,l,t-.034);s.closePath()
  f.add('Contact Au',new ExtrudeGeometry(s,{bevelEnabled:false,depth:.035,curveSegments:5}).translate(0,0,z-.0175),m)
 }
 return pack(f)
}

// H+ and H++ share the reverse keyed cavity layout. Build the already
// validated socket body and through-hole elbows, then put the CEM 5.0
// tapered contact sections at their H+ stations. Do this at fabrication,
// never stretch or modify a checked-in stock model in the viewer.
export async function twelveVHPWR(){
 const source=await power12v2x6('covered')
 const {doc}=await readGLB(source.bytes)
 const gs=doc.getRoot().listMeshes()[0].listPrimitives().filter(p=>p.getMaterial().getName()==='pin')
 need(gs.length===1,'H+ family socket must retain a distinct contact group',422,'GAUGE')
 const attr=gs[0].getAttribute('POSITION'),v=attr.getArray()
 let main=0,signal=0
 for(let i=0;i<v.length;i+=3){
  const s=7.895-1000*v[i+1],z=4.035+1000*v[i+2]
  if(s>2.8)continue
  if(z>8){v[i+1]+=.00125;signal++}
  else{v[i+1]-=.00025;main++}
 }
 need(main>0&&signal>0,'Missing H+ blade groups',422,'GAUGE')
 attr.setArray(v)
 return {...source,bytes:Buffer.from(await io().writeBinary(doc))}
}

export async function kpa(){
 const f=solids()
 // KPA nominal 180-contact case. Use physical 0.47 mm solder spheres
 // flattened at the two lands to a 0.34 mm finished stand-off.
 const joint=[[0,0],[.183,0],[.202,.012],[.227,.084],[.235,.17],[.227,.256],[.202,.328],[.183,.34],[0,.34]]
 const q=new LatheGeometry(joint.map(t=>new Vector2(...t)),16).rotateX(Math.PI/2)
 for(const x of [-6.5,-5.5,-4.5,-3.5,-2.5,2.5,3.5,4.5,5.5,6.5])
  for(let n=0;n<18;n++)
   f.add('post-reflow alloy',q.clone().translate(x*.75,(n-8.5)*.75,0),[[.649,.63,.606],.919,.283])
 q.dispose()
 f.rect('organic substrate',0,0,.425,12,14,.17,.052,[[.012,.038,.028],.015,.48])
 f.rect('mould compound',0,0,.805,11.935,13.935,.59,.083,[[.026,.026,.032],.019,.622])
 return pack(f)
}

export async function processor(){
 const f=solids(),[w,h]=ad103.size,[a,b]=ad103.die
 need(ad103.digest===sha(Buffer.from(JSON.stringify(ad103.hits)))&&ad103.hits.length===85,'AD103 sample changed',422,'SURVEY')
 const board=[[.01,.091,.143],.061,.463]
 f.rect('package edge',0,0,.46,w,h,.92,.15,[[.01,.143,.17],.02,.552])
 f.rect('blue carrier',0,0,1.01,w-.099,h-.099,.18,.053,board)
 f.rect('die shoulder',0,0,1.185,a+1.29,b+1.29,.17,.071,[[.195,.191,.175],.73,.368])
 f.rect('silicon',0,0,1.5075,a,b,.475,.084,[[.012,.011,.019],.37,.19])
 const small=(name,x,y,z,w,h,d,r,style)=>f.add(name,new RoundedBoxGeometry(w,h,d,1,r).translate(x,-y,z+d/2),style)
 for(const [,x,y,w,h] of ad103.hits){
  const dx=w>h?.248:0,dy=h>w?.248:0
  small('micro ceramic',x,y,1.12,w>h?.36:.316,h>w?.36:.316,.25,.024,[[.468,.381,.27],.021,.472])
  for(const t of [-1,1])small('post-reflow alloy',x+t*dx,y+t*dy,1.10,w>h?.144:.321,h>w?.144:.321,.289,.029,[[.626,.608,.584],.91,.249])
 }
 const m=[[.838,.583,.195],.914,.27],name='package index'
 for(const [type,x,y,d] of ad103.landmarks){
  if(type==='corner'){
   const p=new Shape()
   p.moveTo(x-d/2,-y+d/2);p.lineTo(x+d/2,-y+d/2);p.lineTo(x-d/2,-y-d/2);p.closePath()
   f.solid(name,p,.014,1.107,m)
  }else if(type==='square')small(name,x,y,1.10,d,d,.014,.005,m)
  else if(type==='cross'){
   small(name,x,y,1.10,d,.16,.014,.005,m)
   for(const t of [-1,1])small(name,x,y+t*(d+.16)/4,1.10,.16,(d-.16)/2,.014,.005,m)
  }else f.circle(name,x,y,1.107,d,.014,m)
 }
 return pack(f)
}
