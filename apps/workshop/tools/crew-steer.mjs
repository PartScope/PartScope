// Supervisor-to-worker follow-up. Uses the same revision-safe live inbox as
// interactive chat. It is labelled as guidance, never as the operator.
import {Library} from '../engine/library.mjs'
import {Orders} from '../engine/crew/store.mjs'
import {need,now,uid,text,safeId} from '../engine/util.mjs'
import {phases} from '../engine/crew/plan.mjs'
import {readFile} from 'node:fs/promises'
import {picture} from '../engine/crew/remarks.mjs'
import sharp from 'sharp'
const [id,role,note,ref,...flags]=process.argv.slice(2)
const when=flags.find(x=>x==='--after-review')
const images=flags.filter(x=>x.startsWith('--image=')).map(x=>x.slice(8))
need(images.length<=6,'最多六张工位定位图')
const lib=new Library(process.env.PARTSCOPE_LIBRARY||'../../storage/workshop')
try{
 const store=new Orders(lib)
 const key=store.forProject(safeId(id))
 const media=[]
 for(const path of images){
  const png=await picture(await readFile(path))
  const {width,height}=await sharp(png).metadata()
  media.push({hash:lib.put(png),width,height})
 }
 lib.tx(()=>{
  const o=store.load(key)
  const afterReview=when==='--after-review'&&['register','teardown','facts','official','model','annotate','stock'].includes(role)&&['inspection','visual'].some(r=>o.tasks[r]?.state==='running')&&o.tasks[role]?.state==='done'
  need(phases[role]&&o.id===id&&['running','queued'].includes(o.state)&&(afterReview||['running','queued'].includes(o.tasks[role]?.state)),'没有在岗或排队的接收工位')
  const msg=uid('guide'),nonce=ref?safeId(ref):msg
  const exists=lib.db.prepare('SELECT id,delivery FROM crew_messages WHERE job=? AND nonce=?').get(key,nonce)
  if(exists){console.log(exists);return}
  const stamp=now()
  const value='工坊调度 · '+text(note,'调度补充',3500,true)
  lib.db.prepare("INSERT INTO crew_messages(job,id,nonce,at,rev,note,mode,target,media,state,finished,route,delivery) VALUES(?,?,?,?,?,?,'guide',?,?,'done',?,?,'queued')").run(key,msg,nonce,stamp,o.rev,value,role,JSON.stringify(media),stamp,role)
  store.log(o,role,'guide',value,{id:msg})
  console.log(stamp,key,msg,role,o.tasks[role].session)
 })
}finally{lib.close()}
