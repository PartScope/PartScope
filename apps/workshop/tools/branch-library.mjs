// Branch only the shared registry into a distinct local workshop. No
// project images, drafts or review conversations follow a component.
import {DatabaseSync} from 'node:sqlite'
import {realpathSync,existsSync,readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {Library} from '../engine/library.mjs'
import {initializeStock,stored} from '../engine/stock/registry.mjs'
import {hash,need,sha} from '../engine/util.mjs'
const [source,...destinations]=process.argv.slice(2)
need(source&&destinations.length,'node tools/branch-library.mjs <source> <isolated branch> [another branch ...]')
const path=realpathSync(source)
const master=new DatabaseSync(join(path,'workshop.sqlite'),{readOnly:true})
try{
 const records=master.prepare('SELECT * FROM stock ORDER BY key').all().filter(row=>/^(kicad\.|ps\.|local\.standard-)/.test(row.id))
 need(records.length>0,'来源没有公共件')
 for(const dir of destinations){
  need(!existsSync(resolve(dir,'workshop.sqlite')),'目标已经存在，请保留并选择新目录')
  const local=new Library(dir)
  try{
   const insert=local.db.prepare('INSERT INTO stock VALUES(?,?,?,?,?,?)')
   const objects=new Set()
   local.tx(()=>{
    for(const row of records){
     const q=JSON.parse(row.record)
     need(q.key===row.key&&row.id===q.id&&q.version===row.version&&row.digest===hash(q),'来源清单损坏 '+row.key)
     for(const k of [q.model,q.original,q.preview])if(k&&!objects.has(k)){
      need(/^[0-9a-f]{64}$/.test(k),'来源指纹格式无效')
      const bytes=readFileSync(join(path,'objects',k.slice(0,2),k))
      need(sha(bytes)===k&&local.put(bytes)===k,'模型不符 '+row.key)
      objects.add(k)
     }
     insert.run(row.key,row.id,row.version,row.record,row.digest,row.at)
    }
   })
   initializeStock(local)
   for(const r of records)stored(local,r.key)
   console.log(dir,records.length,'components',objects.size,'blobs',local.ids().length,'projects')
  }finally{local.close()}
 }
}finally{master.close()}
