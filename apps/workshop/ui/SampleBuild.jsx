import { $t, msgText } from '@partscope/i18n'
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
 return <Modal title={msgText('workshop.assemblyRecipe')} className="psRecipe" onClose={close} footer={<>
  <Button icon={local?Radio:Box} disabled={disabled} onClick={()=>generate(false)}>{(local?msgText('workshop.generateRealTimePreview'):msgText('workshop.buildDraft'))}</Button>
  {state?.writable&&<Button kind="primary" disabled={disabled||state.current} icon={FileCheck2} onClick={()=>generate(true)}>{msgText('workshop.checkInStudio')}</Button>}
 </>}>
  <div className="recipeName"><div><span>{$t(row.manufacturer)}　/　{$t(row.form||row.category.toUpperCase())}</span>
   <h2>{$t(row.name)}</h2><small>{$t([row.sku,row.batch].filter(Boolean).join('　·　'))}</small></div>
   <WorkPhoto project={doc}/></div>
  {err&&<Note type="warn">{$t(err)}</Note>}
  {!info&&!err&&<Spinner>{msgText('workshop.verifyRevisionsAndAssemblyRecords')}</Spinner>}
  {info&&<>
   <div className="recipeStates"><Pill>{$t(info.grade)}</Pill><span>r{$t(state.rev)}</span><code title={$t(info.revision)}>{$t(info.revision.slice(0,10))}</code>
   {state.current&&<Pill type="ok">{msgText('workshop.consistentWithRecipe')}</Pill>}</div>
   <div className="recipeColumns">
    {[[row.category==='gpu'?'核心':'主控',[row.controller,row.controllerMark].filter(Boolean).join(' · ')],
      [row.category==='ssd'?'存储介质':row.category==='gpu'?'显存':'颗粒',row.memory],
      ['颗粒丝印',row.mediumMark],['缓存',[row.cache,row.cacheMark].filter(Boolean).join(' · ')],
      ['电源管理',[row.power,row.powerMark].filter(Boolean).join(' · ')],['封装数量',row.packages&&row.packages+' 颗'],['Rank',row.rank],
      ['第二主控',row.extra?.controller],['第二介质',row.extra&&row.extra.medium+' · '+row.extra.capacity],
      ['轴承',row.bearing],['叶片',row.blades],['外形尺寸',row.dimensions?.length&&row.dimensions.join(' × ')+' mm'],
      ['检入实体',state.parts&&nfmt(state.parts)],['几何实例',fit&&nfmt(fit.instances)],['孔位量规',fit?.holes&&fit.holes+' 处 · '+(fit.inserts?fit.inserts+' 处同轴配合':'通道畅通')],['静态相交复核',fit&&nfmt(fit.candidates)+' 对 · '+fit.unresolved+' 对未排除']].map(([k,v])=>v?<KeyVal k={k} key={k}>{$t(String(v))}</KeyVal>:null)}
   </div>
   {packs.length>0&&act&&<div className="chipLists"><h3>{msgText('workshop.byPackagePlacement')}</h3>{packs.map(parts=>{
    const p=parts[0]
    return <div key={p.id}><div><strong>{$t(p.name.replace(/( · | )\d+$/,''))}</strong><small>{$t(p.marking||'丝印未确认')} · {(p.side==='back'?msgText('builder.back'):(p.side==='front'?msgText('atlas.front'):msgText('fit.doubleSided')))}</small></div>
     <div>{parts.map((item,i)=><button type="button" key={item.id} title={$t(item.name+' · '+item.id)} aria-label={msgText('phrases.locate', item.id)} onClick={()=>{close();act('focus',item.id)}}>{parts.length===1?<Focus size={15}/>:i+1}</button>)}</div></div>
   })}</div>}
   {local&&info.related?.length>0&&<details className="recipeRefs"><summary>{msgText('shell.compareComponents')}　{info.related.length} {msgText('builder.groups')}</summary>
    {info.related.map(q=><a key={q.link} href={q.link} onClick={close}>{$t(q.matches.map(m=>m.label).join(' · '))}　{$t(q.matches[0].value)}<ArrowUpRight size={13}/><small>{$t(q.summary)}</small></a>)}
   </details>}
   <p>{$t(info.note||info.basis)}</p>
   <details className="recipeRefs"><summary>{msgText('workshop.evidenceBasis')}　{info.sources.length}</summary>
    {info.sources.map(s=><a href={s.url} target="_blank" rel="noreferrer" key={s.url}>{$t(s.title)}<ArrowUpRight size={13}/>{s.note&&<small>{$t(s.note)}</small>}</a>)}
   </details>
   {state.reason&&<Note type="warn">{$t(state.reason)}</Note>}
   {snap.rev!==state.rev&&<Note type="warn">{msgText('workshop.theProjectHasBeenUpdatedInAnother')}</Note>}
   <p className="dim">{msgText('workshop.historicalRecipesAreForReferenceOnlyAnd')}</p>
  </>}
 </Modal>
}
export function SampleBuild({act,empty=false}){
 const {doc,base}=useDesk()
 const [show,toggle]=useState(false)
 const row=base.samples?.find(p=>p.id===doc.id&&p.category===doc.category)
 if(!row)return null
 const modal=show&&<Sheet row={row} act={act} close={()=>toggle(false)}/>
 if(empty)return <><Button kind="primary" icon={Boxes} onClick={()=>toggle(true)}>{msgText('workshop.viewHistoricalRecipes')}</Button>{$t(modal)}</>
 return <Section title={msgText('workshop.historicalRecipes')} action={<button className="link" type="button" onClick={()=>toggle(true)}>{msgText('workshop.compareDraft')} <ChevronRight size={14}/></button>}>
  <button className="recipeLine" type="button" onClick={()=>toggle(true)}>
   <span>{$t([row.controller,row.memory].filter(Boolean).join('　/　')||row.name)}</span>
   <small>{$t([row.mediumMark||row.powerMark,row.grade||row.batch||row.sku].filter(Boolean).join('　·　'))}</small>
  </button>{$t(modal)}
 </Section>
}
