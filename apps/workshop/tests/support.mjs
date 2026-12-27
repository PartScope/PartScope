import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Library} from '../engine/library.mjs'
import {specimen} from '../fixtures/sample.mjs'
import {edit,snapshot} from '../engine/project.mjs'
import {policy,rolesFor} from '../rules/contract.mjs'

export function temporary(tag='test'){
 const dir=mkdtempSync(join(tmpdir(),'ps-'+tag+'-'))
 const dispose=()=>rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:180})
 return {dir,dispose}
}
export const clone=structuredClone
export async function demo(opts={}){
 const {dir,dispose}=temporary()
 const lib=new Library(dir)
 const id=opts.id||'ps-04'
 const sample=await specimen(lib,id)
 return {lib,id,dir,sample,doc:sample.doc,dispose(){lib.close();dispose()},
  snap:()=>snapshot(lib,id),
  edit:(op,p={},data)=>edit(lib,id,op,{rev:lib.head(id).rev,...p},data)}
}
export const trueChecklist=()=>Object.fromEntries(Object.keys(policy.reviews).map(key=>[key,true]))
export function reference(doc,view){return doc.sources.find(s=>s.view===rolesFor(view))}
export async function unitReview(context){
 // Synthetic drawing bytes stand in for renderer output solely in disposable
 // server unit tests. The end-to-end browser test captures all actual renders.
 const {lib,edit,snap}=context
 const {doc,audit}=snap()
 for(const view of Object.keys(policy.comparisons)){
  const s=reference(doc,view)
  await edit('compare',{source:s.id,view,digest:audit.content,note:'Test of version bookkeeping',by:'unit-test'},lib.get(s.hash))
 }
 return snap()
}
