import {createHash,randomUUID} from 'node:crypto'
import {writeFileSync,renameSync,mkdirSync,unlinkSync,existsSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const root=fileURLToPath(new URL('../',import.meta.url))
export const now=()=>new Date().toISOString()
export const uid=prefix=>prefix+'-'+randomUUID().replaceAll('-','').slice(0,14)
export const sha=b=>createHash('sha256').update(b).digest('hex')
export function canonical(o){
 if(Array.isArray(o))return o.map(canonical)
 if(o&&typeof o==='object')return Object.fromEntries(Object.keys(o).sort().map(k=>[k,canonical(o[k])]))
 return o
}
export const hash=o=>sha(JSON.stringify(canonical(o)))
export const fingerprint=s=>String(s||'').slice(0,12)
export const normalize=s=>String(s??'').normalize('NFKC').trim().toLowerCase().replace(/[\s_–—-]+/g,'')
export const exactKey=s=>String(s??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')
export const excerpt=s=>String(s??'').replace(/\s+/g,' ').trim()
export const round=(n,d=4)=>Number(n.toFixed(d))
export class Problem extends Error{
 constructor(message,status=422,code='INPUT',data){super(message);this.status=status;this.code=code;this.data=data}
}
export function need(v,msg,status,code,data){if(!v)throw new Problem(msg,status,code,data);return v}
export function safeId(id){
 need(typeof id==='string'&&/^[a-z0-9][a-z0-9_-]{0,54}$/.test(id)&&!/^(con|prn|aux|nul|com\d|lpt\d)$/.test(id),'编号只允许小写字母、数字、短横线和下划线，最多 55 位')
 return id
}
export function text(v,name,max=180,required=false){
 need(v==null||typeof v==='string'||typeof v==='number',name+' 应为文字')
 const s=String(v??'').trim()
 need(!required||s,'请填写'+name)
 need(s.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s),name+' 含不支持的字符或超过 '+max+' 个字符')
 return s
}
export function oneOf(v,choices,label){
 need((Array.isArray(choices)?choices:Object.keys(choices)).includes(v),label+' 无效')
 return v
}
export function num(n,label,min=-1e5,max=1e5){
 need((typeof n==='number'||typeof n==='string'&&n.trim()!=='')&&Number.isFinite(+n)&&+n>=min&&+n<=max,label+' 需在 '+min+' 至 '+max+' 之间')
 return +n
}
export const truth=x=>x===true
export function safeURL(s){
 if(!s)return ''
 let a
 try{a=new URL(text(s,'来源网址',1800))}catch{throw new Problem('请输入完整的 HTTPS 来源网址')}
 need(a.protocol==='https:'&&!a.username&&!a.password,'来源网址需要使用 HTTPS，不能包含用户名和密码')
 return a.href
}
export function atomic(path,data){
 const target=resolve(path);mkdirSync(dirname(target),{recursive:true})
 const tmp=target+'.'+uid('tmp')
 try{writeFileSync(tmp,data,{flag:'wx',flush:true});renameSync(tmp,target)}
 finally{if(existsSync(tmp))unlinkSync(tmp)}
}
export function explain(e){
 if(e instanceof Problem)return e
 if(e.name==='ZodError')return new Problem(e.issues.slice(0,4).map(a=>a.path.join('.')+' '+a.message).join(' / '))
 if(e.name==='AbortError'||e.name==='TimeoutError')return new Problem('操作超时，原有数据未变。检查网络或稍后再试。',408)
 if(e instanceof SyntaxError)return new Problem('无法解析数据，请检查文件格式和内容')
 return new Problem('操作未完成，现有记录仍保留。请检查本地日志和磁盘空间。',500,'INTERNAL')
}
