import {hasDonor} from './LivePartView.js'

// The delivery status names come directly from the workshop conversation.
// A stored message can be withdrawn or need confirmation before a worker
// ever receives it. Neither a successful POST nor a reply proves delivery.
export function deliveryText(receipt){
 const messages={
  desk:['已保存到工位','请在工位对话查看接收状态与回复。'],
  queued:['等待工位接收','消息已加入工单对话。可在对话中跟踪进度或撤回交办。'],
  confirm:['等待确认返工','请进入工单对话确认重开工序，再由工位接收。'],
  sent:['工位已接收','可进入工单对话跟踪本轮修改。'],
  checked:['本轮完成，待复验','请在工单对话核对修改结果和后续检查。'],
  withdrawn:['已撤回交办','这条记录保留在工单对话中。']
 }
 if(Object.hasOwn(messages,receipt.delivery))return messages[receipt.delivery]
 if(receipt.state==='failed')return ['交办未完成','请在工单对话查看原因。']
 return ['已写入对话','交办状态请以工单对话中的最新记录为准。']
}
export function issueTasks(ticket,phases={}){
 if(!ticket?.id||['cancelled','signed'].includes(ticket.state))return []
 return Object.entries(ticket.tasks||{}).map(([role,t])=>({...t,role:t.role||role}))
  .filter(t=>!['identify','handoff'].includes(t.role)&&
   (t.attempts||['done','running','blocked'].includes(t.state)))
  .sort((a,b)=>Number(!!phases[b.role]?.partial)-Number(!!phases[a.role]?.partial))
}
export function defaultIssueRole(tasks,{part,frame,source,pose}={}){
 const has=r=>tasks.some(t=>t.role===r)
 const reference=hasDonor(part)||!part&&frame?.components?.some(hasDonor)&&!['front','angle'].includes(pose?.view)
 const partial=source==='prefab'||reference
 const order=[...(reference?['donorModel','donorAnnotate','donorStock']:[]),
  ...(partial?['prepModel','prepAnnotate']:[]),'model','prepModel','annotate','register','teardown','official']
 return order.find(has)||tasks.find(t=>t.state==='running')?.role||tasks.at(-1)?.role||''
}
export function issueActivity(state,task){
 if(!task||!['running','queued'].includes(state))return 'restart'
 return ['running','queued'].includes(task.state)?task.state:'restart'
}
// The same draft keeps its nonce after a lost acknowledgement. Changing
// the selected task, frame, marker or text represents a new message.
export function issueDraft(cached,{target,note,context},blob){
 const data={mode:'edit',restart:true,target,note:note.trim(),context,lengths:blob?[blob.size]:[]}
 const key=JSON.stringify(data)
 if(cached&&cached.key===key&&cached.blob===blob)return cached
 const nonce=crypto.randomUUID?.()??Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
 return {key,blob,data:{...data,nonce}}
}
export function packIssue({data,blob}){
 const text=JSON.stringify(data)
 if(!blob)return {body:text,type:'application/json'}
 const json=new TextEncoder().encode(text),size=new ArrayBuffer(4)
 new DataView(size).setUint32(0,json.length,true)
 return {body:new Blob([size,json,blob]),type:'application/octet-stream'}
}
