import {Library} from '../engine/library.mjs'
import {Orders} from '../engine/crew/store.mjs'
import {investigate} from '../engine/crew/evidence/followup.mjs'
import {safeId,now,text} from '../engine/util.mjs'
const [id,at,scope]=process.argv.slice(2)
const lib=new Library('../../storage/workshop'),store=new Orders(lib)
try{
 const report=await investigate(store,store.forProject(safeId(id)),at,text(scope,'方向',300,true),{log:console.log,trace:e=>{if(e.type!=='usage')console.log(now(),e.type,e.name||e.query||'',e.ok===false?e.summary:'')}})
 console.log(report.state,report.candidates.length)
}finally{lib.close()}
