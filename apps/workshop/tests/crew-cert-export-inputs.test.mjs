import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync,linkSync,unlinkSync,existsSync,truncateSync} from 'node:fs'
import {temporary} from './support.mjs'
import {hash} from '../engine/util.mjs'
import {surveyKey,blocked,spec} from '../engine/crew/cert/contract.mjs'
import {checkExportInputs} from '../engine/crew/cert/transfer.mjs'

function copies(t){
 const tmp=temporary('card-export-inputs')
 t.after(tmp.dispose)
 const proof=hash('revision'),point=i=>({id:'p'+i,label:'fixture',side:'front',source:'photo',
  note:'test measurements',px:[i+5,80],mm:[i,7]})
 const survey={proof,parts:Array.from({length:8},(_,i)=>point(i)),zones:[point(10),point(11)],missing:[]}
 const supply={proof,bindings:[{key:'local.unit@1.0.0',hash:hash('unit'),role:'fixture'}],custom:[]}
 const refs={survey,supply,verification:{proof,outcome:'continue'}}
 const id='pro6000',sku=spec(id).sku,source=hash('active revision')
 const ledger={id,sku,rev:2,source,proof,survey:surveyKey(survey),supply:hash(supply)}
 const state={doc:{id,identity:{sku},category:'gpu'},rev:2,digest:source}
 const copy=structuredClone(survey)
 for(const p of [...copy.parts,...copy.zones])delete p.mm
 const save=(name,q)=>writeFileSync(join(tmp.dir,name+'.json'),JSON.stringify(q))
 save('survey',copy)
 save('supply',supply)
 const verify=()=>checkExportInputs(tmp.dir,ledger,refs,state)
 return {dir:tmp.dir,ledger,verify,copy,refs,save}
}
function reexport(fn,reason){
 assert.throws(fn,err=>{
  const q=blocked(err)
  return !q.ok&&q.metrics.rework[0].role==='model'&&q.message.includes(reason+'版本过期')
 })
}
test('an already synchronized cell with only an old export goes to model, not back to annotation or stock',t=>{
 const {verify,ledger,refs}=copies(t)
 const before=hash(refs)
 assert.equal(verify(),undefined)
 ledger.survey=hash('previous survey')
 reexport(verify,'点位')
 ledger.supply=hash('previous stock')
 reexport(verify,'点位和供应')
 ledger.survey=surveyKey(refs.survey)
 reexport(verify,'供应')
 assert.equal(hash(refs),before)
})
test('unsynchronized photo, missing zone, changed supply and conflicting optional mm keep the original guards',t=>{
 const {copy,save,ledger,verify,refs}=copies(t)
 ledger.survey=hash('old')
 copy.parts[1].px[0]+=.001
 save('survey',copy)
 assert.equal(verify(),undefined)
 save('survey',{...refs.survey,zones:[]})
 assert.equal(verify(),undefined)
 save('survey',refs.survey)
 reexport(verify,'点位')
 const stale=structuredClone(refs.survey)
 stale.zones[0].mm[1]+=.04
 save('survey',stale)
 assert.equal(verify(),undefined)
 save('survey',refs.survey)
 save('supply',{...refs.supply,custom:['older selection']})
 assert.equal(verify(),undefined)
 save('supply',refs.supply)
 refs.verification.outcome='hold'
 assert.equal(verify(),undefined)
 refs.verification.outcome='continue'
 const original={...ledger}
 for(const mismatch of [{id:'other'},{sku:'other'},{source:hash('older revision')},{rev:1}]){
  Object.assign(ledger,mismatch)
  assert.equal(verify(),undefined)
  Object.assign(ledger,original)
 }
 ledger.proof=hash('different camera revision')
 assert.equal(verify(),undefined)
})
test('missing, malformed, oversize or linked input cannot steer rejection or run project code',t=>{
 const {ledger,dir,verify,save,copy}=copies(t)
 ledger.survey=hash('old')
 const f=join(dir,'survey.json'),flag=join(dir,'flag')
 writeFileSync(join(dir,'assemble.mjs'),'import fs from "node:fs";fs.writeFileSync('+JSON.stringify(flag)+',"unexpected")')
 unlinkSync(f)
 assert.equal(verify(),undefined)
 writeFileSync(f,'{"parts":')
 assert.equal(verify(),undefined)
 truncateSync(f,16*1024**2+1)
 assert.equal(verify(),undefined)
 save('survey',copy)
 linkSync(f,join(dir,'copy.json'))
 assert.equal(verify(),undefined)
 assert.ok(!existsSync(flag))
})
