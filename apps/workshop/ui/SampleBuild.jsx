import { WorkPhoto } from './covers'
import React,{useEffect,useState} from 'react'
import {Boxes,Focus,Radio,FileCheck2,ArrowUpRight,ChevronRight,Box} from 'lucide-react'
import {useDesk,Button,Section,Modal,KeyVal,Note,Pill,Spinner} from './common'
import {get,nfmt} from './api'
const local=import.meta.env.MODE==='studio'
const chips=p=>p.physical&&(['ic','power'].includes(p.kind))&&
 (p.marking||/^(?:controller|optane|nand|dram|rear-|gddr|processor|power|pmic|spd|dies|cache|led|rgb-control|it8915)/.test(p.role||''))
function partRows(doc){
 const rows=new Map()
 for(const p of doc.bom.parts.filter(chips)){
  const key=[p.role,p.marking,p.side].join(':')
  if(!rows.has(key))rows.set(key,[])
  rows.get(key).push(p)
 }
 return [...rows.values()]
}
function Sheet({row,act,close}){
 const {doc,snap,run,busy}=useDesk()
 const [info,set]=useState(),[err,error]=useState('')
 useEffect(()=>{
  const ctl=new AbortController()
  get('samples/'+row.id,ctl.signal).then(set).catch(e=>{if(!ctl.signal.aborted)error(e.message)})
  return ()=>ctl.abort()
 },[row.id])
 const state=info?.state,fit=state?.fit,packs=partRows(doc)
 async function generate(commit){
  if(busy||!info)return
  error('')
  if(!commit&&local){close();location.hash='#live/'+doc.id}
  try{
   const ok=await run(commit?'checkin':'preview',{},null,{sample:true,propagate:true,label:commit?'校验装配':'生成草稿'})
   if(ok)close()
  }catch(e){error(e.message)}
 }
 const disabled=!!busy||!info||state.rev!==snap.rev
 return <Modal title="装配配方" className="psRecipe" onClose={close} footer={<>
  <Button icon={local?Radio:Box} disabled={disabled} onClick={()=>generate(false)}>{local?'生成实时预览':'构建草稿'}</Button>
  {state?.writable&&<Button kind="primary" disabled={disabled||state.current} icon={FileCheck2} onClick={()=>generate(true)}>检入工坊</Button>}
 </>}>
  <div className="recipeName"><div><span>{row.manufacturer}　/　{row.form||row.category.toUpperCase()}</span>
   <h2>{row.name}</h2><small>{[row.sku,row.batch].filter(Boolean).join('　·　')}</small></div>
   <WorkPhoto project={doc}/></div>
  {err&&<Note type="warn">{err}</Note>}
  {!info&&!err&&<Spinner>核对修订与装配记录</Spinner>}
  {info&&<>
   <div className="recipeStates"><Pill>{info.grade}</Pill><span>r{state.rev}</span><code title={info.revision}>{info.revision.slice(0,10)}</code>
   {state.current&&<Pill type="ok">与配方一致</Pill>}</div>
   <div className="recipeColumns">
    {[[row.category==='gpu'?'核心':'主控',[row.controller,row.controllerMark].filter(Boolean).join(' · ')],
      [row.category==='ssd'?'存储介质':row.category==='gpu'?'显存':'颗粒',row.memory],
      ['颗粒丝印',row.mediumMark],['缓存',[row.cache,row.cacheMark].filter(Boolean).join(' · ')],
      ['电源管理',[row.power,row.powerMark].filter(Boolean).join(' · ')],['封装数量',row.packages&&row.packages+' 颗'],['Rank',row.rank],
      ['第二主控',row.extra?.controller],['第二介质',row.extra&&row.extra.medium+' · '+row.extra.capacity],
      ['轴承',row.bearing],['叶片',row.blades],['外形尺寸',row.dimensions?.length&&row.dimensions.join(' × ')+' mm'],
      ['检入实体',state.parts&&nfmt(state.parts)],['几何实例',fit&&nfmt(fit.instances)],['孔位量规',fit?.holes&&fit.holes+' 处 · '+(fit.inserts?fit.inserts+' 处同轴配合':'通道畅通')],['静态相交复核',fit&&nfmt(fit.candidates)+' 对 · '+fit.unresolved+' 对未排除']].map(([k,v])=>v?<KeyVal k={k} key={k}>{String(v)}</KeyVal>:null)}
   </div>
   {packs.length>0&&act&&<div className="chipLists"><h3>按封装定位</h3>{packs.map(parts=>{
    const p=parts[0]
    return <div key={p.id}><div><strong>{p.name.replace(/( · | )\d+$/,'')}</strong><small>{p.marking||'丝印未确认'} · {p.side==='back'?'背面':p.side==='front'?'正面':'双面'}</small></div>
     <div>{parts.map((item,i)=><button type="button" key={item.id} title={item.name+' · '+item.id} aria-label={'定位 '+item.id} onClick={()=>{close();act('focus',item.id)}}>{parts.length===1?<Focus size={15}/>:i+1}</button>)}</div></div>
   })}</div>}
   {local&&info.related?.length>0&&<details className="recipeRefs"><summary>用料对照　{info.related.length} 组</summary>
    {info.related.map(q=><a key={q.link} href={q.link} onClick={close}>{q.matches.map(m=>m.label).join(' · ')}　{q.matches[0].value}<ArrowUpRight size={13}/><small>{q.summary}</small></a>)}
   </details>}
   <p>{info.note||info.basis}</p>
   <details className="recipeRefs"><summary>资料依据　{info.sources.length}</summary>
    {info.sources.map(s=><a href={s.url} target="_blank" rel="noreferrer" key={s.url}>{s.title}<ArrowUpRight size={13}/>{s.note&&<small>{s.note}</small>}</a>)}
   </details>
   {state.reason&&<Note type="warn">{state.reason}</Note>}
   {snap.rev!==state.rev&&<Note type="warn">工程在另一个窗口中更新了。请刷新后再试。</Note>}
   <p className="dim">历史配方仅供对照，不能直接检入或用于发布。请在实物装配中登记样品、确认点位、匹配公共库并核验接口。</p>
  </>}
 </Modal>
}
export function SampleBuild({act,empty=false}){
 const {doc,base}=useDesk()
 const [show,toggle]=useState(false)
 const row=base.samples?.find(p=>p.id===doc.id&&p.category===doc.category)
 if(!row)return null
 const modal=show&&<Sheet row={row} act={act} close={()=>toggle(false)}/>
 if(empty)return <><Button kind="primary" icon={Boxes} onClick={()=>toggle(true)}>查看历史配方</Button>{modal}</>
 return <Section title="历史配方" action={<button className="link" type="button" onClick={()=>toggle(true)}>对照草稿 <ChevronRight size={14}/></button>}>
  <button className="recipeLine" type="button" onClick={()=>toggle(true)}>
   <span>{[row.controller,row.memory].filter(Boolean).join('　/　')||row.name}</span>
   <small>{[row.mediumMark||row.powerMark,row.grade||row.batch||row.sku].filter(Boolean).join('　·　')}</small>
  </button>{modal}
 </Section>
}
