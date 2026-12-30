// SPDX-License-Identifier: AGPL-3.0-only
// Keep the editor's transient choices separate from undo history, URLs and autosave.
const fields=['targets','headers','rpm','turns','windows']
export function choiceCount(routing){
 return fields.reduce((n,k)=>n+Object.keys(routing?.[k]||{}).length,0)
}
export function sameWiring(a,b){
 return choiceCount(a)===choiceCount(b)&&fields.every(k=>
  Object.entries(a?.[k]||{}).every(([id,value])=>b?.[k]?.[id]===value))
}
export function setChoice(routing,field,id,value){
 const next={...routing},choices={...next[field]}
 if(value==null||value==='')delete choices[id]
 else choices[id]=value // 0° is an explicit choice.
 if(Object.keys(choices).length)next[field]=choices
 else delete next[field]
 return next
}
// Dropping the last member removes that adapter's return cable. Do not keep
// an invisible header, RPM source or opening reservation on a deleted group.
export function reconcileGroups(routing,previous,current){
 let next=routing
 for(const group of previous.groups){
  const changed=current.groups.find(g=>g.id===group.id)
  if(!changed){
   for(const field of ['rpm','headers','windows']){
    // A former direct lead can still have a valid opening on its fan end.
    if(field==='windows'&&group.direct)continue
    next=setChoice(next,field,group.id,null)
   }
  }else if(next.rpm?.[group.id]&&!changed.members.some(f=>f.slot===next.rpm[group.id])){
   next=setChoice(next,'rpm',group.id,null)
  }
 }
 return next
}
export function readyWiring(report,config){
 return !!report&&report.config===config&&!report.error&&!report.waiting?.length&&!report.routing
}
function wireId(row){
 return row.connectionKey||[row.family,row.slot,row.name].join('/')
}
// Compare with the actual baseline. An existing, unrelated unresolved endpoint
// must not prevent adjusting another line. Requested constraints still have to
// be present and satisfied in the new trace, even on a previously failed line.
export function wiringFailures(previous,report,choices){
 if(report.error)return [{code:'error',detail:String(report.error)}]
 const failures=(report.routingIssues||[]).map(detail=>({code:'issue',detail}))
 if(!choiceCount(choices))return failures // Reset must allow inspecting any failed automatic routes.
 const old=new Set((previous.wires||[]).filter(row=>!row.ok).map(wireId))
 const before=previous.config?.routing||{},verified=new Set()
 for(const row of report.wires||[]){
  const id=row.connectionKey
  const pinned=id&&choices?.windows?.[id]
  const involved=[id,row.slot,...row.slots||[]].filter(Boolean)
  const changed=fields.some(field=>involved.some(key=>choices?.[field]?.[key]!==before[field]?.[key]))
  if(id)verified.add(id)
  if(!row.ok&&(!old.has(wireId(row))||changed||pinned)){
   failures.push({code:row.unassessed?'unchecked':'failed',row,detail:row.reason})
  }else if(pinned&&!row.through?.some(p=>p.id===pinned)){
   failures.push({code:'opening',row,id:pinned})
  }
 }
 for(const key of Object.keys(choices?.windows||{})){
  if(!verified.has(key))failures.push({code:'missing',id:key})
 }
 for(const [slot,quarter] of Object.entries(choices?.turns||{})){
  const turn=report.fanTurns?.find(entry=>entry.slot===slot)
  if(turn?.quarter!==quarter)failures.push({code:'angle',id:slot,detail:turn?.reason})
 }
 return failures
}
