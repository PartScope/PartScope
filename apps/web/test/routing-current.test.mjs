import test from 'node:test'
import assert from 'node:assert/strict'
import {decode,encode,sanitize} from '@partscope/fit/selection'
import {fanWiringState} from '@partscope/fit/fan-wiring'
import {buildRoute} from '../src/features/atlas/case-profile.js'
import {setChoice,sameWiring,readyWiring,wiringFailures,reconcileGroups} from '../src/features/builder/wiring-draft.js'

const hub={id:'hub',label:'PWM Hub',control:['H1','H2'],ports:[{id:'out1',tach:true},{id:'out2'}]}
const ledger={
 hub,ports:['H1','H2'].map(id=>({id,amps:1})),occupied:[],
 fans:['f1','f2','f3'].map((slot,i)=>({slot,label:slot,amps:0.2,pins:4,board:hub.control,bank:hub.ports.map(p=>p.id),factory:i<2}))
}

test('live editor and reference deep links remain separate',()=>{
 assert.equal(buildRoute('wiring').id,'wiring')
 assert.equal(buildRoute('routes','12').tab,'12')
})
test('per-build port, RPM and opening choices survive sharing, including explicit 0°',()=>{
 const routing={targets:{f1:'A',f2:'A',f3:'direct'},headers:{A:'H1',f3:'H2'},rpm:{A:'f2'},windows:{eps:'up'},turns:{'cooler/rad-1':0}}
 const cfg=sanitize({chassis:'case',board:'board',cooler:'tower',routing,freeRoute:true})
 assert.deepEqual(decode(encode(cfg).split('/').at(-1)).routing,routing)
 assert.ok(!sameWiring(routing,setChoice(routing,'turns','cooler/rad-1',null)))
 const baseline=fanWiringState(ledger)
 assert.equal(baseline.hubFans,2)
 const split=fanWiringState(ledger,routing)
 assert.deepEqual(split.errors,[])
 assert.equal(split.groups.find(g=>g.id==='A').tach,'f2')
 assert.equal(split.fans.find(f=>f.slot==='f3').header,'H2')
 const over=setChoice(routing,'targets','f3','A')
 assert.ok(fanWiringState(ledger,over).errors.length)
 const next=setChoice(routing,'targets','f2','hub')
 const clean=reconcileGroups(next,split,fanWiringState(ledger,next))
 assert.ok(!clean.rpm)
})
test('the editor must wait for the right run and verify actual openings before committing',()=>{
 const config={},previous={config,wires:[]}
 assert.equal(readyWiring(previous,{}),false)
 assert.equal(readyWiring({...previous,routing:true},config),false)
 const report={wires:[{connectionKey:'eps',through:[{id:'roof'}],ok:true}]}
 assert.equal(wiringFailures(previous,report,{windows:{eps:'right'}})[0].code,'opening')
 assert.deepEqual(wiringFailures(previous,report,{windows:{eps:'roof'}}),[])
 assert.equal(wiringFailures(previous,{wires:[]},{windows:{eps:'right'}})[0].code,'missing')
 assert.equal(wiringFailures(previous,{error:'timeout'},{} )[0].code,'error')
 assert.equal(wiringFailures(previous,{wires:[{connectionKey:'eps',ok:false}]},{windows:{eps:'roof'}})[0].code,'failed')
 assert.deepEqual(wiringFailures(previous,{wires:[{connectionKey:'eps',ok:false}]},{}),[])
})
