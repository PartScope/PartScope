// A video is evidence for one visible segment in one layout. It never
// supplies solver coordinates, compatibility claims or a collision waiver.
import {z} from 'zod'
const token=z.string().regex(/^[a-zA-Z0-9_.:-]{1,96}$/)
const caption=z.string().trim().min(1).max(256)
const sec=z.number().finite().min(0).max(86400)
const url=z.string().url().max(768).refine(s=>{
  try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password}
  catch{return false}
},'只允许公开网页')
const point=z.tuple([z.number().finite(),z.number().finite(),z.number().finite()])
const type=z.enum(['ac','atx','eps','gpu','pwm','hose','gpu-hose'])
const family=z.union([type,z.enum(['harness','other'])])
const scope=z.enum(['exact','series','other'])
const range={start:sec,end:sec}
const sight=z.enum(['direct','partial','hidden','conflict','context'])
const shot=z.object({id:token,layout:caption,family,visible:sight,note:caption,...range})
  .refine(s=>s.end>s.start,'镜头时间范围无效')
const publicShot=z.object({id:token,url,build:caption,author:caption,scope:z.enum(['exact','series']),family,
  visible:z.enum(['direct','partial']),note:caption,layout:caption,...range}).strict()
  .refine(s=>s.end>s.start,'来源时间范围无效')
const film=z.object({id:token,url,author:caption,scope,build:caption,shots:z.array(shot).max(512)})
const refs=z.array(token).min(1).max(48)
const condition=z.object({psuMount:refs.optional(),rail:refs.optional(),rearMount:refs.optional(),
  flipRail:z.boolean().optional(),present:refs.optional(),absent:refs.optional()}).strict()
const box={
  at:point.refine(v=>v.every(n=>Math.abs(n)<=5000)),
  size:point.refine(v=>v.every(n=>n>0&&n<=5000))
}
const axis=z.union([z.literal(0),z.literal(1),z.literal(2)])
const mm=z.number().finite().positive().max(5000)
const tieSlot=z.object({...box,axis,maxWidth:mm,maxThickness:mm}).strict()
// A broad video hint can straddle a panel. Only the separately measured
// throat is used for a physical crossing. A tie slot accepts a band only.
const zone=z.object({id:token,owner:token,label:caption,role:z.enum(['channel','window','anchor','slack']),
  ...box,axis:axis.optional(),gate:z.object(box).strict().optional(),open:z.boolean().optional(),
  branch:z.boolean().optional(),style:z.enum(['strap','bridge','rail','loop','clip']).optional(),
  tieSlot:tieSlot.optional(),thickness:mm.optional()}).strict()
  .refine(s=>!s.gate||(s.axis!=null&&['window','anchor'].includes(s.role)),'穿线口须声明穿越轴')
  .refine(s=>!s.open||s.role==='window','开放边缘仅用于穿线区域')
  .refine(s=>!s.branch||s.role==='channel','支路仅用于走线槽')
  .refine(s=>!(s.tieSlot||s.style)||s.role==='anchor','理线结构仅用于固定点')
const passage=zone.refine(s=>s.role==='window'&&s.axis!=null&&!!s.gate,'额外通孔须提供穿越轴和实测净截面')
const pattern=z.object({id:token,label:caption,family:type,via:z.array(token).min(1).max(6),when:condition.optional(),
  steps:z.array(caption).min(1).max(6),evidence:z.array(token).min(1).max(8)}).strict()
export const wiringSpec=z.object({version:z.literal(1),zones:z.array(zone).max(96),passages:z.array(passage).max(192).optional(),
  patterns:z.array(pattern).max(48),sources:z.array(publicShot).max(128)}).strict()

function unique(list,label,issues) {
  const ids=new Set()
  for(const id of list){if(ids.has(id))issues.push(label+' 重复 · '+id);ids.add(id)}
  return ids
}
function sourceKey(value){
  const url=new URL(value)
  const domain=url.hostname.replace(/^(?:www|m)\./,'')
  if(domain==='bilibili.com'){
    const part=url.pathname.match(/^\/video\/([a-z0-9_-]+)/i)
    if(part)return 'bili/'+part[1]+'/'+(url.searchParams.get('p')||'1')
  }
  if(['youtube.com','youtu.be'].includes(domain)){
    const clip=domain==='youtu.be'?url.pathname.split('/')[1]:url.searchParams.get('v')||url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1]
    if(clip)return 'youtube/'+clip
  }
  return domain+url.pathname.replace(/\/$/,'')+'?'+(url.searchParams.get('v')||'')+'#'+(url.searchParams.get('p')||'')
}
export function ledgerOf(data){
  const {videos}=z.object({videos:z.array(film).max(2000)}).parse(data)
  const issues=[],sources=new Map()
  unique(videos.map(v=>v.id),'视频',issues)
  const builds=new Map()
  for(const v of videos){
    const key=sourceKey(v.url)
    if(builds.has(key)&&builds.get(key)!==v.build)issues.push('同一视频被计为不同实装 · '+v.id)
    builds.set(key,v.build)
    for(const o of v.shots){
      if(sources.has(o.id))issues.push('镜头重复 · '+o.id)
      sources.set(o.id,{...o,url:v.url,scope:v.scope,build:v.build,author:v.author})
    }
  }
  if(issues.length)throw Error(issues.join('\n'))
  return {videos,sources}
}
export function compileWiring(ledger,zones,patterns,passages){
  const {sources}=ledgerOf(ledger)
  const used=new Set(patterns.flatMap(r=>r.evidence))
  return wiringSpec.parse({version:1,zones,patterns,...(passages?{passages}:{}),sources:[...used].map(id=>{
    const row=sources.get(id)
    if(!row)throw Error('走线依据缺少镜头 · '+id)
    if(row.scope==='other'||!['direct','partial'].includes(row.visible))throw Error('不能采用未见、反例或异款镜头 · '+id)
    return row
  })})
}
export function inspectWiring(body,ids,verify,issues){
  const routing=body.routing
  if(!routing)return
  const {patterns,zones,sources}=routing
  const zs=unique(zones.map(s=>s.id),'走线区域',issues)
  const es=unique(sources.map(s=>s.id),'走线镜头',issues)
  unique(patterns.map(p=>p.id),'建议走线',issues)
  const allowed={
    psuMount:new Set(body.mounts.psu.positions?.map(s=>s.id)),
    rail:new Set(body.mounts.radiators?.map(s=>s.id)),
    rearMount:new Set(['default',...body.rearOptions?.map(s=>s.id)||[]]),present:ids,absent:ids
  }
  const areas=[...zones,...routing.passages||[]]
  if(routing.passages)unique(areas.map(a=>a.id),'穿线区域',issues)
  for(const area of areas){
    verify('走线区域 '+area.label,area)
    if(area.gate)verify('穿线截面 '+area.label,{...area.gate,owner:area.owner})
    if(area.tieSlot)verify('扎带孔 '+area.label,{...area.tieSlot,owner:area.owner})
  }
  for(const p of patterns){
    const label='建议走线 '+p.id
    unique(p.via,label+' 借道',issues)
    unique(p.evidence,label+' 依据',issues)
    for(const name of p.via)if(!zs.has(name))issues.push(label+' 找不到区域 · '+name)
    for(const id of p.evidence){
      if(!es.has(id))issues.push(label+' 找不到镜头 · '+id)
      else if(![p.family,'harness'].includes(sources.find(x=>x.id===id).family))issues.push(label+' 镜头线种不匹配 · '+id)
    }
    if(!p.evidence.some(id=>sources.find(x=>x.id===id)?.family===p.family)&&['hose','gpu-hose','ac'].includes(p.family))issues.push(label+' 不能用未辨别的线束推断交流线或水管')
    for(const [key,set] of Object.entries(allowed))
      for(const id of p.when?.[key]||[])if(!set.has(id))issues.push(label+' 条件无对应件 · '+key+' · '+id)
    if(p.when?.absent?.some(id=>p.when.present?.includes(id)||zones.some(z=>p.via.includes(z.id)&&z.owner===id)))
      issues.push(label+' 依赖已拆部件')
  }
}

export function coverage(ledger,routing){
  const {videos,sources}=ledgerOf(ledger),rows=[...sources.values()]
  const layout=new Map()
  for(const s of rows){
    const group=s.layout+' · '+s.family
    if(!layout.has(group))layout.set(group,{samples:new Set(),partial:0,visible:0,conflicts:0,other:0})
    const item=layout.get(group)
    if(s.scope==='other'||!['direct','partial'].includes(s.visible)){
      if(s.visible==='conflict')item.conflicts++;else item.other++
    }else{item.samples.add(s.build);item[s.visible==='direct'?'visible':'partial']++}
  }
  const layouts=[...layout].map(([group,item])=>({group,...item,samples:item.samples.size}))
  if(routing){
    const expected=compileWiring(ledger,routing.zones,routing.patterns,routing.passages)
    if(JSON.stringify(expected.sources)!==JSON.stringify(wiringSpec.parse(routing).sources))throw Error('走线摘要与原始账本不一致，请从工位重建。')
  }
  return {videos:videos.length,independent:new Set(videos.filter(v=>v.scope!=='other'&&v.shots.some(s=>['direct','partial'].includes(s.visible))).map(v=>v.build)).size,
     shots:rows.length,layouts,patterns:routing?.patterns.length||0,zones:routing?.zones.length||0,passages:routing?.passages?.length||0,
     missing:type.options.filter(k=>!routing?.patterns.some(p=>p.family===k))}
}
