// The executable half of this adapter lives only in producer.mjs in a
// dedicated copy. The receiver reads two bounded, non-executable files.
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {z} from 'zod'
import {need,sha,hash} from '../../util.mjs'
import {policy} from '../../../rules/contract.mjs'

export const format='PartScope/crew/card-pack/1',proofFormat='PartScope/crew/card-receipt/1'
export const definitions={
 pro6000:{sku:'VCNRTXPRO6000B-PB',focus:47,print:19,bores:14,required:{
  'pcie-x16':1,'gb202-870-face':1,'gddr7-fbga266':32,'power-12v2x6-fe':1,'dp20-receptacle':4,'j3-main-4x30':1,'j3-pcie-4x30':1
 }},
 noctua4080:{sku:'RTX4080-O16G-NOCTUA',focus:22,print:68,bores:15,required:{
  'pcie-x16-cem4':1,'ad103-301':1,'micron-d8bzf':8,'power-12vhpwr':1,'can-smd-d63-h71':20,
  ...Object.fromEntries(['impeller','brace','frame','cushion','hub'].map(k=>['fan-nf-a12x25-'+k,2]))
 }}
}
export function spec(id){need(Object.hasOwn(definitions,id),'专业显卡车间未登记 '+id);return definitions[id]}
export function stop(role,issue,extra={}){
 const err=Object.assign(new Error(issue),{issues:[{role,issue,...extra}]})
 throw err
}
export function collected(issues){
 if(issues.length)throw Object.assign(new Error(issues[0].issue),{issues:issues.slice(0,128)})
}
export function blocked(err){
 const rework=err.issues?.[0]?.role?err.issues:[{role:'model',issue:String(err.message||err).slice(0,650)}]
 const issues=rework.map(r=>r.issue)
 return {ok:false,issues,message:issues[0],metrics:{rework,progress:0}}
}
const num=z.number().finite().min(-60000).max(60000),pos=num.positive()
const pin=z.number().int().nonnegative().max(15000000)
const text=z.string().trim().min(1).max(550),name=text.max(88).regex(/^[\p{L}\p{N}_@+.\-]+$/u)
const vec=z.tuple([num,num,num]),xy=z.tuple([num,num]),key=z.string().regex(/^[0-9a-f]{64}$/),side=z.enum(['front','back'])
const point=z.strictObject({id:text.max(95),label:text.max(140),side,source:text,px:xy,note:text.min(4).max(400),mm:xy.optional()})
export const surveySchema=z.strictObject({proof:key,parts:z.array(point).min(8).max(20000),zones:z.array(point).min(2).max(500),missing:z.array(text.max(520)).max(180)})
export function surveyKey(raw){
 const v=surveySchema.parse(raw)
 for(const q of [...v.parts,...v.zones])delete q.mm
 return hash(v)
}
export const supplySchema=z.strictObject({proof:key,bindings:z.array(z.strictObject({key:text.max(190),hash:key,role:text.min(2).max(170)})).min(1).max(1200),custom:z.array(text.min(3).max(530)).max(320)})
const trace=z.strictObject({name:text.max(160),kind:z.enum(Object.keys(policy.parts)),material:z.enum(Object.keys(policy.surfaces)),
 proof:text.max(80),level:z.enum(['verified','observed','inferred']),part:pin.nullable(),detail:text.min(4).max(400)})
const zone=z.strictObject({id:name,point:text.max(95),kind:z.enum(['bore','plug','keepout','sweep']),at:vec,r:pos.optional(),
 d:pos,w:pos.optional(),h:pos.optional(),angle:num.default(0),mate:z.tuple([name,text]).optional(),reason:text.max(300)})
// Named observations may be attached to a complete part or to a measured
// detail within it. In either case the recorded point is a photo coordinate.
const map=z.strictObject({
 parts:z.record(name,z.strictObject({point:text.max(95),box:z.tuple([num,num,pos,pos]).optional(),parent:name.optional()})).default({}),
 details:z.record(text.max(95),z.strictObject({owner:name,at:vec,note:text})).default({}),
 bores:z.record(name,z.strictObject({point:text.max(95).optional(),mate:z.tuple([name,text]).optional()})).default({}),
 zones:z.array(zone).max(500).default([]),
 remedies:z.array(z.strictObject({index:pin,issue:key,proof:text.max(80),note:text.min(10).max(300),
   measured:z.array(name).max(240),limit:pin.optional()})).max(180).default([])
})
export const mapSchema=map
const group=z.strictObject({id:name,trace,explode:vec,description:text.max(420),spans:z.array(z.array(z.tuple([pin,pin,pin,pin,z.string().max(260)])).max(120000)).min(1).max(1500)})
const entry=z.strictObject({id:name,instance:name,key:text.max(190),owner:name,model:key,packet:key,at:vec,angle:num,flip:z.boolean(),validation:key})
const print=z.strictObject({index:z.union([pin,text]),part:name,at:vec,size:xy,mode:z.enum(['laser','film'])})
export const ledgerSchema=z.strictObject({
 format:z.literal(format),id:z.enum(['noctua4080','pro6000']),sku:text,proof:key,rev:pin.positive(),source:key,asset:key,survey:key,supply:key,
 origin:vec,groups:z.array(group).min(1).max(20000),stock:z.array(entry).min(1).max(30000),atlas:key,
 ink:z.array(print).min(1).max(4000),pins:z.array(z.strictObject({
  owner:name,at:vec,center:vec,width:pos,height:pos,angles:vec,hide:z.array(name).max(300)})).min(1).max(1000),
 rotors:z.array(z.strictObject({owner:name,at:xy})).length(2),zones:z.array(zone).min(1).max(500),
 mapping:map
})
function local(base,relative,max){
 const file=join(base,relative)
 need(fs.existsSync(file)&&!fs.lstatSync(file).isSymbolicLink()&&fs.realpathSync(file)===file,'缺少车间导出文件或路径无效 '+relative)
 const fd=fs.openSync(file,'r')
 try{
  const stat=fs.fstatSync(fd)
  need(stat.isFile()&&stat.size>0&&stat.size<=max,'车间文件体积异常 '+relative)
  const out=Buffer.allocUnsafe(stat.size)
  let i=0
  while(i<stat.size)i+=need(fs.readSync(fd,out,i,stat.size-i,i),'车间文件已被改写 '+relative)
  need(fs.fstatSync(fd).size===stat.size,'读取时车间文件已变化 '+relative)
  return out
 }finally{fs.closeSync(fd)}
}
export function packet(site){
 const root=resolve(site)
 need(fs.realpathSync(root)===root,'车间根目录无效')
 const ledger=ledgerSchema.parse(JSON.parse(local(root,'cert/ledger.json',16*1024**2)))
 const bytes=local(root,'cert/assembly.glb',policy.maxAssetMiB*1024**2)
 need(ledger.asset===sha(bytes),'静态装配与清单不同步，请重新导出')
 return {ledger,bytes}
}
