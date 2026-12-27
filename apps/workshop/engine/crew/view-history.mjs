// A historical box is an input to a separate review, never an approval.
// The first generation used a single key per photo. Preserve it forever
// when the basis changes; later generations use content-addressed records.
import {statSync} from 'node:fs'
import {hash,need,safeId} from '../util.mjs'
import {evidenceKey} from './geometry/evidence.mjs'
import {scopeReader} from './evidence/scope.mjs'

const head=(id,source,stage)=>'crew/views/2/'+safeId(id)+'/'+safeId(source)+'/'+stage
const legacy=(id,source,stage)=>'crew/views/1/'+safeId(id)+'/'+safeId(source)+'/'+stage
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
export function photoRecord(lib,id,source,stage){
 const k=head(id,source,stage),link=lib.cache(k)
 if(!link)return lib.cache(legacy(id,source,stage))
 if(!digest(link.record))return
 const q=lib.cache(k+'/'+link.record)
 return q&&hash(q)===link.record?q:undefined
}
export function storePhotoRecord(lib,id,source,stage,r){
 const k=head(id,source,stage),old=lib.cache(legacy(id,source,stage))
 if(!r.review?.history&&!lib.cache(k)&&(!old||stage==='measure'&&old.basis===r.basis&&old.session===r.session)){
  lib.cache(legacy(id,source,stage),r);return
 }
 const record=hash(r),path=k+'/'+record,stored=lib.cache(path)
 if(!stored)lib.cache(path,r)
 else need(hash(stored)===record,'历史标注指纹已变化，不可覆盖')
 lib.cache(k,{record})
}

// Do not re-read every full-resolution photograph on each gallery poll.
// Replacements and in-place changes invalidate the checked object identity.
const checked=new WeakMap()
function intact(lib,key){
 const stat=statSync(lib.path(key),{bigint:true,throwIfNoEntry:false})
 if(!stat?.isFile())return false
 if(!checked.has(lib))checked.set(lib,new Map())
 const cache=checked.get(lib),tag=[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':')
 if(cache.get(key)!==tag){
  lib.get(key)
  if(cache.size>=256)cache.delete(cache.keys().next().value)
  cache.set(key,tag)
 }
 return true
}
const photos=s=>[s.id,s.hash,s.width,s.height,s.view,s.role,s.owner,s.batch,s.boardNo,s.revision]
function sameFilm(lib,a,b,source){
 const before=a.sources.get(source),after=b.sources.get(source)
 if(!before||!after||hash(photos(before))!==hash(photos(after)))return false
 for(const [scope,s] of [[a,before],[b,after]]){
  if(s.quarantine||s.productionLog||s.parent||s.format!=='image'||!['photo','teardown'].includes(s.role)||
   s.batch&&s.batch!==scope.doc.identity.batch)return false
  const match=scope.read(s)
  if(match.strict&&!match.eligible)return false
 }
 return intact(lib,after.hash)&&intact(lib,after.display)
}
function lookup(lib,doc){
 return {doc,read:scopeReader(lib,doc),sources:new Map(doc.sources.map(s=>[s.id,s]))}
}
const archives=new WeakMap()
function prior(lib,doc,basis,proof){
 const h=lib.cache('crew/'+doc.id+'/survey-history/'+proof)
 if(!h||!digest(h.digest)||!Number.isInteger(h.rev)||h.rev<1||!h.job||
  hash([doc.id,doc.identity,h.digest])!==proof)return
 const order=lib.db.prepare('SELECT key FROM crew_orders WHERE project=? ORDER BY at DESC,rowid DESC LIMIT 1').get(doc.id)
 if(order?.key!==h.job||!intact(lib,h.digest))return
 if(!archives.has(basis))archives.set(basis,new Map())
 const map=archives.get(basis),k=hash(h)
 if(map.has(k))return map.get(k)
 const old=lib.read(doc.id,h.rev).doc
 if(old.sandbox||old.approval||old.category!==doc.category||hash(old.identity)!==hash(doc.identity)||
  evidenceKey(old)!==h.gate||basis.gate!==evidenceKey(doc))return
 const data=lib.data(h.digest)
 if(data.proof!==h.gate||!Array.isArray(data.parts)||!Array.isArray(data.zones))return
 const parts=[...data.parts,...data.zones]
 const oldBasis={digest:h.digest,proof,parts,lookup:new Map(parts.map(p=>[p.id,p])),zones:new Set(data.zones.map(p=>p.id))}
 if(parts.length!==oldBasis.lookup.size)return
 const result={index:h,oldBasis,a:lookup(lib,old),b:lookup(lib,doc)}
 map.set(k,result)
 return result
}
const label=v=>String(v).normalize('NFKC').trim()
const items=v=>v.points.map(({id,label,box,note})=>({id,label,box,note}))
export function previousDraft(lib,doc,s,basis,record,validated,photoMarks){
 if(!record||record.basis===basis.proof||!digest(record.basis)||!basis.gate||doc.approval||doc.sandbox)return null
 try{
  const old=prior(lib,doc,basis,record.basis)
  if(!old||!sameFilm(lib,old.a,old.b,s.id)||!validated(s,old.oldBasis,record))return null
  const moved=[],checkedIds=new Set()
  const subset=items(record.view).filter(q=>{
   const p=old.oldBasis.lookup.get(q.id),current=basis.lookup.get(q.id)
   if(!p)return !current&&q.id.startsWith('aux-')
   if(!current||old.oldBasis.zones.has(q.id)!==basis.zones.has(q.id)||
    p.side!==current.side||p.source!==current.source||label(p.label)!==label(current.label)||
    p.kind!==current.kind||!sameFilm(lib,old.a,old.b,p.source))return false
   const before=old.a.doc.align[p.source],after=old.b.doc.align[current.source]
   if(!before||!after||before.side!==p.side||after.side!==current.side||
    before.hash!==old.a.sources.get(p.source)?.hash||after.hash!==old.b.sources.get(p.source)?.hash)return false
   if(hash([p.px,p.mm,before])!==hash([current.px,current.mm,after]))moved.push(p.id)
   checkedIds.add(p.id)
   return true
  })
  if(!subset.length)return null
  const view=photoMarks(basis,s,subset,record.view.side,record.view.scope)
  const history={prior:record.stamp,basis:record.basis,survey:old.index.digest,rev:old.index.rev,
   job:old.index.job,reader:record.review.session,moved,matched:[...checkedIds],excluded:record.view.points.length-subset.length}
  // This seal intentionally differs from a fresh measurement. Acceptance
  // has to bind the precise previous receipt as well as the new survey.
  return {basis:basis.proof,view,history,at:record.at,session:record.session,
   seal:hash(['PartScope/recheck/1',basis.proof,view,history,record.session])}
 }catch{return null}
}
