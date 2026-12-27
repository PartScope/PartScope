// Deterministic local peer for the app-server contract. Never calls a model.
import {createInterface} from 'node:readline'
import {existsSync,readFileSync} from 'node:fs'
import {dirname} from 'node:path'
import assert from 'node:assert/strict'
const mode=process.argv[2],threadId='isolated',model='gpt-6.3-astra'
const send=msg=>process.stdout.write(JSON.stringify(msg)+'\n')
for await(const line of createInterface({input:process.stdin})){
 const {id,params:p,method}=JSON.parse(line)
 const reply=result=>send({id,result})
 const event=(method,params={})=>send({method,params:{threadId,...params}})
 if(method==='initialize')reply({userAgent:'mock-local'})
 else if(method==='initialized')continue
 else if(method==='account/read'){
  assert.equal(p.refreshToken,false)
  reply({account:{type:mode==='apikey'?'apiKey':'chatgpt',email:'redacted@example.test'}})
 }else if(method==='config/read')reply({config:{model_provider:mode==='provider'?'custom':'openai'}})
 else if(method==='model/list'){
  if(!p.cursor)reply({data:[],nextCursor:'page2'})
  else reply({data:mode==='missing'?[]:[{model,inputModalities:mode==='textOnly'?['text']:['text','image']}],nextCursor:null})
 }else if(method==='thread/start'){
  assert.ok(p.ephemeral)
  assert.equal(p.approvalPolicy,'never');assert.equal(p.sandbox,'read-only')
  assert.equal(p.model,model);assert.equal(p.allowProviderModelFallback,false)
  assert.equal(p.useSearchMcp,false);assert.deepEqual(p.dynamicTools,[])
  assert.equal(p.cwd,process.cwd());assert.equal(p.config.web_search,'disabled')
  reply({thread:{id:threadId,ephemeral:true},model:mode==='rerouted'?'other':model,approvalPolicy:'never',sandbox:{type:'readOnly'}})
 }else if(method==='turn/start'){
  assert.equal(p.threadId,threadId);assert.equal(p.model,model)
  assert.equal(p.outputSchema.additionalProperties,false)
  const picture=p.input.find(x=>x.type==='localImage')
  assert.equal(p.input.length,picture?2:1)
  assert.ok(!p.input[0].text.includes('UNRELATED_PRIVATE_NOTE'))
  if(picture){
   assert.equal(dirname(picture.path),process.cwd());assert.ok(existsSync(picture.path))
   assert.ok(readFileSync(picture.path).subarray(1,4).equals(Buffer.from('PNG')))
  }
  reply({turn:{id:'unit'}})
  if(mode==='tool')event('item/started',{item:{type:'webSearch'}})
  if(mode==='switch')event('model/rerouted')
  if(mode==='timeout')continue
  const facts=picture?[{field:'图中丝印',value:'Q1',quote:'左上角的封装',box:mode==='badBox'?[.98,.1,.2,.4]:[.08,.2,.32,.4]}]:
   [{field:'引文校验',value:'Type-A',quote:mode==='badQuote'?'fake':mode==='snippet'?'Type-A':p.input[0].text.slice(-6)}]
  if(mode==='mixed')facts.push({field:'不可采纳',value:'abc',quote:'fake'})
  event('item/completed',{item:{type:'agentMessage',text:mode==='malformed'?'No':JSON.stringify({facts})}})
  event('item/completed',{threadId:'other',item:{type:'agentMessage',text:'invalid cross-thread'}})
  event('turn/completed',{turn:{status:'completed',id:'unit'}})
 }else send({id,error:{code:-32601}})
}
