import {refreshIndex} from '../engine/stock/source.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
const revision=process.argv[2]||JSON.parse(readFileSync('parts/kicad.lock.json')).rev
const q=await refreshIndex({revision,progress:(i,n)=>{if(i%15===0)console.log(i+'/'+n)}})
writeFileSync('parts/kicad.index.json',JSON.stringify(q))
console.log('indexed',q.items.length,'models at',q.revision)
