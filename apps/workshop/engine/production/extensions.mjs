// Static registry. Recipes can request a known profile but never supply
// module names or executable code. Build and metrology are kept separate.
import * as enterprise from './enterprise/index.mjs'
import * as dram from './dram/index.mjs'
import * as graphics from './graphics/index.mjs'
import * as fans from './fans/index.mjs'
export const plugins={enterprise,dram,graphics,fans}
export const requests={},designs=new Map(),gauges=new Map()
for(const [name,mod] of Object.entries(plugins)){
 requests[name]=mod[name+'Request'].optional()
 for(const id of mod[name+'Designs']){
  if(designs.has(id))throw Error('重复的工艺名称 '+id)
  designs.set(id,{name,make:mod[name+'Solid']})
 }
 for(const id of mod[name+'Gauges']){
  if(gauges.has(id))throw Error('重复的量规名称 '+id)
  gauges.set(id,mod[name+'Gauge'])
 }
}
