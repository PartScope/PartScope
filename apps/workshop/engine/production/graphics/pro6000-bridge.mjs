// Workstation sample, not an inferred manufacturer part number. The
// four rows of solder land centres are observed independently on each
// board. The two rails face into the sockets on the edge PCB. No hidden
// pin mapping, contacts underneath the carrier or signal nets are drawn.
import {ExtrudeGeometry,Shape} from 'three'
import {weld} from '@gltf-transform/functions'
import {solids} from '../solids.mjs'
import {io,readGLB} from '../../stock/shape.mjs'
const resin=[[.015,.019,.027],.041,.489],lid=[[.029,.034,.043],.043,.463]
const gold=[[.808,.545,.201],.937,.246],alloy=[[.53,.561,.591],.915,.338]
const survey='c38bf957553bce25973043ee0dd3fcb8115587944202332f477706711694f749'
const blank='https://www.techpowerup.com/336219/nvidia-rtx-pro-6000-blackwell-workstation-edition-pcb-layout-leaked-by-insider'
const gn='https://gamersnexus.net/gpus/nvidia-rtx-pro-6000-blackwell-benchmarks-tear-down-thermals-gaming-llm-acoustic-tests'
const rows=[-1.74,-.785,.785,1.74],centres=[-1.2625,1.2625]
const peg=.58,pitch=.635
const parts=[
 {id:'j3-main-4x30',main:true,sign:-1,title:'J3 · 主板背面双片板间座',footprint:'MEZZ-4X30-0635-2B-MAIN-REAR',width:23.83,height:4.91,depth:2.79,pilots:[[-10.62,-1.34],[10.59,-.04]]},
 {id:'j3-pcie-4x30',main:false,sign:1,title:'J3 · PCIe 子板双槽板间座',footprint:'MEZZ-4X30-0635-2S-PCIE-FRONT',width:23.99,height:4.96,depth:2.31,pilots:[[-10.75,.20],[10.45,.89]]}
]
const profile=(list)=>{
 const s=new Shape()
 list.forEach(([x,y],i)=>s[i?'lineTo':'moveTo'](x,y))
 s.closePath()
 return s
}
const sweep=(s,d,r)=>new ExtrudeGeometry(s,{depth:d-2*r,steps:1,curveSegments:3,bevelEnabled:true,bevelThickness:r,bevelSize:r,bevelOffset:-r,bevelSegments:2})
async function body({width,height,depth,main,sign,pilots}){
 const f=solids()
 // Positive t is always the distance away from the mounting surface.
 const block=(name,x,y,w,h,a,b,r=.04,style=resin)=>f.rect(name,x,y,sign*.5*(a+b),w,h,b-a,r,style)
 const stamp=(name,x,w,pts,r,style)=>{
  const s=profile(pts.map(([y,t])=>[-sign*t,-y]))
  const geom=sweep(s,w,r).rotateY(Math.PI/2).translate(x-w/2+r,0,0)
  f.add(name,geom,style)
 }
 // The chamfered end lands and two asymmetrical alignment pegs are
 // visible in the original photo. Do not make them interchangeable.
 const frame=(t0,t1,w,h,r)=>{
  const a=w/2,b=h/2
  const s=profile([[-a,b-.15],[-a+.15,b],[a-.15,b],[a,b-.15],[a,-b+.81],[a-.81,-b],[-a+.81,-b],[-a,-b+.81]])
  const geom=sweep(s,t1-t0,r)
  f.add('LCP base',geom.translate(0,0,Math.min(sign*t0,sign*t1)+r),resin)
 }
 frame(.123,main?1.378:.725,width,height,.047)
 for(const [x,y]of pilots)f.circle('locator',x,y,sign*(.139-peg)*.5,.913,.139+peg,resin)
 if(main){
  frame(1.335,1.462,width-.42,height-.294,.038)
  for(const a of centres){
   block('LCP blades',0,a,19.89,.604,1.432,depth,.115,lid)
  }
  for(const d of [-1,1]){
   block('LCP end stops',d*10.66,0,1.48,3.49,1.434,1.553,.049)
   block('LCP end stops',d*11.373,-.19,.32,3.72,1.437,1.552,.047,lid)
  }
 }else{
  frame(.686,1.028,width-.352,height-.292,.04)
  block('LCP separator',0,0,21.33,1.013,.991,2.266,.066,lid)
  for(const d of [-1,1]){
   block('LCP socket wall',0,2.171*d,20.28,.487,.998,depth,.059,lid)
   block('LCP socket end',d*10.425,0,.561,4.062,1.003,2.256,.067)
   block('LCP socket end',d*11.021,-.132,.683,3.47,1.009,1.966,.046,lid)
   block('LCP retention',d*11.42,-.154,.292,3.27,1.005,1.734,.046)
  }
 }
 for(let i=0;i<30;i++){
  const x=(i-14.5)*pitch
  for(const [j,y]of rows.entries()){
   // Physical solder tail only. No through-body net from solder tail
   // to mating face is posited.
   stamp('Sn termination',x,.321,[[y-.209,0],[y+.209,0],[y+.209,.073],[y+.171,.128],[y+.123,.157],[y-.131,.157],[y-.209,.086]],.008,alloy)
   const a=centres[j>>1],d=j%2?1:-1
   const pts=main?
    [[.296,1.458],[.347,1.458],[.403,1.713],[.403,2.544],[.382,2.662],[.314,2.742],[.248,2.747],[.236,2.689],[.286,2.64],[.305,2.53],[.305,1.722]]:
    [[.619,1.011],[.685,1.011],[.686,1.396],[.601,1.704],[.495,1.87],[.514,2.004],[.638,2.195],[.611,2.24],[.53,2.191],[.417,2.022],[.411,1.853],[.53,1.621],[.59,1.378]]
   stamp(main?'hard gold blade':'hard gold spring',x,.286,pts.map(([u,t])=>[a+u*d,t]),.009,gold)
  }
 }
 const out=await f.write(),{doc}=await readGLB(out.bytes)
 await doc.transform(weld())
 return {...out,bytes:Buffer.from(await io().writeBinary(doc))}
}
function gauge(spec,io,g,plan){
 const {sign,depth,main,pilots}=spec
 const error=(v,note)=>{if(!v)throw Error('J3 · '+spec.id+' · '+note)}
 const p=plan.parts.find(p=>p.id===g.owner)
 error(p?.side==='front'&&g.contacts===120&&g.pitch===.635,'引脚组、节距或安装基准不符')
 const q=Number(p.angle||0)*Math.PI/180,c=Math.cos(q),s=Math.sin(q)
 const start=io.total(),z=p.z-sign*.5*(depth-peg)
 const local=(x,y,t)=>[p.x+c*x-s*y,p.y+s*x+c*y,z+sign*t]
 const view=(x,y,a,b)=>io.segment(local(x,y,a),local(x,y,b))
 for(const [x,y]of pilots){
  const hit=view(x,y,-.84,0)
  error(hit?.id===p.id&&!hit.metal&&Math.abs(hit.depth-.26)<.015,'定位销伸入段')
  for(const a of [-1,1])error(!view(x+a*.534,y,-.71,-.024),'定位销直径')
 }
 for(let j=0;j<4;j++)for(let i=0;i<30;i++){
  const x=(i-14.5)*.635,y=[-1.74,-.785,.785,1.74][j]
  let hit=view(x,y,-.133,.092)
  error(hit?.id===p.id&&hit.metal&&!hit.gold&&Math.abs(hit.depth-.133)<.009,'焊脚 '+[i,j])
  error(!view(x+.253,y,-.133,.092),'焊脚间隙 '+[i,j])
  const a=j<2?-1.2625:1.2625,side=j%2?1:-1
  const cast=(u,t,near,far)=>io.segment(local(u,a+side*near,t),local(u,a+side*far,t))
  const t=main?2.103:1.925,near=main?.625:.18,far=main?.312:.555
  hit=cast(x,t,near,far)
  error(hit?.id===p.id&&hit.gold&&Math.abs(hit.depth-(main?.222:.234))<.012,'插合触面 '+[i,j])
  error(!cast(x+.243,t,near,far),'弹片间隙 '+[i,j])
  if(!main)error(!view(x,a,2.54,1.103),'插合通道受阻 '+i)
 }
 for(const s of [-1,1]){
  error(!view(11.655*s,2.224,-.17,1.30),'斜角方向')
  const hit=view(11.655*s,-2.224,-.17,1.30)
  error(hit?.id===p.id&&!hit.metal,'直角方向')
 }
 return {id:g.id,type:g.type,owner:p.id,contacts:120,pitch:.635,rays:io.total()-start,keys:2,
  checks:{bank:main?'blade':'socket',rows:4,columns:30,pilots:2,survey}}
}
export const bridgeStandards=parts.map(q=>({
 id:q.id,title:q.title,footprint:q.footprint,version:'1.0.0',
 group:'connector',mount:'smd',pins:120,pitch,
 size:[q.width,q.height,Number((q.depth+peg).toFixed(3))],
 fit:{rows,columns:30,survey,face:q.main?'back':'front',normal:q.sign,pilots:q.pilots,pilotClearance:1.13,depth:q.depth,datum:q.sign*(q.depth-peg)*.5},
 sources:[{title:'TechPowerUp 转载同款空板 · 两组独立 4 × 30 焊区',url:blank},{title:'GamersNexus 实卡拆解 · PCIe 子板与主板对接面',url:gn}],
 note:'按工作站版实物双面焊区估测 0.635 mm 节距。两侧各 120 处焊位，插合触面、外壳高度和定位销仅供形体配准。不指定品牌、型号、弹片压缩量及隐藏的针脚映射。',
 make:()=>body(q),gauge:(io,g,plan)=>gauge(q,io,g,plan)
}))
