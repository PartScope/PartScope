import {Library} from '../engine/library.mjs'
import {Foreman} from '../engine/crew/controller.mjs'
import {roles} from '../engine/crew/plan.mjs'
import {readFileSync} from 'node:fs'
import {need} from '../engine/util.mjs'
const lib=new Library('../../storage/workshop')
const manifest=JSON.parse(readFileSync('../four.line.json'))
const worker=new Foreman(lib,{width:3,allowed:roles.slice(0,roles.indexOf('annotate')),workcell:()=>{},
 onEvent:({id,role,kind,note})=>{if(!['call'].includes(kind))console.log(new Date().toISOString(),id,role,kind,note.slice(0,142))},onError:err=>console.error(err.message)})
const jobs=[]
for(const id of process.argv.slice(2)){
 const item=need(manifest.items.find(x=>x.id===id),'未知项目')
 const doc=lib.read(id).doc
 const q=worker.submit({id,query:doc.identity.name,source:'resume',plugin:id==='royal-gold'?null:'workcell'})
 jobs.push(q.key)
 if(q.state==='paused')worker.control(q.key,'resume')
 console.log(q.key,id,q.state)
}
worker.start()
let stop=false
async function close(){
 if(stop)return
 stop=true;clearInterval(timer)
 await worker.stop()
 lib.close()
}
const timer=setInterval(()=>{
 if(jobs.every(key=>{const o=worker.store.load(key);return !['running','queued'].includes(o.state)||o.tasks.verify.state==='done'}))close()
},2200)
for(const name of ['SIGINT','SIGTERM'])process.on(name,close)
