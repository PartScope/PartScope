import test from 'node:test'
import assert from 'node:assert/strict'
import {choices,referenceGrade,select} from '../engine/crew/review/evidence.mjs'
import {admission} from '../engine/crew/review/gates.mjs'
import {evidenceKey} from '../engine/crew/geometry/evidence.mjs'
import {hash,sha} from '../engine/util.mjs'

// Metadata-only fixture. It has no project edits, persisted records,
// product GLB, actual inspection receipt, stock library or approval.
const sku='F5-8000J4048F24GX2-TR5G',silver='F5-8000J4048F24GX2-TR5S'
function scene(){
 const images=[],align={},bytes=new Map(),links=[]
 const put=b=>{const key=sha(b);bytes.set(key,b);return key}
 function picture(id,view,opts={}){
  const url='https://images.example.org/'+id+'.jpg'
  const item={id,hash:hash(id),format:'image',view,url,width:1300,height:700,role:'photo',label:id,...opts}
  images.push(item)
  links.push('<img alt="'+(id==='silver'?silver:sku)+'" src="'+url+'">')
  align[id]={hash:item.hash,side:view,corners:[[18,12],[1280,12],[1280,688],[18,688]]}
  return item
 }
 picture('front','front')
 picture('back','back')
 picture('back-crop','back',{width:2300})
 align['back-crop'].corners[1][0]=3950
 align['back-crop'].corners[2][0]=3950
 picture('back-detail','detail',{width:2300,label:'背面局部'})
 picture('crop-by-label','front',{label:'只拍正面局部'})
 picture('uncalibrated','front',{width:2500})
 delete align.uncalibrated
 picture('silver','back',{width:3456})
 picture('replaced','back')
 align.replaced.hash=hash('archived')
 picture('wrong-side','front')
 align['wrong-side'].side='back'
 picture('wrong-batch','back',{batch:'other'})
 picture('inside','bare',{role:'teardown'})
 picture('type','angle')
 const title='G.SKILL Trident Z5 Royal 8000 Gold '+sku
 const page=Buffer.from('<html><head><title>'+title+'</title></head><body>'+title+links.join('')+'</body></html>')
 const pageSource={id:'maker',format:'text',url:'https://www.example.org/product',owner:'maker',role:'spec',
  hash:put(page),extracted:put(Buffer.from(JSON.stringify([title])))}
 const doc={id:'ram-fixture',category:'ram',identity:{sku,name:'Trident Z5 Royal',batch:'A'},
  facts:[],model:{geometry:true},sources:[pageSource,...images],align}
 const reviewed=['maker','front','back']
 const lib={get:key=>bytes.get(key),data:key=>JSON.parse(bytes.get(key).toString()),
  cache:key=>key==='crew/verification/1/'+doc.id?{outcome:'continue',proof:evidenceKey(doc),sources:reviewed,rework:[]}:null}
 return {doc,lib,reviewed,pic:id=>doc.sources.find(s=>s.id===id)}
}
test('RAM selection checks this exact calibrated side, full coverage, material identity, batch and current source hash',()=>{
 const {lib,doc,pic}=scene()
 const grade=referenceGrade(lib,doc)
 assert.equal(grade(pic('front')).tier,'sku')
 assert.equal(grade(pic('silver')).tier,'family')
 const ids=view=>choices(doc,view,grade).map(s=>s.id)
 assert.deepEqual(ids('front'),['front'])
 assert.deepEqual(ids('clay'),['front'])
 assert.deepEqual(ids('back'),['back'])
 assert.deepEqual(ids('detail'),['back-detail'])
 assert.deepEqual(ids('inside'),['inside'])
 assert.deepEqual(ids('explode'),['inside'])
 assert.equal(choices(doc,'back').length,0)
 for(const id of ['back-crop','wrong-batch','silver','replaced'])assert.throws(()=>select(doc,'back',id,grade),/整面配准/)
 const exterior=source=>({...grade(source),linkage:'same-listing'})
 assert.equal(choices(doc,'inside',exterior).length,0)
 assert.equal(choices(doc,'explode',exterior).length,0)
 assert.deepEqual(choices(doc,'back',exterior).map(s=>s.id),['back'])
 assert.equal(choices({...doc,category:'board'},'back').length,5)
})
test('RAM independent review requires the selected full reverse and rejects unregistered physical readings',()=>{
 const {lib,doc,pic,reviewed}=scene()
 const initial=admission(lib,doc)
 assert.deepEqual(initial.issues,[])
 reviewed[2]='back-crop'
 assert.ok(admission(lib,doc).issues.some(e=>e.role==='register'&&/独立复核未覆盖内存背面/.test(e.issue)))
 reviewed[2]='back'
 pic('back').quarantine='superseded'
 const missing=admission(lib,doc)
 assert.ok(missing.issues.some(e=>e.role==='register'&&/背面缺少/.test(e.issue)))
 assert.notEqual(missing.stamp,initial.stamp)
 delete pic('back').quarantine
 doc.facts.push({status:'accepted',field:'板边机械基准 · 触点中心节距',source:'front',value:'0.85 mm',id:'unchecked'})
 assert.ok(admission(lib,doc).issues.some(e=>e.role==='facts'&&/独立读图凭据/.test(e.issue)))
})
