import {resolve} from 'node:path'
import {readFileSync} from 'node:fs'
import {Library} from '../engine/library.mjs'
import {refreshInventory} from '../engine/crew/refresh.mjs'
import {Orders} from '../engine/crew/store.mjs'
import {need,safeId} from '../engine/util.mjs'
const lib=new Library(process.env.PARTSCOPE_LIBRARY||'../../storage/workshop')
try{
 const st=new Orders(lib)
 for(const id of process.argv.slice(2).map(safeId)){
  const key=st.forProject(id),order=st.load(key)
  need(order.id===id&&order.plugin==='workcell','只允许同步已登记的本地工位')
  const valid=()=>need(!['signed','cancelled'].includes(st.load(key).state)&&!lib.read(id).doc.approval,'已结束的工单不能修改')
  const site=resolve('../crew-cells',id)
  const manifest=JSON.parse(readFileSync(resolve(site,'cell.json'),'utf8'))
  const local=resolve(site,safeId(manifest.project),'library')
  const r=refreshInventory({id,lib,order,valid},site,local,manifest)
  if(r.added>0)st.log(order,'stock','note','工位收录 '+r.added+' 个新增版本'+(r.reuse.length?'，可重新选用 '+r.reuse.map(v=>v.title).join('、'):''))
  console.log(id,r.added,'new',r.restored,'objects',r.reuse.map(v=>v.key))
 }
}finally{lib.close()}
