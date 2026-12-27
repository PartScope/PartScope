// Read-only host replay. Deliberately do not initialize a live Library:
// even routine migrations and timestamp writes are unavailable to this utility.
// node tests/crew-donor-replay.mjs <id> <expected-rev> [path-to-library] [--ready]
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {safeId,sha,hash} from '../engine/util.mjs'
import {donorState,donorResult} from '../engine/crew/donor/index.mjs'
import {donorAnnotationState,donorAnnotationResult,donorAnnotationTools} from '../engine/crew/donor/annotation.mjs'
import {annotationBasis} from '../engine/crew/donor/annotation-frame.mjs'
import {survey} from '../engine/crew/donor/annotation-survey.mjs'
import {recompute} from '../engine/crew/donor/annotation-ops.mjs'
import {toolbox} from '../engine/crew/host.mjs'

const args=process.argv.slice(2)
const [id,rev,root='../../storage/workshop']=args.filter(a=>a!=='--ready')
if(!id||!rev)throw Error('用法 node tests/crew-donor-replay.mjs 工单ID 版次 [库目录] [--ready]')
safeId(id)
const db=new DatabaseSync(resolve(root,'workshop.sqlite'),{readOnly:true})
const pathFor=h=>{
 if(!/^[a-f0-9]{64}$/.test(h))throw Error('非法原件指纹')
 return resolve(root,'objects',h.slice(0,2),h)
}
try {
 // A single snapshot suffices; the active worker may add measurements
 // between test runs. The replay never acquires a write transaction.
 db.exec('BEGIN')
 const read=k=>{
  assert.equal(k,id)
  const row=db.prepare('SELECT rev,content,digest FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1').get(k)
  assert.equal(row?.rev,Number(rev),'请输入当前被授权的版次')
  return {rev:row.rev,digest:row.digest,doc:JSON.parse(row.content)}
 }
 const lib={
  db,read,head:k=>{const {rev,digest}=read(k);return {rev,digest}},
  cache(k,...rest){
   assert.equal(rest.length,0,'此适配器没有写入权限')
   return JSON.parse(db.prepare('SELECT payload FROM cached WHERE key=?').get(k)?.payload||'null')
  },
  get(h){const bytes=readFileSync(pathFor(h));assert.equal(sha(bytes),h);return bytes},
  data(h){return JSON.parse(this.get(h))},present:h=>existsSync(pathFor(h))
 }
 const row=db.prepare("SELECT payload FROM cached WHERE key GLOB ?").get('crew/donor/1/operator/'+id+'/*')
 assert.ok(row,'未找到此单授权，禁止另发授权')
 const grant=JSON.parse(row.payload)
 const src=await donorResult(lib,id,grant)
 assert.equal(src.ok,true,src.issues.join(' / '))
 const b=annotationBasis(lib,id,src.metrics)
 assert.equal(b.frame.banks.join(','),'69,75')
 assert.equal(b.fit.banks.join(','),'75,69')
 assert.equal(b.zones.length,8)
 const spec=await survey(b,lib.get(b.source.hash))
 const a=donorAnnotationState(lib,id,grant)
 assert.notEqual(a.phase,'blocked',a.issues?.[0])
 const work=lib.cache('crew/donor/annotations/1/'+grant.proof)
 if(work?.parts.length)recompute(spec,work)
 const replay=await donorAnnotationResult(lib,id,grant)
 assert.equal(replay.ok,a.phase==='ready',replay.issues.join(' / '))
 if(args.includes('--ready'))assert.equal(replay.ok,true,replay.issues.join(' / '))
 const stale={...lib,head:()=>({...lib.head(id),rev:Number(rev)+1})}
 assert.equal((await donorAnnotationResult(stale,id,grant)).ok,false)
 const altered={...lib,get(h){const raw=lib.get(h);if(h===b.source.hash)raw[0]^=1;return raw}}
 assert.equal((await donorResult(altered,id,grant)).ok,false)
 if(work?.parts.length){
  const fake={...lib,cache(k){
   const q=lib.cache(k)
   if(k==='crew/donor/annotations/1/'+grant.proof){
    q.parts[0].x+=.25
    const {proof,...rest}=q
    q.proof=hash(rest)
   }
   return q
  }}
  assert.equal((await donorAnnotationResult(fake,id,grant)).ok,false)
 }
 const ctx={lib,id,order:{key:grant.job,id,donor:{grant}},role:'donorAnnotate',session:'readonly-test',valid:()=>{}}
 const {catalog,tool}=toolbox(ctx)
 donorAnnotationTools({...ctx,tool})
 const names=catalog.declarations.map(t=>t.name)
 assert.ok(names.includes('donor_annotation_status'))
 const status=await catalog.reply({tool:'donor_annotation_status',callId:'read-once',arguments:{limit:1}})
 assert.equal(status.success,true)
 assert.equal(JSON.parse(status.contentItems[0].text).stamp,a.stamp)
 const probe=await catalog.reply({tool:'donor_annotation_image',callId:'read-overlay',arguments:{overlay:'pending',labels:true,maxEdge:730}})
 assert.ok(probe.success&&probe.contentItems.some(t=>t.type==='inputImage'))
 console.log(JSON.stringify({id,rev:Number(rev),registered:src.metrics.available.map(s=>({source:s.id,role:s.role,
  rms:s.transform.rms,maxCheck:s.transform.maxCheck,banks:s.transform.banks})),phase:a.phase,inventory:a.inventory,
  independentlyVerified:replay.ok,pending:a.issues,negativeChecks:['stale revision','mutated raw','unsealed or tampered positions'],nativeRegions:spec.regions.length},null,2))
} finally {
 if(db.isTransaction)db.exec('ROLLBACK')
 db.close()
}
