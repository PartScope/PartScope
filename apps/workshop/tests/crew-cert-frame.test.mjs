import test from 'node:test'
import assert from 'node:assert/strict'
import {hash} from '../engine/util.mjs'
import {evidenceKey} from '../engine/crew/geometry/evidence.mjs'
import {surveyKey,spec} from '../engine/crew/cert/contract.mjs'
import {resolveReceipt} from '../engine/crew/cert/evidence.mjs'
import {observed,checkedFrame,measureBoreAxes} from '../engine/crew/cert/frame.mjs'
import {probeScene} from '../engine/crew/cert/probes.mjs'
import {placementChecks,assemblyPhotoPoint,partAt} from '../engine/assembly.mjs'
import {bindFit,method} from '../engine/fit-record.mjs'
import {policy} from '../rules/contract.mjs'

// Abstract metrology fixture. Front camera is level. The back camera
// mirrors vertically: negating the X coordinate again would be wrong.
function fixture(origin=[5.25,-6.75,-.375]){
 const id='noctua4080',sku=spec(id).sku,width=240,height=160,asset=hash('fixture')
 const sources=['front','back'].map(side=>({id:side,width,height,hash:hash(side),format:'image',owner:'fixture'}))
 const align=Object.fromEntries(sources.map(s=>{
  const mirrored=s.id==='back'
  return [s.id,{side:s.id,mirrored,expected:mirrored,width,height,points:[],hash:s.hash,
   H:[1,0,0,0,mirrored?-1:1,mirrored?height:0,0,0,1]}]
 }))
 const doc={category:'gpu',id,identity:{sku,width,height,depth:40},board:{mode:'none'},facts:[],sources,align}
 const measure=(id,mm,side)=>({id,label:id,mm,source:side,side,note:'synthetic observation',
  px:side==='front'?mm.slice():[mm[0],height-mm[1]]})
 const shifted=at=>at.map((v,i)=>v+origin[i])
 const survey={missing:[],parts:[],zones:[]},zones=[]
 for(let i=0;i<15;i++){
  const H='H'+i,mm=[15+30*(i%5),18+46*Math.floor(i/5)]
  for(const side of ['front','back']){
   const p=measure('keep-'+side+'-'+H,mm.slice(),side)
   align[side].points.push({px:p.px.slice(),mm:mm.slice(),check:i>11})
   survey.zones.push(p)
  }
  zones.push({kind:'bore',id:H,point:'keep-front-'+H,at:shifted([...mm,0]),r:.9,d:1.6,angle:0,reason:'gauge'})
 }
 survey.zones.push(measure('access',[198,60],'back'))
 zones.push({kind:'plug',id:'socket',point:'access',at:shifted([198,60,0]),w:3,h:3,d:4,angle:0,reason:'plug gauge'})
 const proof=survey.proof=evidenceKey(doc)
 const names=['base','processor','x16','ports',...Array.from({length:8},(_,i)=>'m'+i)]
 const meta={center:[0,0,0],meshNodes:[]}
 const groups=names.map((id,j)=>{
  const side=j%2?'back':'front',mm=[30+12*j,40]
  survey.parts.push(measure(id,mm,side))
  const [x,y,z]=shifted([...mm,0]),c=[x-width/2,height/2-y,z]
  meta.meshNodes.push({chain:[{name:id}],min:c.map(n=>n-1),max:c.map(n=>n+1)})
  return {id,trace:{name:id,kind:id==='base'?'base':'ic',part:null,detail:'fixture',proof:side,
   level:'observed',material:'mask'},description:'exercise',explode:[0,0,0]}
 })
 survey.parts.push(measure('pin',[41.5,40],'back'))
 const details={pin:{owner:'processor',at:[41.5,40,-1],note:'rear face'}}
 const pins=Array.from({length:22},(_,i)=>({owner:({2:'x16',3:'processor',6:'ports'})[i]||
  (i>=14?'m'+(i-14):'base'),hide:[],width:2,height:2,angles:[0,0,0]}))
 const supply={proof,bindings:[],custom:[]}
 const refs={survey,supply,verification:{proof,outcome:'continue'}}
 const ledger={id,sku,origin,asset,proof,groups,pins,zones,stock:[],mapping:{parts:{},details,remedies:[]},
  survey:surveyKey(survey),supply:hash(supply)}
 const resolve=()=>resolveReceipt(doc,ledger,refs,meta)
 const frame=()=>checkedFrame(align,ledger,new Map(survey.zones.map(p=>[p.id,p])),meta)
 return {doc,align,ledger,frame,resolve,meta,survey}
}

test('registered board and whole-product origins cancel exactly once on both faces, details and zones',()=>{
 for(const delta of [[5.25,-6.75,-.375],[0,0,0],[-2,9,.125]]){
  const {doc,resolve,survey}=fixture(delta)
  const snapshot=hash([survey,doc.align])
  const {frame,bom,details,anchors}=resolve()
  assert.deepEqual(frame.xy,delta.slice(0,2))
  assert.equal(frame.pairs.length,15)
  assert.equal(frame.checks.length,3)
  assert.equal(frame.controls.length,12)
  for(const [i,p] of bom.parts.entries()){
   assert.deepEqual(anchors[i].mm,[p.x,p.y])
   assert.equal(p.x,survey.parts[i].mm[0]+delta[0])
   assert.equal(p.y,survey.parts[i].mm[1]+delta[1])
  }
  assert.deepEqual(details[0].mm,[41.5+delta[0],40+delta[1]])
  assert.deepEqual(details[0].at,[41.5+delta[0],40+delta[1],-1+delta[2]])
  assert.equal(bom.zones.at(-1).x,198+delta[0])
  assert.equal(hash([survey,doc.align]),snapshot)
 }
})

test('actual orientation comes from each homography, including 90 degree cameras and vertical mirrors',()=>{
 const q={id:'P',source:'shot',side:'front',px:[20,40]}
 const a={side:'front',expected:false,mirrored:false,H:[0,-1,155,1,0,2,0,0,1]}
 assert.deepEqual(observed({shot:a},q),[115,22])
 q.side=a.side='back';a.expected=a.mirrored=true
 assert.throws(()=>observed({shot:a},q),/矩阵方向/)
 a.H=[0,-1,155,-1,0,100,0,0,1]
 assert.deepEqual(observed({shot:a},q),[115,80])
 a.mirrored=false
 assert.throws(()=>observed({shot:a},q),/镜像/)
})

test('a shared error is not fitted away, even with a sub-tolerance false ledger shift',()=>{
 const {frame,ledger,meta}=fixture()
 ledger.origin[0]+=.02
 assert.throws(frame,/非共线/)
 ledger.origin[0]-=.02
 ledger.origin[1]*=-1
 assert.throws(frame,/正面孔轴/)
 ledger.origin[1]*=-1
 meta.center[0]=.03
 assert.throws(frame,/外廓中心/)
})

test('back photo, independent checks, and actual non-collinear survey controls are mandatory',()=>{
 const {align,frame,survey}=fixture()
 const b=align.back,original=b.hash
 b.hash=align.front.hash
 assert.throws(frame,/独立背面/)
 b.hash=original
 const second=survey.zones[1]
 second.px[1]+=.51
 assert.throws(frame,/坐标与实物/)
 second.mm[1]-=.51
 assert.throws(frame,/同一孔轴/)
 second.px[1]-=.51;second.mm[1]+=.51
 const controls=b.points
 b.points=controls.filter(p=>!p.check)
 assert.throws(frame,/独立验点/)
 b.points=controls.filter(p=>p.check||p.mm[1]===18)
 assert.throws(frame,/非共线/)
 b.points=controls
 survey.zones=survey.zones.filter(p=>p.id!=='keep-back-H0')
 assert.deepEqual(frame().singles,['H0'])
})

test('an unidentified base, a shifted component, a displaced box, a mismatched pin or plug stay blocked',()=>{
 const {ledger,meta,resolve}=fixture()
 ledger.mapping.parts.base={point:'absent'}
 assert.throws(resolve,/缺少配准实物中心 base/)
 delete ledger.mapping.parts.base
 const node=meta.meshNodes[0]
 node.min[0]+=.501;node.max[0]+=.501
 assert.throws(resolve,/实测偏移 0.501/)
 node.min[0]-=.501;node.max[0]-=.501
 ledger.mapping.parts.base={point:'base',box:[30.5,39.5,1,1]}
 assert.throws(resolve,/原图框偏移 1/)
 delete ledger.mapping.parts.base
 ledger.mapping.details.pin.at[0]+=.51
 assert.throws(resolve,/pin 不符合/)
 ledger.mapping.details.pin.at[0]-=.51
 ledger.zones.at(-1).at[1]+=.51
 assert.throws(resolve,/禁区中心偏离/)
})

test('placement and review use the same bound frame and revert on a stale or absent receipt',()=>{
 const {doc,resolve,ledger}=fixture()
 const {bom,frame}=resolve()
 doc.bom=bom
 doc.model={hash:ledger.asset,data:hash('inspection'),proof:ledger.proof}
 bindFit(doc,{method,tolerance:policy.maxCollisionMM,candidates:0,intersections:[],separated:[],cardFrame:frame})
 const errors=f=>placementChecks(doc,null,250,f).errors
 assert.ok(errors().some(q=>q.code==='misaligned'))
 assert.ok(errors(structuredClone(frame)).some(q=>q.code==='misaligned'))
 assert.deepEqual(errors(frame),[])
 assert.deepEqual(assemblyPhotoPoint(doc,[30,40]),[30,40])
 doc.model.cell=hash('private cell receipt')
 assert.deepEqual(errors(),[])
 assert.equal(partAt(doc,doc.sources[0],bom.parts[0].sourceBox).x,30)
 assert.deepEqual(assemblyPhotoPoint(doc,[30,40]),[35.25,33.25])
 doc.align.front.H[2]=.1
 assert.deepEqual(assemblyPhotoPoint(doc,[30,40]),[30,40])
 doc.align.front.H[2]=0
 doc.model.clearance.report.cardFrame.xy[1]+=1
 assert.ok(errors().some(q=>q.code==='misaligned'))
 assert.deepEqual(assemblyPhotoPoint(doc,[30,40]),[30,40])
})

function sleeve(dx=0,owner='base'){
 const position=[],index=[]
 for(let j=0;j<32;j++){
  const a=j*Math.PI/16
  for(const z of [-.8,.8])position.push((dx+Math.cos(a))*.001,Math.sin(a)*.001,z*.001)
  const u=j*2,v=(u+2)%64
  index.push(u,v,v+1,u,v+1,u+1)
 }
 const primitive={position,index,metal:.1,spans:[[0,64,0,index.length,'fixture']]}
 const model={size:[100,100,12],places:[{id:owner,primitives:[primitive]}]}
 const ledger={zones:[{id:'H',kind:'bore',at:[50,50,0],d:1.6,r:.91}],stock:[]}
 return ()=>measureBoreAxes(probeScene(model,ledger),ledger)
}
test('axis proof requires real board walls at two heights and rejects an offset within an otherwise open hole',()=>{
 const result=sleeve()()
 assert.equal(result.rays,16)
 assert.equal(result.count,1)
 assert.throws(sleeve(.012),/不同心/)
 assert.throws(sleeve(.15),/半径不符/)
 assert.throws(sleeve(0,'other'),/实际孔壁/)
})
