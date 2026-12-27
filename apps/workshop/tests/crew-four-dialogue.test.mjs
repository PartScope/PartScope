import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import sharp from 'sharp'
import {hash,sha,now,uid} from '../engine/util.mjs'
import {fourTable,fourRoles,phases,fourRole} from '../engine/crew/plan.mjs'
import {Dialogue,chatFrame} from '../engine/crew/dialogue.mjs'
import {initInbox,records,hasPending,checkInbox,messagesForStage,startPrompt,startPictures,confirmStart} from '../engine/crew/inbox.mjs'
import {timeline,feedbackForDisplay} from '../engine/crew/timeline.mjs'
import {viewPermit} from '../engine/crew/view-policy.mjs'

// No project directory, network, scheduler, model files or running agents.
function fixture(t){
 const db=new DatabaseSync(':memory:')
 initInbox(db)
 db.exec('CREATE TABLE crew_events(seq INTEGER PRIMARY KEY,job TEXT,at TEXT,role TEXT,kind TEXT,note TEXT,detail TEXT)')
 const key='sample-4',o={key,id:'',workflow:4,state:'queued',tasks:fourTable(),rev:0,feedback:[],name:'样本'}
 const data=new Map(),calls=[]
 const lib={db,get:id=>data.get(id),put:b=>{data.set(sha(b),b);return sha(b)},cache:p=>data.get(p),
  read:id=>({doc:{id,identity:{sku:'sample'},sources:[],facts:[]},rev:o.rev}),head:()=>({rev:o.rev}),
  tx:fn=>{db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}}
 const store={lib,db,load:k=>{assert.equal(k,key);return structuredClone(o)},forProject:id=>id===o.id?key:''}
 const chat=new Dialogue({store,lib,control:(k,op,p,image,id)=>{
  calls.push({k,op,p,id})
  o.tasks[p.role].state='queued'
  o.state='queued'
 }},{dialogue:async()=>{throw Error('unexpected dialogue')}})
 chat.off=true
 t.after(()=>db.close())
 const send=(target,fields={},bytes)=>chat.post(key,{target,mode:'edit',note:'请处理 '+target,nonce:uid('note'),...fields},bytes)
 const worker=(role,session='turn',feedback=[])=>({role,order:store.load(key),session,lib,valid(){},feedback})
 function old(route,delivery='queued',fields={}){
  const id=uid('msg')
  db.prepare('INSERT INTO crew_messages(job,id,nonce,at,rev,note,mode,target,route,delivery,media,state,receipt,session) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
   .run(fields.key||key,id,id,now(),0,route,fields.mode||'edit',route,route,delivery,fields.media||'[]','done',fields.receipt||null,fields.session||null)
  return id
 }
 return {db,key,store,lib,o,calls,data,chat,send,worker,old}
}

test('early orders queue any one of the four steps without creating a project or repeating an edit',async t=>{
 const {key,lib,o,calls,send,chat}=fixture(t)
 for(const [i,r] of fourRoles.entries()){
  const legacy=['boardview','donorRegister','finishModel','handoff'][i]
  const nonce=uid('msg')
  const item=await send(legacy,{nonce,restart:true})
  assert.equal(item.target,r)
  assert.equal(item.route,r)
  assert.equal(item.delivery,'queued')
  assert.equal((await send(r,{nonce})).id,item.id)
  assert.equal(records(lib.db,key,r).length,1)
  assert.equal(records(lib.db,key,r)[0].id,item.id)
  assert.equal(item.receipt,null)
  assert.equal(o.tasks[r].attempts,0)
 }
 assert.equal(chat.list(key).items.length,4)
 assert.deepEqual(calls,[])
 await assert.rejects(send('toString'),/工位/)
 await assert.rejects(send('bogus'),/工位/)
 await assert.rejects(send(''),/工序/)
})

test('manual return, withdrawal and confirmation route only the requested step, including legacy queued confirmations',async t=>{
 const {key,o,send,chat,calls,old}=fixture(t)
 o.id='sample';o.state='paused'
 const future=await send('visual')
 assert.equal(future.delivery,'queued')
 assert.equal(o.state,'paused')
 assert.equal(chat.control(key,'withdraw',future.id).delivery,'withdrawn')
 o.tasks.build.state='done'
 const staged=await send('stock')
 assert.equal(staged.delivery,'confirm')
 chat.control(key,'withdraw',staged.id)
 assert.throws(()=>chat.control(key,'confirm',staged.id))
 const held=old('model','confirm')
 assert.equal(chat.control(key,'confirm',held).route,'build')
 assert.equal(chat.message(key,held).route,'model')
 chat.control(key,'confirm',held)
 assert.deepEqual(calls.map(x=>[x.op,x.p.role]),[['feedback','build']])
 o.tasks.collect.state='done'
 const body={nonce:uid('msg'),restart:true}
 const sent=await send('facts',body)
 assert.equal((await send('collect',body)).id,sent.id)
 assert.equal(calls.length,2)
 assert.deepEqual(calls.at(-1),{k:key,op:'feedback',p:{role:'collect',note:'请处理 facts'},id:sent.id})
 for(const state of ['signed','cancelled']){
  o.state=state
  await assert.rejects(send('build'),/工序/)
 }
})

test('a paused order can collect messages in advance and resumes only on explicit confirmation',async t=>{
 const {key,o,send,chat,calls}=fixture(t)
 o.state='paused'
 const first=await send('stock')
 assert.equal(first.delivery,'queued')
 assert.equal(calls.length,0)
 chat.control(key,'confirm',first.id)
 chat.control(key,'confirm',first.id)
 assert.deepEqual(calls.map(c=>c.p.role),['build'])
 o.state='blocked'
 await send('boardview',{restart:true})
 assert.deepEqual(calls.map(c=>c.p.role),['build','collect'])
})

test('ask never dispatches and auto uses only the selected canonical role even when resumed',async t=>{
 const {key,db,send,chat,calls}=fixture(t)
 for(const mode of ['ask','auto']){
  const item=await send('annotate',{mode})
  db.prepare("UPDATE crew_messages SET target='annotate',owner=?,state='writing' WHERE id=?").run(chat.owner,item.id)
  const results=[]
  chat.launch=async({prompt},{catalog})=>{
   assert.equal(JSON.parse(prompt).target,phases.layout.label)
   for(const role of ['build','layout'])results.push((await catalog.reply({tool:'crew_forward',arguments:{role},callId:role})).success)
   return '收到。'
  }
  await chat.run(chat.message(key,item.id),new AbortController().signal)
  assert.equal(chat.message(key,item.id).state,'done')
  assert.deepEqual(results,[false,mode==='auto'])
  assert.equal(chat.message(key,item.id).route,mode==='auto'?'layout':'')
 }
 assert.deepEqual(calls,[])
})

test('old recipients fan in by step, preserve source order and session, and ignore unrelated messages',t=>{
 const {key,db,old,worker,chat}=fixture(t)
 for(const alias of Object.getOwnPropertyNames(phases))old(alias)
 old('model','queued',{key:'another'})
 old('model','queued',{mode:'ask'})
 const prev=old('prepModel','sent',{receipt:'original',session:'last'})
 for(const role of fourRoles){
  const current=worker(role,'resumed',[
   {by:'user',id:'unrelated',role:'other',note:'不属于本工位'},
   {by:'user',id:'dup',role,chatId:'msg',note:'已从原始聊天送达'}])
  assert.ok(hasPending(db,key,role))
  messagesForStage(current)
  const expected=Object.getOwnPropertyNames(phases).filter(k=>fourRole(k)===role)
  if(role==='build')expected.push('prepModel')
  assert.deepEqual(current.feedback.map(r=>r.note),expected)
  assert.ok(current.feedback.every(q=>q.role===role))
  confirmStart(current)
  assert.equal(hasPending(db,key,role),false)
  assert.equal(checkInbox(db,key,role,'last'),0)
  assert.equal(checkInbox(db,key,role,'resumed'),expected.length)
  const retry=worker(role,'after')
  messagesForStage(retry)
  assert.deepEqual(retry.feedback,[])
 }
 assert.equal(chat.message(key,prev).receipt,'original')
 assert.equal(chat.message(key,prev).route,'prepModel')
 assert.equal(chat.list(key).items.find(m=>m.id===prev).legacyRole,'prepModel')
 assert.equal(hasPending(db,'another','build'),true)
})

test('saved frames keep their original camera, point and part after a revision, with or without an asset hash',async t=>{
 const {lib,o,key,send,chat,worker}=fixture(t)
 o.id='sample';o.rev=71
 const shot=await sharp({create:{width:48,height:32,channels:3,background:'#234569'}}).png().toBuffer()
 const context={id:o.id,seq:3,rev:2,source:'live',part:'J6',point:[.21,.6],
  pose:{eye:[0,0,.31],aim:[0,0,0],up:[0,1,0],view:'angle'}}
 const request={context,lengths:[shot.length],nonce:'very-first'}
 const [a,b]=await Promise.all([send('model',request,shot),send('build',request,shot)])
 assert.equal(a.id,b.id)
 assert.equal(chat.list(key).items.length,1)
 assert.deepEqual(a.context,{...context,part:{id:'J6',label:'J6'}})
 assert.ok(chat.image(key,a.id,0).length)
 const next=await send('build',{...request,nonce:'next-frame',context:{...context,hash:'previous'}},shot)
 assert.equal(next.context.hash,'previous')
 const third=await send('build',{lengths:[shot.length,shot.length],note:'核对两张图'},Buffer.concat([shot,shot]))
 assert.equal(third.media.length,2)
 const ctx=worker('build','first')
 messagesForStage(ctx)
 const packet=JSON.parse(startPrompt(ctx,'base').split('\n').at(-1))
 assert.deepEqual(packet.map(m=>m.attachments),[[1],[2],[3,4]])
 assert.equal(packet[0].frame.rev,2)
 assert.deepEqual(startPictures(ctx)[0],chat.image(key,a.id,0))
 confirmStart(ctx)
 const oldReceipt=chat.message(key,a.id).receipt
 const retry=worker('build','second')
 messagesForStage(retry)
 assert.equal(startPictures(retry).length,4)
 confirmStart(retry)
 assert.equal(chat.message(key,a.id).receipt,oldReceipt)
 assert.equal(checkInbox(lib.db,key,'build','first'),0)
 assert.equal(checkInbox(lib.db,key,'build','second'),3)
 assert.equal(chatFrame(lib,o,undefined,shot).id,o.id)
 assert.equal(chatFrame(lib,o,{...context,partLabel:'左侧插座'},shot).part.label,'左侧插座')
 assert.throws(()=>chatFrame(lib,o,{...context,id:'other'},shot),/不属于/)
 assert.throws(()=>chatFrame(lib,o,{...context,point:[2,1]},shot),/位置/)
 assert.throws(()=>chat.image(key,a.id,5),/未找到/)
})

test('withdrawal while the worker connects drops the text, restart echo and corresponding images, without an invented receipt',async t=>{
 const {lib,o,key,worker,send,chat}=fixture(t)
 const shot=await sharp({create:{width:36,height:40,channels:3,background:'#c31572'}}).png().toBuffer()
 const one=await send('build',{note:'已撤回的意见',lengths:[shot.length]},shot)
 const two=await send('stock',{note:'继续这项',lengths:[shot.length]},shot)
 o.feedback.push({chatId:one.id,role:'build',note:one.note})
 const ctx=worker('build','new',[one.note,...o.feedback])
 messagesForStage(ctx)
 chat.control(key,'withdraw',one.id)
 const input=startPrompt(ctx,'start')
 assert.ok(!input.includes(one.note))
 const [q]=JSON.parse(input.split('\n').at(-1))
 assert.equal(q.id,two.id)
 assert.deepEqual(q.attachments,[1])
 assert.equal(startPictures(ctx).length,1)
 confirmStart(ctx)
 assert.equal(chat.message(key,one.id).receipt,null)
 assert.equal(chat.message(key,one.id).delivery,'withdrawn')
 assert.equal(checkInbox(lib.db,key,'build','new'),1)
})

test('a resumed stage can finish a legacy sent message missing only its old session',t=>{
 const {key,db,chat,worker,old}=fixture(t)
 const id=old('annotate','sent',{receipt:'first-receipt'})
 const ctx=worker('layout','current')
 messagesForStage(ctx)
 confirmStart(ctx)
 assert.equal(checkInbox(db,key,'layout','current'),1)
 const row=chat.message(key,id)
 assert.equal(row.receipt,'first-receipt')
 assert.equal(row.delivery,'checked')
})

test('timeline binds old feedback to its original event while projecting historical roles and keeping frame metadata',t=>{
 const {db,o,key,store,data}=fixture(t)
 o.id='sample';o.rev=19
 const at=now(),note='检查右下角开孔'
 const add=(kind,role,detail)=>db.prepare('INSERT INTO crew_events(job,at,role,kind,note,detail) VALUES(?,?,?,?,?,?)')
  .run(key,at,role,kind,note,JSON.stringify(detail)).lastInsertRowid
 const seq=add('feedback','model',{})
 const event=db.prepare('SELECT * FROM crew_events WHERE seq=?').get(seq)
 o.feedback=[{at,note,role:'build',legacyRole:'model'},{at,note,role:'build',legacyRole:'stock'},
  {at,note,role:'register',by:'supervisor'}]
 data.set('crew/feedback-origin/1/'+key+'/'+seq,{digest:hash({project:o.id,order:key,event}),by:'user'})
 const frame={seq:17,label:'试装',parts:12,hash:hash('example'),partial:true}
 add('frame','prepModel',frame)
 add('rework','visual',{fixes:[{role:'annotate',issue:'修正孔位'}]})
 add('note','collect',{text:'资料已入库。'})
 add('review','deliver',{message:'已更新底部开孔，安装朝向待补图。'})
 db.exec('PRAGMA query_only=ON')
 const rows=feedbackForDisplay(store,o)
 assert.deepEqual(rows.map(r=>[r.role,r.by]),[['build','user'],['build','legacy'],['layout','supervisor']])
 assert.equal(rows[0].sentAt,undefined)
 const {items}=timeline(store,o)
 assert.deepEqual(items.map(r=>r.role),['build','deliver','collect','deliver'])
 assert.equal(items.at(-1).text,'已更新底部开孔，安装朝向待补图。')
 assert.equal(items[0].legacyRole,'prepModel')
 assert.deepEqual(items[0].detail,frame)
 assert.deepEqual(items[1].detail.fixes,[{role:'layout',legacyRole:'annotate',issue:'修正孔位'}])
 assert.equal(o.feedback[2].role,'register')
})

test('layout view context does not require a model, witness or per-image digest and still observes pause and version changes',t=>{
 const {key,o,store,lib}=fixture(t)
 o.id='sample';o.rev=42
 o.tasks.layout.state='done'
 lib.cache=()=>assert.fail('a four-step order does not read the old verification cache')
 const permit=viewPermit(store,key)
 permit.check()
 for(const state of ['paused','signed','cancelled','review']){
  o.state=state
  assert.throws(permit.check,/暂停/)
 }
 o.state='running';o.rev++
 assert.throws(permit.check,/更换版本/)
})
