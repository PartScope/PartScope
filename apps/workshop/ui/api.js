import {recipeFor} from '../rules/contract.mjs'
let key=''
async function req(url,options){
 const res=await fetch(url,options)
 let body
 try{body=await res.json()}catch{throw Error('工作台连接中断，请检查服务后重试')}
 if(!res.ok){const err=new Error(body.error||'操作没有完成');err.status=res.status;err.code=body.code;throw err}
 return body
}
export async function boot(){
 const b=await req('/api/bootstrap')
 key=b.token
 return b
}
export const get=(path,signal)=>req('/api/'+path,{signal})
export const post=(path,params={},bytes)=>{
 const headers={'X-PS-Key':key,'Content-Type':bytes?'application/octet-stream':'application/json'}
 let body=JSON.stringify(params)
 if(bytes){
  const head=new TextEncoder().encode(body),len=new ArrayBuffer(4)
  new DataView(len).setUint32(0,head.byteLength,true)
  body=new Blob([len,head,bytes])
 }
 return req('/api/'+path,{method:'POST',headers,body})
}
export const projectUrl=(id,tail)=>'/api/projects/'+encodeURIComponent(id)+'/'+tail
export const sourceUrl=(id,s,what)=>projectUrl(id,'source/'+encodeURIComponent(s)+'/'+what)
export const docImage=(id,s)=>sourceUrl(id,typeof s==='string'?s:s.id,'image')
export async function grab(url,name){
 const r=await fetch(url)
 if(!r.ok){let e=await r.json();throw Error(e.error||'暂时无法下载')}
 saveFile(await r.blob(),name)
}
export function saveFile(bytes,name){
 const u=URL.createObjectURL(bytes),a=document.createElement('a')
 a.download=name;a.href=u;a.click();setTimeout(()=>URL.revokeObjectURL(u),16000)
}
export const searchKey=x=>String(x??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'')
export function byteLabel(n=0){if(n<1024)return n+' B';if(n<1048576)return (n/1024).toFixed(1)+' KB';return (n/1048576).toFixed(2)+' MB'}
export const fmt=(n,d=2)=>Number.isFinite(n)?Number(n.toFixed(d)).toLocaleString('zh-CN',{maximumFractionDigits:d,useGrouping:false}):'—'
export const nfmt=n=>Number(n).toLocaleString('zh-CN')
export const when=v=>new Date(v).toLocaleString('zh-CN',{hour12:false,year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
export const viewOf=v=>({inside:'bare',explode:'bare',clay:'front'}[v]||v)
export function searchURL(doc){
 const {manufacturer,name,sku,boardNo,revision}=doc.identity
 const k=doc.category
 const hint=recipeFor(k).query||'technical drawing'
 return 'https://www.bing.com/search?q='+encodeURIComponent([manufacturer,sku||name,boardNo,revision,hint].filter(Boolean).join(' '))
}
