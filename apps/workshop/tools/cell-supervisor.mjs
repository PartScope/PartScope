import {Library} from '../engine/library.mjs'
import {Foreman} from '../engine/crew/controller.mjs'
import {workcell,installed} from '../engine/crew/cell.mjs'
import {now,need} from '../engine/util.mjs'

// A rolling replacement for the local worker engine. Reattach between
// stages only. Keep cancelled, paused and blocked orders exactly as they are.
const ids=process.argv.slice(2),lib=new Library('../../storage/workshop')
const crew=new Foreman(lib,{width:8,accept:o=>ids.includes(o.id)&&o.plugin==='workcell',workcell,
 onEvent:({id,role,kind,note})=>{if(!['call','work'].includes(kind))console.log(now(),id,role,kind,String(note).replace(/\s+/g,' ').slice(0,340))},
 onError:e=>console.error(now(),e.message)})
const s=crew.store
const previous=new Map()
const keys=ids.map(id=>{
 const key=s.forProject(id),t=s.load(key)
 need(installed(id)&&t.plugin==='workcell'&&t.tasks.verify.state==='done','此车间没有有效的前置复核 '+id)
 previous.set(key,lib.db.prepare('SELECT owner FROM crew_orders WHERE key=?').get(key).owner)
 return key
})
need(keys.length,'请指定本轮工位')

let done=false
const poll=()=>{
 let more=false
 for(const key of keys){
  const o=s.load(key)
  if(!['running','queued'].includes(o.state))continue
  more=true
  if(previous.has(key)&&!o.workers&&!crew.jobs.has(key)&&s.transfer(key,previous.get(key),o.version)){
   previous.delete(key)

   console.log(now(),o.id,'交接',o.tasks.model.metrics?.stage)
   crew.tick()
  }
 }
 if(!more)close()
}
async function close(){
 if(done)return
 done=true;clearInterval(timer)
 await crew.stop();lib.close()
}
const timer=setInterval(poll,490)
for(const n of ['SIGINT','SIGTERM'])process.on(n,close)
crew.start()
poll()
