// An operator may pick up one existing held job. Do not steal a live turn.
import {Library} from '../engine/library.mjs'
import {Foreman} from '../engine/crew/controller.mjs'
import {fourRole} from '../engine/crew/plan.mjs'
import {now,need,safeId} from '../engine/util.mjs'
const [id,action,target,note]=process.argv.slice(2)
const role=fourRole(target)
need(['resume','feedback'].includes(action),'仅可继续当前工单或定向反馈')
const lib=new Library(process.env.PARTSCOPE_LIBRARY||'../../storage/workshop')
const agent=new Foreman(lib,{width:8,supervisor:true,accept:o=>o.id===id,onError:e=>console.error(now(),e.message),
 onEvent:({role,kind,note})=>{if(!['call','work'].includes(kind))console.log(now(),role,kind,note.slice(0,280))}})
const s=agent.store,key=s.forProject(safeId(id))
const t=s.load(key)
need(t.id===id&&(!t.workers&&['paused','blocked'].includes(t.state)||action==='feedback'&&!!t.tasks[role]&&(['running','queued'].includes(t.state)||!t.workers&&['review','sample'].includes(t.state))),'请勿重复接管执行中的工单')
const v=lib.db.prepare('SELECT owner,until_ms FROM crew_orders WHERE key=?').get(key)
need(action==='feedback'||!v.owner||v.until_ms<=Date.now(),'工单仍有在执行的工位')
const out=agent.control(key,action,{role,note})
if(!s.claim(key)){
 const moved=action==='feedback'&&lib.db.prepare("UPDATE crew_orders SET owner=?,until_ms=? WHERE key=? AND owner=? AND version=? AND state='queued' AND json_extract(payload,'$.workers')=0").run(s.owner,Date.now()+45000,key,v.owner,out.version).changes
 if(!moved)console.log('已有调度器接单')
}
agent.start()
let done=false
const stop=async()=>{if(done)return;done=true;clearInterval(timer);await agent.stop();lib.close()}
const timer=setInterval(()=>{
 const o=s.load(key)
 if(!['running','queued'].includes(o.state)||!agent.jobs.has(key)&&!s.owns(o)){console.log(now(),o.id,o.state,o.rev,o.last);stop()}
},1800)
for(const n of ['SIGTERM','SIGINT'])process.on(n,stop)
