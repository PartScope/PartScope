// An isolated transfer trial. Does not edit a case package, job or model library.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {compileWiring,coverage} from '../../../apps/workshop/tools/ps/wiring.mjs'
import {inspectChassis} from '../../../apps/workshop/tools/ps/chassis.mjs'
import {casePatterns} from '../../../packages/fit/src/route-patterns.js'
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8').replace(/^\uFEFF/,''))
const ledger=read('./evidence/wiring.json')
const {zones,patterns}=read('./observations.json')
const routing=compileWiring(ledger,zones,patterns)
const info=coverage(ledger,routing)
assert.equal(info.independent,4)
assert.equal(info.shots,40)
const resolve=p=>fileURLToPath(new URL(p,import.meta.url))
const root=process.argv[2]||resolve('../../../apps/workshop/products/13-formd-t1-reference')
const get=name=>JSON.parse(readFileSync(root+'/'+name+'.json','utf8').replace(/^\uFEFF/,''))
const {issues}=inspectChassis({...get('chassis'),routing},get('product'))
assert.deepEqual(issues,[])
const suggestions=(rear,removed=[])=>casePatterns(routing,{rear},new Map(),new Set(removed)).filter(p=>!p.inactive).map(p=>p.id)
const stock=suggestions()
assert.equal(stock.length,4)
assert.ok(!suggestions({id:'upper'}).includes('ac-stock'))
assert.ok(!suggestions(undefined,['psu-bracket']).includes('atx-below'))
console.log({independent:info.independent,shots:info.shots,areas:info.zones,stock,upper:suggestions({id:'upper'})})
