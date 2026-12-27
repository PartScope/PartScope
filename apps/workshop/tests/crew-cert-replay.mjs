// Read-only source. Reproduce a registered card or board inspection inside
// a throw-away copy without running station code or changing the main job.
import fs from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {DatabaseSync} from 'node:sqlite'
import {Library,objects} from '../engine/library.mjs'
import {reviewTools,reviewResult} from '../engine/crew/review/index.mjs'
import {choices,views} from '../engine/crew/review/evidence.mjs'
import {need,hash,safeId} from '../engine/util.mjs'
import {handoff} from '../engine/crew/witness.mjs'

const id=safeId(process.argv[2]),rev=Number(process.argv[3])
need(Number.isSafeInteger(rev)&&rev>0,'pass <id> <revision>')
const here=fs.realpathSync(dirname(fileURLToPath(import.meta.url)))
const root=resolve(here,'../../../storage/workshop')
const site=fs.mkdtempSync(join(here,'crew-cert-scratch-'))
const db=new DatabaseSync(join(root,'workshop.sqlite'),{readOnly:true})
const lib=new Library(site)
function copy(h){
 need(/^[a-f0-9]{64}$/.test(h),'invalid object')
 const p=join(root,'objects',h.slice(0,2),h)
 need(fs.realpathSync(p)===p&&lib.put(fs.readFileSync(p))===h,'object digest mismatch')
}
function project(job,n){
 const row=n?db.prepare('SELECT * FROM revisions WHERE id=? AND rev=?').get(job,n):
  db.prepare('SELECT * FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1').get(job)
 const doc=JSON.parse(row.content)
 need(doc.id===job&&row.digest===hash(doc),'revision digest mismatch')
 lib.db.prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?)').run(job,row.rev,row.at,row.note,row.content,row.digest,row.parent)
 for(const h of objects(doc))copy(h)
 return doc
}
try{
 db.exec('BEGIN')
 const doc=project(id,rev)
 if(doc.model.cell)project('optics-'+id)
 for(const name of ['production/gate/1/'+id,'crew/'+id+'/survey','crew/'+id+'/supplies','crew/verification/1/'+id]){
  const row=db.prepare('SELECT payload FROM cached WHERE key=?').get(name)
  if(row){
   const data=JSON.parse(row.payload)
   lib.cache(name,data)
   if(data.digest)copy(data.digest)
  }
 }
 for(const s of db.prepare('SELECT * FROM stock').iterate())
  lib.db.prepare('INSERT OR IGNORE INTO stock VALUES(?,?,?,?,?,?)').run(s.key,s.id,s.version,s.record,s.digest,s.at)
 db.exec('COMMIT')
 const current=lib.head(id)
 const tools={}
 const ctx={lib,id,role:'inspection',read:()=>lib.read(id),tool:(name,d,s,handle)=>{tools[name]=handle},
  change:()=>{throw new Error('read only')}}
 reviewTools(ctx)
 const state=await tools.review_status({})
 console.log('target',id,rev,doc.model.hash,'parts',state.parts,'before',state.issues.slice(0,10))
 const p=doc.bom.parts.find(b=>b.physical&&b.kind==='base')
 const point=p?[p.x,p.y]:[doc.identity.width/2,doc.identity.height/2]
 const reach=doc.identity.depth*1.2
 console.time('probe')
 const probe=await tools.review_probe({binding:state.metrics.binding,lines:[{from:[...point,reach],to:[...point,-reach]}]})
 console.timeEnd('probe')
 console.log('hits',probe.measurements[0].total,probe.measurements[0].hits.map(h=>h.id))
 console.time('inspect')
 const verdict=await tools.review_inspect({})
 console.timeEnd('inspect')
 const {checks}=verdict.metrics
 console.log('ok',verdict.ok,verdict.issues.slice(0,18))
 console.log('actual',checks?.triangles,checks?.topology,checks?.stock,checks?.zones,checks?.panel?.mountingHoles)
 const visual=reviewResult(lib,id,'visual')
 console.log('next',visual.metrics.action,visual.metrics.remaining,'handoff',handoff(lib,id).ok)
 const shot=process.argv.indexOf('--camera')
 if(verdict.ok&&shot>0){
  // Rendering compatibility only. Do not record an AI comparison.
  reviewTools({...ctx,role:'visual'})
  const [part,close]=process.argv.slice(shot+1,shot+3)
  need(part&&close,'--camera <physical BOM part> <its detail photo ID>')
  for(const view of views){
   const source=view==='detail'?close:choices(doc,view)[0]?.id
   need(source,'reference missing for '+view)
   const params={view,source,...(view==='detail'?{part}:{})}
   const f=await tools.review_frame(params)
   need(f.image.length>1000,'empty capture')
   console.log('camera',view,f.rendered,f.measurement.method,f.measurement.modelOccupancy,
    'regions',f.visible.length,'target',f.visibility.targetPixels,'issues',f.issues)
   if(f.needsZoom){
    const region=[32,32,36,36]
    const z=await tools.review_zoom({frame:f.frame,photo:region,model:region})
    need(z.image.length>1000,'empty crop')
    console.log('zoom',view,z.check.painted,'issues',z.issues)
   }
  }
  const after=reviewResult(lib,id,'visual')
  need(!after.ok&&!after.metrics.done&&!handoff(lib,id).ok,'image rendering must never count as an approval')
 }
 need(hash(current)===hash(lib.head(id)),'inspection mutated the project')
 if(!verdict.ok)process.exitCode=1
}finally{
 db.close();lib.close()
 if(dirname(site)===here&&fs.realpathSync(site)===site)fs.rmSync(site,{recursive:true,maxRetries:4,retryDelay:260})
}
