import test from 'node:test'
import {mountTrials,completeTrial} from '../src/features/builder/mount-trial.js'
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

function orientationRig(){
 const config=sanitize({chassis:'unlisted',board:'new-board',gpu:'new-card',psu:'other-supply',cooler:'loop',
  rail:'frame',railOffset:3,pumpTurn:0,routing:{windows:{eps:'high'}}})
 const pose=c=>({fit:{coolerTurn:c.pumpTurn,case:{loop:{id:c.rail,flip:!!c.flipRail,fixture:{slide:c.railOffset}}}},
  counts:{bad:0},v:{cooler:{mountTurns:[0,3]}},unplaced:new Set()})
 const hoses=['out','back'].map(name=>({name,kind:'hose',ok:false}))
 const wires=[{kind:'wire',family:'eps',connectionKey:'eps',through:[{id:'high'}],ok:true},
  {kind:'wire',family:'pwm',name:'short lead',slot:'bank/left/link',ok:true},
  {kind:'wire',family:'pwm',name:'end link',slot:'bank/right/link',ok:true}]
 const report={config,hoses,wires}
 return {config,report,pose}
}
test('mount search uses compatible orientations only, without moving the seat or committing over manual choices',()=>{
 const {config,report,pose}=orientationRig(),before=JSON.stringify(config)
 const accepted=mountTrials(config,pose(config),report,c=>{
  const alt=pose(c)
  if(c.pumpTurn===3&&c.flipRail)alt.fit.case.loop.fixture.slide+=1
  if(c.pumpTurn===3&&!c.flipRail)alt.unplaced.add('gpu')
  return alt
 })
 assert.equal(accepted.length,1)
 assert.deepEqual(accepted[0].candidate,{...config,flipRail:true})
 assert.equal(JSON.stringify(config),before)
 assert.deepEqual(mountTrials(config,pose(config),{...report,config:{...config}},pose),[])
 assert.deepEqual(mountTrials(config,pose(config),{...report,hoses:report.hoses.map(h=>({...h,ok:true}))},pose),[])
})
test('reversing a daisy chain keeps both physical slots, both hoses and every pinned cable',()=>{
 const {config,report,pose}=orientationRig(),[{candidate}]=mountTrials(config,pose(config),report,pose)
 const after={config:candidate,hoses:report.hoses.map(h=>({...h,ok:true})),wires:report.wires.map((w,i)=>
  i?{...w,name:report.wires[3-i].name}:w)}
 assert.equal(completeTrial(report,after,candidate),true)
 for(const invalid of [
  {hoses:after.hoses.slice(1)},{wires:after.wires.slice(1)},
  {wires:[after.wires[0],after.wires[1],after.wires[1]]},
  {wires:[{...after.wires[0],through:[]},...after.wires.slice(1)]},
  {hoses:[{...after.hoses[0],ok:false},after.hoses[1]]},
  {config},{routing:true},{screws:{checks:[{basis:'contact'}]}},
 ])assert.equal(completeTrial(report,{...after,...invalid},candidate),false)
})
test('a GPU hose fault can turn its own radiator without moving the CPU loop',()=>{
 const {config,report,pose}=orientationRig()
 const gpuPose=c=>{const p=pose(c);p.fit.case.gpuLoop={id:'side',flip:!!c.flipGpuRail};return p}
 const gpuReport={...report,hoses:report.hoses.map(h=>({...h,kind:'gpu-hose'}))}
 const [one,...rest]=mountTrials(config,gpuPose(config),gpuReport,gpuPose)
 assert.equal(rest.length,0)
 assert.deepEqual(one.candidate,{...config,flipGpuRail:true})
})
