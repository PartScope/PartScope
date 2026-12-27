import {Library} from '../engine/library.mjs'
import {Orders} from '../engine/crew/store.mjs'
import {safeId,text,now,need} from '../engine/util.mjs'
import {measureViews} from '../engine/crew/view-worker.mjs'
const [id,numbers,focus]=process.argv.slice(2)
const lib=new Library(process.env.PARTSCOPE_LIBRARY||'../../storage/workshop')
try{
 const st=new Orders(lib),key=st.forProject(safeId(id)),{doc}=lib.read(id)
 const photos=numbers.split(',').map(n=>need(doc.sources[Number(n)-1],'请输入工单的原片序号').id)
 const out=await measureViews(st,key,photos,text(focus,'拍摄面',320,true),{log:(k,v)=>console.log(now(),k,v),trace:e=>{if(e.type==='result')console.log(now(),e.name,e.ok?'ok':e.summary?.slice(0,172))}})
 console.log(out)
}finally{lib.close()}
