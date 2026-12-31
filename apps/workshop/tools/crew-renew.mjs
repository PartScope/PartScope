import {Library} from '../engine/library.mjs'
import {renewals} from '../engine/crew/renewals.mjs'
import catalog from '../../web/src/platform/data.ts'
const lib=new Library(process.env.PARTSCOPE_LIBRARY||'../../storage/workshop')
try{
 const items=renewals(lib,catalog)
 console.log('各类返工',Object.fromEntries(Object.entries(Object.groupBy(items,q=>q.form)).map(([k,a])=>[k,a.length])))
 console.log('新增',items.filter(q=>!q.reused).length,'接续',items.filter(q=>q.reused).length)
 for(const x of items)console.log(x.priority,x.id,x.key)
}finally{lib.close()}
