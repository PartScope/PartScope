import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {hash,sha} from '../engine/util.mjs'
import {rectCorners,invert,dist} from '../lib/spatial.js'
import {sample,locate,keepouts,interference} from '../engine/crew/donor/annotation-frame.mjs'
import {mappedPart} from '../engine/crew/donor/annotation-geometry.mjs'
import {survey,audit,unclaimed} from '../engine/crew/donor/annotation-survey.mjs'
import {blank,patch,recompute,editSchema} from '../engine/crew/donor/annotation-ops.mjs'
import {annotatedImage,regionsOf} from '../engine/crew/donor/annotation-image.mjs'
import {donorAnnotationResult,donorAnnotationState} from '../engine/crew/donor/annotation.mjs'
import {issueDonorGrant,donorResult,donorState} from '../engine/crew/donor/index.mjs'
import {target} from '../engine/crew/donor/refs.mjs'

// Synthetic asymmetric high-contrast calibration chart. No photograph or
// captured positions are used here. Millimeters deliberately differ from
// the production card and the image has no association with a product.
const expected='aabbccddeeff1122'
const f={edgeX:70,top:4.75,bottom:36,pcbWidth:133.35,left:3.325,right:136.675,
 z:.75,seatZ:.135,thickness:1.23,keyX:68.575}
const pxToMM=[.1,0,-2,0,-.1,36,0,0,1]
const fit={pxToMM,mmToPX:invert(pxToMM),maxCheck:.14,points:
 ['hole','upper','lower'].flatMap(a=>['left','right'].map((b,i)=>({name:a+'-'+b,px:[i,1]})))}
const basis={frame:f,fit,source:{id:'chart',width:1410,height:370,transform:fit,hash:'chart'},proof:'demo'}
basis.zones=keepouts(f,basis.source)
const abs=(a,b)=>assert.ok(Math.abs(a-b)<.0001,a+' != '+b)
const form=(id,category,l,t,w,h)=>({id,category,sourceBox:[l,t,w,h]})
test('layout is reflected to front XY, placed at the opposite board face and has no invented height',()=>{
 const p=mappedPart(basis,form('D01','dram',160,165,81,92))
 abs(p.w,8.1);abs(p.h,9.2)
 abs(p.x,118.625);abs(p.y,21.1)
 assert.equal(p.side,'back')
 assert.equal(p.z,.135)
 assert.equal(p.zBasis,'seat')
 assert.equal(p.d,null)
 assert.deepEqual(p.uncertainty,{xy:.25,z:null,height:null})
 assert.equal(p.level,'inferred')
 assert.equal(p.sourceHash,basis.source.hash)
 assert.deepEqual(p.sourceBox,[160,165,81,92])
 const [rawX,rawY]=sample(f,fit,[p.x,p.y])
 abs(rawX,200.5);abs(rawY,211)
 assert.equal(p.proof,'chart')
 assert.ok(dist(locate(f,fit,[rawX,rawY]),[p.x,p.y])<1e-5)
})
test('rotated four-corner measurements preserve width and recover the correct reflected angle',()=>{
 const quad=rectCorners({x:800,y:110,w:33,h:14,angle:48.2})
 const led={id:'LED3',category:'led',quad}
 const p=mappedPart(basis,led)
 abs(p.w,3.3);abs(p.h,1.4);abs(p.angle,-48.2)
 const projection=rectCorners(p).map(pt=>sample(f,fit,pt))
 assert.ok(quad.every(q=>projection.some(t=>dist(t,q)<.001)))
 assert.throws(()=>mappedPart(basis,{...led,quad:[...quad].reverse()}),/顺时针/)
 assert.throws(()=>mappedPart(basis,{...led,sourceBox:[780,91,43,43]}),/其中一种/)
 assert.throws(()=>mappedPart(basis,{...led,quad:[...quad.slice(0,3),[810,130]]}),/四角/)
})
test('non-affine plane retains position and exposes extrapolation uncertainty',()=>{
 const pxToMM=[.1,-.002,-2,.006,-.101,31,.000022,.000033,1]
 const camera={...fit,pxToMM,mmToPX:invert(pxToMM)}
 const inclined={...basis,fit:camera}
 for(const p of [[530,106],[896,237],[103,160]]){
  assert.ok(dist(sample(f,camera,locate(f,camera,p)),p)<1e-6)
 }
 const a=mappedPart(inclined,form('C1','capacitor',400,85,13,9))
 const b=mappedPart(inclined,form('C2','capacitor',400,215,13,9))
 assert.ok(a.uncertainty.xy>b.uncertainty.xy)
})
test('replay rejects an invalid identity, invisible material claims, bad footprint or out-of-board region',()=>{
 const p=form('A1','ic',660,161,35,38)
 for(const q of [{name:'unproven'},{d:1},{x:100},{verified:true},{angle:90},{material:'gold'},
  {sourceHash:'x'},{level:'verified'},{package:'land'},{id:'EDGE1'},
  {id:'D8FH1'},{sourceBox:[674,2,40,40]},{sourceBox:[1308,450,10,10]},
  {sourceBox:[100,100,.1,.4]},{category:'spd'}])assert.throws(()=>mappedPart(basis,{...p,...q}))
})
test('holes, side latches, flared key and contact strip are keepouts after reflection',()=>{
 const zones=basis.zones
 assert.equal(zones.length,8)
 for(const z of zones){
  const part={id:'U1',x:z.x,y:z.y,w:.23,h:.45,angle:38}
  assert.ok(interference([part],zones).some(i=>i.includes(z.id)))
 }
 const left=zones.find(z=>z.id==='HOLE_LEFT')
 assert.equal(left.annulus,null)
 assert.equal(left.r,.75)
 assert.deepEqual(left.observed,[1,1])
 const a={id:'A1',x:70,y:10,w:2,h:2,angle:0}
 assert.equal(interference([a,{...a,id:'A2',x:71.95}],zones).length,1)
 assert.equal(interference([a,{...a,id:'A2',x:72}],zones).length,0)
})
async function chart(){
 const {width:W,height:H}=basis.source
 const data=Buffer.alloc(W*H*3,80)
 const marks=[]
 const draw=(p,gray)=>{
  marks.push(p)
  const [x,y,w,h]=p.sourceBox||[]
  const points=p.quad||rectCorners({x:x+w/2,y:y+h/2,w,h})
  const l=Math.floor(Math.min(...points.map(a=>a[0]))),t=Math.floor(Math.min(...points.map(a=>a[1])))
  const r=Math.ceil(Math.max(...points.map(a=>a[0]))),b=Math.ceil(Math.max(...points.map(a=>a[1])))
  for(let v=t;v<b;v++)for(let u=l;u<r;u++){
   if(!points.every(([px,py],i)=>{const [a,b]=points[(i+1)%4];return (a-px)*(v+.5-py)-(b-py)*(u+.5-px)>=0}))continue
   const i=3*(v*W+u)
   for(let c=0;c<3;c++)data[i+c]=gray
  }
 }
 for(let i=0;i<8;i++)draw(form('D'+(i+1),'dram',82+i*116+(i>=4?264:0),191,70,80),40)
 draw(form('U1','ic',662,90,25,18),42)
 draw(form('U2','pmic',707,113,36,38),37)
 draw(form('M1','inductor',630,127,25,25),163)
 draw({id:'L1',category:'led',quad:rectCorners({x:567,y:91,w:27,h:13,angle:-37})},224)
 draw(form('L2','led',660,231,31,15),221)
 draw(form('P1','pad',924,98,9,7),200)
 draw(form('T1','testpoint',65,75,8,8),223)
 for(const [n,x] of [104,625,1156].entries())draw(form('C'+n,'passive',x,174,13,7),172)
 const bytes=await sharp(data,{raw:{width:W,height:H,channels:3}}).png().toBuffer()
 const ref={...basis,source:{...basis.source,hash:sha(bytes)}}
 return {specimen:await survey(ref,bytes),bytes,marks}
}
test('optical audit succeeds only after complete individually measured synthetic chart; receipt rejects tampering',async()=>{
 const {specimen,bytes,marks}=await chart()
 const {next,failed}=patch(specimen,blank(),{expected,parts:marks})
 assert.deepEqual(failed,[])
 assert.deepEqual(next.issues,[])
 assert.equal(next.parts.length,marks.length)
 assert.equal(next.inventory.counts.dram,8)
 assert.equal(unclaimed(specimen,next.parts).length,0)
 assert.deepEqual(recompute(specimen,next),next)
 for(const mutate of [v=>v.parts[0].x++,v=>v.inputs[0].sourceBox[0]++,v=>v.inventory.parts=1,v=>v.survey='changed',v=>v.parts[0].uncertainty.xy=9]){
  const stale=structuredClone(next)
  mutate(stale);assert.throws(()=>recompute(specimen,stale))
 }
 const img=await annotatedImage(specimen,bytes,next,{overlay:'measure',labels:true,crop:[345,86,370,192],maxEdge:780})
 assert.deepEqual(img.region,[345,86,370,192])
 assert.equal((await sharp(img.image).metadata()).width,780)
 const broken=Buffer.from(bytes);broken[0]^=1
 await assert.rejects(survey(specimen.basis,broken),/哈希/)
})
test('missed large structures, empty background, overlaps and exclusions are never silently passed',async()=>{
 const {specimen,marks}=await chart()
 const {next}=patch(specimen,blank(),{expected,parts:marks})
 const q=patch(specimen,next,{expected,remove:['U1','D1','M1','L1'],parts:[form('U3','ic',1000,56,23,20)]})
 assert.equal(q.failed.length,1)
 assert.ok(q.next.issues.some(t=>t.includes('大封装')))
 assert.ok(q.next.issues.some(t=>t.includes('模压')))
 assert.ok(q.next.issues.some(t=>t.includes('SPD')))
 assert.ok(q.next.issues.some(t=>t.includes('旋转')))
 assert.ok(q.next.inventory.required>0)
 const pending=regionsOf(specimen,q.next,'pending')
 const unresolved=patch(specimen,q.next,{expected,exclusions:[{regions:pending.map(v=>v.id),reason:'unclear'}]})
 assert.ok(unresolved.next.issues.some(t=>t.includes('大块')))
 const duplicate=patch(specimen,next,{expected,parts:[{...marks[0],id:'D12'}]})
 assert.ok(duplicate.next.issues.some(t=>t.includes('重叠')))
 const opt=audit(specimen,next.parts,[{region:'R981'}])
 assert.ok(opt.issues.some(t=>t.includes('R981')))
})
test('candidate optical picks bind exact native bounds and forbid package identity or inferred arrays',async()=>{
 const {specimen}=await chart()
 const region=specimen.regions.find(r=>r.box[2]===9)
 assert.ok(region)
 const q=patch(specimen,blank(),{expected,picks:[{category:'pad',groups:[region.id]}]})
 assert.deepEqual(q.next.parts[0].sourceBox,region.box)
 assert.equal(q.next.parts[0].id,'X'+region.id.slice(1))
 for(const k of ['led','dram','pmic','ic']){
  const q=patch(specimen,blank(),{expected,picks:[{category:k,groups:[region.id]}]})
  assert.equal(q.failed.length,1)
 }
 assert.throws(()=>editSchema.parse({expected,approval:true}))
 assert.throws(()=>editSchema.parse({expected,exclusions:[{reason:'verified',regions:[region.id]}]}))
})
function fixture(){
 const cache=new Map(),id='synthetic-royal',doc={id,identity:{sku:target},category:'ram'}
 const state={doc,digest:hash(doc),rev:1}
 const lib={db:{isTransaction:false},read:()=>state,head:()=>state,cache:(k,v)=>v?cache.set(k,v):cache.get(k),tx:f=>f()}
 return {id,lib,state,cache}
}
test('one grant remains bound to the same project, revision and job; unverified records cannot progress',async()=>{
 const {id,lib,state}=fixture()
 const user='金色版本的裸板可以用银色板的代替 把阻塞解决掉'
 assert.throws(()=>issueDonorGrant(lib,id,'job',''),/操作员/)
 const g=issueDonorGrant(lib,id,'job',user)
 assert.deepEqual(issueDonorGrant(lib,id,'job',user),g)
 assert.throws(()=>issueDonorGrant(lib,id,'other',user),/另一工单/)
 assert.equal(donorState(lib,id,g).phase,'capture')
 assert.equal((await donorResult(lib,id,g)).ok,false)
 assert.equal(donorAnnotationState(lib,id,g).phase,'blocked')
 assert.equal((await donorAnnotationResult(lib,id,g)).ok,false)
 state.rev++
 assert.equal(donorState(lib,id,g).phase,'blocked')
 assert.equal(donorState(lib,id,{...g,rev:2}).phase,'blocked')
 assert.throws(()=>issueDonorGrant(lib,id,'job',user),/另一工单/)
})
