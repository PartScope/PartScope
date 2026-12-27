import test from 'node:test'
import assert from 'node:assert/strict'
import {ledgerOf,coverage,compileWiring,inspectWiring} from '../tools/ps/wiring.mjs'

const shot={id:'atx1',start:12,end:18,layout:'挂架低位',visible:'direct',family:'atx',note:'从模组口向下折入，背面被挡住。'}
const video={id:'film1',author:'甲',scope:'exact',url:'https://www.bilibili.com/video/BV001/?t=12',build:'build1',shots:[shot]}
const ledger={videos:[video]}
const zones=[{id:'loop',label:'下缘余线',owner:'hanger',role:'slack',at:[5,2,4],size:[35,28,41]}]
const policy={id:'atx',family:'atx',label:'电源下缘',via:['loop'],steps:['先接模组线'],when:{psuMount:['low'],rearMount:['default'],present:['hanger']},evidence:['atx1']}
const hint=()=>compileWiring(ledger,zones,[policy])
function diagnose(routing){
 const issues=[],ids=new Set(['hanger','panel'])
 inspectWiring({mounts:{psu:{positions:[{id:'low'}]}},rearOptions:[{id:'turned'}],routing},ids,
   (name,z)=>{if(!ids.has(z.owner))issues.push('unknown '+name)},issues)
 return issues.join()
}
test('可重播的走线观察按实装去重，时间参数、手机域名、转发链接不能增加样本',()=>{
 const second={...video,id:'film2',shots:[{...shot,id:'atx2',start:30,end:36}]}
 const data={videos:[video,second]}
 const report=coverage(data,hint())
 assert.equal(report.independent,1)
 assert.equal(report.shots,2)
 assert.equal(report.layouts[0].samples,1)
 assert.deepEqual(hint().sources.map(s=>s.id),['atx1'])
 for(const [a,b] of [
  [video.url,'https://m.bilibili.com/video/BV001?p=1&spm_id_from=333&t=30'],
  ['https://www.youtube.com/watch?v=abc&t=80','https://youtu.be/abc?t=1']
 ])assert.throws(()=>ledgerOf({videos:[{...video,url:a},{...second,url:b,build:'other'}]}),/同一视频/)
 assert.throws(()=>ledgerOf({videos:[video,video]}),/重复/)
})
test('拒绝不可见、异款、时间颠倒或没有出处的片段，阻止把走线点表带入模型',()=>{
 const compile=(s,v={})=>compileWiring({videos:[{...video,...v,shots:[{...shot,...s}]}]},zones,[policy])
 for(const visible of ['conflict','hidden','context'])assert.throws(()=>compile({visible}),/不能采用/)
 assert.throws(()=>compile({},{scope:'other'}),/不能采用/)
 assert.throws(()=>compile({start:18}),/时间范围/)
 assert.throws(()=>compile({},{url:'file:///local/movie'}),/公开网页/)
 assert.throws(()=>compile({},{url:'https://x:secret@example.org/'}),/公开网页/)
 assert.throws(()=>compile({id:'missing'}),/缺少镜头/)
 assert.throws(()=>compileWiring(ledger,zones,[{...policy,points:[[1,2,3]]}]))
 assert.throws(()=>compileWiring(ledger,[{...zones[0],size:[0,1,2]}],[policy]))
 const stale=hint()
 stale.sources[0].note+='修改'
 assert.throws(()=>coverage(ledger,stale),/原始账本/)
})
test('支架、条件、观察线种、拆卸状态和区域引用都与所在机箱校对',()=>{
 assert.equal(diagnose(hint()),'')
 const bad=[
  [(p,h)=>{h.zones[0].owner='missing'},/unknown/],
  [p=>{p.when.psuMount=['unknown']},/挂|条件/],
  [p=>{p.when.rearMount=['foreign']},/后架|条件/],
  [p=>{p.when.absent=['hanger']},/已拆/],
  [p=>{p.via=['foreign']},/区域/],
  [p=>{p.via=['loop','loop']},/重复/],
  [p=>{p.evidence=['missing']},/镜头/],
  [p=>{p.family='eps'},/不匹配/],
  [(p,h)=>{p.family='hose';h.sources[0].family='harness'},/线束/],
 ]
 for(const [makeBad,expected] of bad){
   const h=structuredClone(hint())
   makeBad(h.patterns[0],h)
   assert.match(diagnose(h),expected)
 }
})
