// TI DML0010A. The asymmetric VOUT lead frame is part of the package,
// not three uniformly spaced rectangles. Top view, pin 1 on the NW edge.
import {Shape} from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import sharp from 'sharp'
import {solids} from '../solids.mjs'
import {need} from '../../util.mjs'
import {readGLB,io} from '../../stock/shape.mjs'

const tin=[[.705,.691,.656],.86,.33]
const resin=[[.026,.024,.027],.055,.59]
export async function dml0010a(){
 const s=solids()
 // The 0.76 mm molded body sits on a 20 µm standoff. The flank metal
 // is exposed for about 0.20 mm, with no gull-wing leads on a WSON.
 const [w,h]=[2,3]
 for(const [face,key]of [[true,'surface artwork'],[false,'mould compound']]){
  const g=new RoundedBoxGeometry(w-.002,h,.755,3,.041).translate(0,0,.01)
  s.add(key,g,resin,([a,b,c],p,n)=>(n[3*a+2]+n[3*b+2]+n[3*c+2]>2.94)===face)
 }
 const depth=.195,z=-.3875+depth/2
 for(const y of [-1,-.5,0,.5,1])s.rect('tin terminal',-.875,y,z,.25,.24,depth,.005,tin)
 for(const y of [.5,1])s.rect('tin terminal',.875,y,z,.25,.24,depth,.005,tin)
 // Bottom view, 4223254/A rotated into the same board datum:
 // 8–10 share the inner 0.125 mm. Their 0.28 mm tabs are 0.56 mm apart.
 const fork=new Shape()
 fork.moveTo(.75,-.12)
 for(const y of [-.02,-.58,-1.14]){
  fork.lineTo(1,-y-.14);fork.lineTo(1,-y+.14)
  fork.lineTo(.875,-y+.14)
  if(y> -1)fork.lineTo(.875,-y+.42)
 }
 fork.lineTo(.75,1.28);fork.closePath()
 s.solid('tin common output',fork,depth,z,tin)
 const slug=new Shape()
 slug.moveTo(-.25,1.3);slug.lineTo(.55,1.3);slug.lineTo(.55,-1.3)
 slug.lineTo(-.55,-1.3);slug.lineTo(-.55,1);slug.closePath()
 s.solid('tin thermal pad',slug,depth,z,tin)
 // A neutral resin printing face, no article or batch information in
 // shared stock. Each instance's lettering belongs to its print job.
 const body=await s.write(),{scene,doc}=await readGLB(body.bytes)
 const face=scene.listChildren()[0].getMesh().listPrimitives().find(q=>q.getMaterial().getName()==='surface artwork')
 const pos=face.getAttribute('POSITION').getArray(),uv=new Float32Array(pos.length/3*2)
 for(let i=0;i<pos.length/3;i++){
  uv[i*2]=.5+pos[i*3]*1000/w
  uv[i*2+1]=.5-pos[i*3+1]*1000/h
 }
 const img=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="192"><rect width="128" height="192" fill="#2C2B2D"/><circle cx="21" cy="26" r="5.8" fill="#8B8984"/></svg>')).removeAlpha().png().toBuffer()
 const tex=doc.createTexture('pin 1 · printing stock').setMimeType('image/png').setImage(img)
 face.getMaterial().setBaseColorFactor([1,1,1,1]).setBaseColorTexture(tex)
 face.setAttribute('TEXCOORD_0',doc.createAccessor().setBuffer(doc.getRoot().listBuffers()[0]).setType('VEC2').setArray(uv))
 return {...body,bytes:Buffer.from(await io().writeBinary(doc))}
}

export async function validateDml(bytes){
 const {scene}=await readGLB(bytes),children=scene.listChildren()
 need(children.length===1&&children[0].getMesh()&&children[0].getMatrix().every((x,i)=>Math.abs(x-(i%5===0?1:0))<1e-7),'WSON 封装基准异常')
 const face=children[0].getMesh().listPrimitives().find(q=>q.getAttribute('TEXCOORD_0')&&q.getMaterial().getBaseColorTexture())
 need(face,'WSON 定位点标记缺失')
 const head=await sharp(face.getMaterial().getBaseColorTexture().getImage()).greyscale().raw().toBuffer({resolveWithObject:true})
 need(head.info.width===128&&head.info.height===192&&head.data[26*128+21]>100&&head.data[26*128+107]<78,'WSON 一脚标记错误')
 const tris=[]
 for(const primitive of children[0].getMesh().listPrimitives()){
  const mat=primitive.getMaterial()
  if(mat.getMetallicFactor()<.75)continue
  const p=primitive.getAttribute('POSITION').getArray(),ind=primitive.getIndices().getArray()
  const at=i=>[p[i*3]*1000,-p[i*3+1]*1000,p[i*3+2]*1000]
  for(let k=0;k<ind.length;k+=3){
   const t=[at(ind[k]),at(ind[k+1]),at(ind[k+2])]
   if(t.every(v=>v[2]<-.37))tris.push(t)
  }
 }
 let rays=0
 function probe(x,y,expect=true){
  rays++
  const hit=tris.some(([a,b,c])=>{
   const side=([u,v],[i,j])=>(i-u)*(y-v)-(j-v)*(x-u)
   const d=[side(a,b),side(b,c),side(c,a)]
   return Math.abs(d[0]+d[1]+d[2])>1e-10&&(Math.max(...d)<1e-7||Math.min(...d)>-1e-7)
  })
  need(hit===expect,'WSON 接触面检验失败 '+x+' / '+y,422,'GAUGE')
 }
 const pins=[[-.94,-1],[-.94,-.5],[-.94,0],[-.94,.5],[-.94,1],[.94,1],[.94,.5],[.94,-.02],[.94,-.58],[.94,-1.14]]
 for(const [i,[x,y]] of pins.entries()){
  const half=i<7?.12:.14
  for(const s of [-1,1]){
   probe(x,y+s*(half-.021));probe(x,y+s*(half+.026),false)
  }
  for(const d of [.778,.881,.975])probe(Math.sign(x)*d,y)
  probe(Math.sign(x)*.721,y,false)
 }
 // 8–10 are one bonded output island, unlike the seven discrete pads.
 for(const y of [-.30,-.86]){probe(.813,y);probe(.936,y,false)}
 for(const k of [-1,1]){
  probe(.528*k,0);probe(.574*k,0,false)
  probe(0,1.277*k);probe(0,1.322*k,false)
 }
 probe(-.48,-1.18,false);probe(.48,-1.18)
 return {contacts:pins.length,pins,rays,pitch:.5,thermal:[1.1,2.6],common:[8,9,10],thickness:.775}
}
const url='https://www.ti.com/lit/ds/symlink/tps22990.pdf'
export const tiDml={
 id:'ti-dml0010a',version:'1.0.1',title:'TI TPS22990 · DML0010A · WSON-10',
 group:'semiconductor',mount:'smd',footprint:'TI-DML0010A-WSON10-2x3-EP1.1x2.6',mpn:['TPS22990','TPS22990DMLR'],
 pins:10,pitch:.5,size:[2,3,.775],make:dml0010a,validate:validateDml,
 sources:[{title:'TI TPS22990 · Pin Configuration and Functions',url,page:3},{title:'TI RB990 · Package Option Addendum',url,page:27},{title:'TI 4223254/A · DML0010A outline',url,page:31}],
 note:'引脚 1–7 节距 0.50 mm，8–10 共用输出端，侧窗节距 0.56 mm。外形 2 × 3 mm，散热焊盘 1.1 × 2.6 mm。采用图示可选一脚切角，不含芯片内部。'
}
