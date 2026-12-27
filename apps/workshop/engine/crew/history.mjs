// Read only events for this order. Restoring a lease or advancing to the
// next model stage is neither an acceptance nor a failed validation.
export const limits=Object.freeze({starts:24,returns:2,repeat:2,idleMs:300000,turnMs:2700000,recoveries:3,noReadyMs:18000})
export function normalizedIssue(s){
 return String(s||'').normalize('NFKC')
  .replace(/^.*?(?:准备重试|暂未通过|退回 [^·]+)\s*·\s*/,'')
  .replace(/待交接的实物缺口\s*\d+\s*·\s*/,'')
  .replace(/\br\d+\b/gi,'r#').replace(/(?:\+|−|-)?\d+\.\d+\s*(?:mm|毫米)?/gi,'#')
  .replace(/\s+/g,' ').trim().slice(0,100)
}
// Recognise a request for the very same two-sided, mounted physical
// reference. Do not merge single-angle details, package marks, or a
// different part even when the prose surrounding the request is similar.
export function assemblyReference(q){
 if(q.role!=='teardown'||!q.part)return false
 const s=String(q.issue||q.note||'').normalize('NFKC')
 return /正反|正背|双面|两面|两侧原图/.test(s)&&/就位|装机|装配实照|在位近照|安装实[拍照]/.test(s)&&
  /补|需|缺|未见|无实证/.test(s)
}
export function rootIssue(q){
 if(assemblyReference(q))return ['teardown',q.part,q.view||'',q.kind||'','installed-both-sides'].join('|')
 // A shared part ID is insufficient. The same part can have unrelated
 // placement, orientation and interference failures in successive turns.
 return [q.role||'',q.part||'',q.kind||'',normalizedIssue(q.issue||q.note)].join('|')
}
const next=e=>e.kind==='advance'||e.kind==='retry'&&/准备重试\s*·\s*继续 /.test(e.note)
export function summarizeHistory(events){
 const rows=new Map(),ret={},key=q=>q.role||'workflow'
 let starts=0,restores=0,transitions=0,retries=0,returns=0,frames=0,recorded=0,peak=0,peakAt='',i=0
 const clocks=[],gaps=[],growing=new Map(),active=new Map()
 let transfers=0,withdrawn=0,maxQuiet=0,quietRole='',quietAt='',quietOverLimit=0
 for(const e of events){
  const role=key(e),ts=Date.parse(e.at)
  if(!rows.has(role))rows.set(role,{role,starts:0,retries:0,advances:0,returns:0,frames:0})
  const t=rows.get(role)
  if(e.kind==='transfer'){
   transfers++
   // The owner records the role only for a withdrawn reservation.
   if(e.role&&growing.has(role)){withdrawn++;starts--;t.starts--}
  }
  if(e.kind==='restore'){
   restores++;clocks.push(ts)
   while(ts-clocks[i]>60000)i++
   if(clocks.length-i>peak){peak=clocks.length-i;peakAt=e.at}
  }
  if(['pause','cancel','restore','transfer','feedback','blocked','resume','scopeDone'].includes(e.kind)){growing.clear();active.clear()}
  if(e.kind==='start')active.set(role,ts)
  if(active.has(role)){
   const quiet=ts-active.get(role)
   if(quiet>maxQuiet){maxQuiet=quiet;quietRole=role;quietAt=e.at}
   if(quiet>=limits.idleMs)quietOverLimit++
   if(['done','retry','rework','issue','advance','review'].includes(e.kind))active.delete(role)
   else active.set(role,ts)
  }
  if(e.kind==='start'){starts++;t.starts++;growing.set(role,e.at)}
  if(['done','retry','rework','issue','advance','revision','frame'].includes(e.kind)&&growing.has(role)){
   const from=growing.get(role),seconds=Math.round((ts-Date.parse(from))/1000)
   if(seconds>0)gaps.push({role,from,to:e.at,seconds,until:e.kind})
   if(['revision','frame'].includes(e.kind))growing.set(role,e.at)
   else growing.delete(role)
  }
  if(e.kind==='frame'){frames++;t.frames++}
  if(e.kind==='revision')recorded++
  if(next(e)){transitions++;t.advances++;continue}
  if(e.kind==='retry'){retries++;t.retries++}
  if(e.kind==='rework'){returns++;t.returns++}
  if(['retry','rework','issue'].includes(e.kind)){
   const label=normalizedIssue(e.note)
   const k=JSON.stringify([role,label.slice(0,50)])
   ret[k]??={role,first:e.at,label:e.note.slice(0,165),count:0}
   ret[k].count++;ret[k].last=e.at
  }
 }
 return {starts,retries,returns,advances:transitions,restores,transfers,withdrawn,
  quiet:{maxMs:maxQuiet,role:quietRole,until:quietAt,exceeded:quietOverLimit},restoreBurst:peak,restoreBurstAt:peakAt,
  frames,revisions:recorded,roles:[...rows.values()].filter(r=>r.role!=='workflow'),
  repeated:Object.values(ret).filter(r=>r.count>1).sort((a,b)=>b.count-a.count).slice(0,12),
  longest:gaps.sort((a,b)=>b.seconds-a.seconds)[0]}
}
export function historyFor(db,key){
 return summarizeHistory(db.prepare("SELECT at,role,kind,CASE WHEN kind IN ('issue','retry','rework') THEN note ELSE '' END note FROM crew_events WHERE job=? ORDER BY seq").iterate(key))
}
export function budgetFor(o){
 return o.budget??={starts:0,returns:o.round||0,series:{},recoveries:0}
}
export function renewBudget(o){
 o.budget={starts:0,returns:0,series:{},recoveries:0}
 delete o.halt
 for(const t of Object.values(o.tasks)){delete t.cutoff;delete t.recovered}
}
export function noteResult(o,role,result){
 const budget=budgetFor(o),m=result.metrics||{}
 if(m.advance||result.ok){delete budget.series[role];return {repeat:0}}
 const items=m.rework?.length?m.rework:(result.issues||[]).map(issue=>({role,issue}))
 // Record distinct findings only once per attempt, regardless of how many
 // agents reported them. A changed set still retains its recurring roots.
 const previous=budget.series[role]||{},series={},groups=new Map()
 let repeat=0,issue='',owner=''
 for(const q of items){
  const key=rootIssue(q)
  if(groups.has(key))continue
  groups.set(key,true)
  const n=series[key]=Number(previous[key]||0)+1
  if(n>repeat){repeat=n;issue=q.issue||q.note||'';owner=q.role}
 }
 budget.series[role]=series
 return {repeat,issue,owner,series}
}
export function describeHalt(kind,role,repeat,options=limits){
 const reasons={
  unchanged:'实体与上次检入相同，已保留原装配和本次资料，等待能支持改动的新依据',
  evidence:'取证没有带回能解决退回项的新资料，保留现有成果，等待补证',
  repeat:'同一问题连续 '+repeat+' 轮未消除，已停止重复派单',
  returns:'本轮已完成 '+options.returns+' 轮跨工序返工，保留仍待复核的项目',
  starts:'本轮已达到 '+options.starts+' 个工序执行轮次，保留可复核成果',
  recovery:'同一工序连续中断，已停止争抢执行权',
  deadlock:'工序依赖无法继续，已保留阶段成果',
  idle:'工位长时间没有响应，已中止当前执行',
  duration:'本轮工序达到时间上限，已保留当前进度',
  blocked:'工序尚未通过，已保留现有资料'
 }
 return {kind,role,reason:reasons[kind]||reasons.blocked,repeat:repeat||0}
}
// One-time migration for orders already in progress on an older host.
// A lease change is not a fresh budget. Human feedback/retry can be.
export function restoreBudget(db,o){
 if(o.budget){
  const b=o.budget
  if(!b.grouped){
   // Restore counts for evidence requests that used to be keyed by
   // unstructured prose. Never carry a previous operator round forward.
   const batches=db.prepare("SELECT role,detail FROM crew_events WHERE job=? AND kind='rework' ORDER BY seq DESC LIMIT ?").all(o.key,o.round||0).reverse()
   const replay={}
   for(const e of batches){
    const list=JSON.parse(e.detail||'{}').fixes||[]
    noteResult(replay,e.role,{metrics:{rework:list.filter(assemblyReference)}})
   }
   for(const [role,series] of Object.entries(replay.budget?.series||{})){
    const current=b.series[role]??={}
    for(const [k,n] of Object.entries(series))current[k]=Math.max(current[k]||0,n)
   }
   b.grouped=true
  }
  return b
 }
 const b=budgetFor(o)
 b.grouped=true
 const start=db.prepare("SELECT max(seq) seq FROM crew_events WHERE job=? AND kind IN ('feedback','retryStep','resume')").get(o.key)?.seq||0
 const log=db.prepare("SELECT role,kind,note,detail FROM crew_events WHERE job=? AND seq>? AND kind IN ('start','done','advance','retry','issue','rework','transfer') ORDER BY seq").iterate(o.key,start)
 for(const e of log){
  if(e.kind==='start'){b.starts++;continue}
  if(e.kind==='transfer'){if(e.role)b.starts=Math.max(0,b.starts-1);continue}
  const d=JSON.parse(e.detail||'{}')
  if(e.kind==='done'||next(e)){delete b.series[e.role];continue}
  const rework=Array.isArray(d.fixes)?d.fixes:undefined
  noteResult(o,e.role,{issues:d.issues||[e.note],metrics:{rework}})
 }
 return b
}
