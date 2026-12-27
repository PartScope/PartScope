// A coverage score counts sources, not whether a later request for a
// particular measurement was answered. Keep the two records independent.
import {z} from 'zod'
import {need} from '../../util.mjs'

export const responseSchema=z.strictObject({responses:z.array(z.strictObject({
 index:z.number().int().min(0),status:z.enum(['candidate','partial','missing']),
 sources:z.array(z.string().min(1).max(88)).max(8),observation:z.string().trim().min(8).max(600)
})).max(25).optional()})
export function requestsFor(ctx){
 if(ctx.role!=='teardown')return []
 const order=ctx.order,batch=order?.tasks?.teardown?.returnBatch
 if(!batch||batch.by!=='inspection')return []
 return order.feedback.filter(f=>f.role==='teardown'&&f.by===batch.by&&f.at===batch.at&&f.ticket&&f.part)
  .map(({ticket,part,note},index)=>({index,ticket,part,note}))
}
export function answerRequests(ctx,rows){
 const requests=requestsFor(ctx)
 if(!requests.length)return
 const doc=ctx.read().doc
 const answers=ctx.evidenceAnswers??=new Map()
 const pending=new Map()
 for(const row of rows||[]){
  const req=requests[row.index]
  need(req&&!pending.has(req.ticket),'补证编号无效或重复')
  const sources=[...new Set(row.sources)]
  if(row.status==='candidate'||row.status==='partial')need(sources.length,'补充的实物信息须指向已归档的原件')
  const hashes=sources.map(id=>{
   const s=doc.sources.find(t=>t.id===id&&!t.quarantine&&!t.productionLog)
   need(s&&['image','pdf'].includes(s.format)&&ctx.lib.present(s.hash),'仅可引用本工单可读的原始资料')
   if(row.status==='candidate')need(ctx.inspectedSources?.get(id)===s.hash,'请先用 ref_image 核对原件，不能把标题当作证据')
   return s.hash
  })
  pending.set(req.ticket,{...req,...row,sources,hashes})
 }
 for(const [ticket,value]of pending)answers.set(ticket,value)
 return requests.map(q=>answers.get(q.ticket)||{...q,status:'unanswered'})
}
export function withResponses(ctx,result){
 const responses=answerRequests(ctx)
 if(!responses)return result
 return {...result,metrics:{...result.metrics,responses,sourceCoverage:result.ok,awaitingConfirmation:responses.length}}
}
