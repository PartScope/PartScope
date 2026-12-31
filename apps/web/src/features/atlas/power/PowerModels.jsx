import { $t, msgText } from '@partscope/i18n'
import {modelJSON} from '@partscope/renderer/remote'
import React, {useEffect, useMemo, useState, useSyncExternalStore} from 'react'
import products,{whenCatalogChanges} from '../../../platform/data.ts'
import {ChevronRight} from 'lucide-react'

// Only read the wiring description on explicit comparison. Do not mount
// another WebGL context or download the peer's model, drawing or photos.
export function usePowerModels(current,visible){
 const revision=useSyncExternalStore(whenCatalogChanges,()=>products.filter(p=>p.type===6).map(p=>p.id+'@'+p._bundle?.version).join('|'))
 const choices=useMemo(()=>products.filter(p=>p.type===6&&p.id!==current.id&&(p.power||p.viewerUrl)),[current,revision])
 const [matches,setMatches]=useState({})
 const [retry,again]=useState(0)
 useEffect(()=>{
   if(!visible)return
   const controller=new AbortController()
   const {signal}=controller
   const jobs=choices.filter(p=>!p.power&&!(matches[p.id]?.power&&matches[p.id].url===p.viewerUrl))
   async function next(){
     while(jobs.length&&!signal.aborted){
       const p=jobs.shift()
       try{
         const {power,data}=await modelJSON(p.viewerUrl,signal)
         if(data?.id!==p.id||!power?.nodes?.length||!Array.isArray(power.links))throw Error('缺少功率路径')
         if(!signal.aborted)setMatches(prev=>({...prev,[p.id]:{power,url:p.viewerUrl}}))
       }catch(error){
         if(!signal.aborted)setMatches(prev=>({...prev,[p.id]:{error:error.message,url:p.viewerUrl}}))
       }
     }
   }
   for(let i=0,n=Math.min(jobs.length,2);i<n;i++)void next()
   return ()=>controller.abort()
 },[visible,choices,retry])
 return {options:[current,...choices.map(p=>({...p,...(matches[p.id]?.url===p.viewerUrl?matches[p.id]:{})}))],
   reload:()=>{setMatches(prev=>Object.fromEntries(Object.entries(prev).filter(([,p])=>p.power)));again(v=>v+1)}}
}

const columns=[['rectify','整流'],['pfc','功率因数校正'],['llc','主变换'],['low','低压输出']]
export function PowerModels({models,current,active,part,onChange}){
 const {options,reload}=models
 return <div className="powerModels">
   <div className="modelHead"><span>{msgText('atlas.compareStage')}</span>{columns.map(([id,title])=><span key={id}>{$t(title)}</span>)}</div>
   {options.map(p=>{
     const nodes=p.power?.nodes||[],selected=active===p.id
     const available=!!nodes.length
     const combined=available&&!nodes.some(n=>n.id==='rectify')&&p.power.links.some(l=>l.from==='filter'&&l.to==='pfc')
     return <div className="modelLine" key={p.id} data-model={p.id} data-active={selected}>
       <button type="button" aria-pressed={selected} onClick={()=>onChange(p.id,part)} disabled={!available} title={$t(p.brand)+' '+$t(p.name)}>
         <span><b>{$t(p.name)}</b><small>{$t(p.brand)}{(current.id===p.id?' '+msgText('atlas.thisModel2'):$t(''))}</small></span>
         <ChevronRight/>
       </button>
       {available?columns.map(([id,title])=>{
         if(combined&&id==='rectify')return null
         const cell=nodes.find(n=>n.id===id)
         return <button type="button" key={id} data-col={id} className={id==='pfc'&&combined?'combined':''}
           aria-label={[$t(p.name),$t(title),$t(cell?.label||'未提供')].join(' · ')}
           aria-pressed={selected&&part===id} onClick={()=>onChange(p.id,id)} disabled={!cell}>
           {$t(cell?.label||'—')}
         </button>
       }):<div className="modelPending" role="status">{(p.error?$t(<><span>{msgText('atlas.architectureDataUnavailable')}</span><button onClick={reload}>{msgText('shell.retry')}</button></>):msgText('atlas.loadingArchitecture'))}</div>}
     </div>
   })}
 </div>
}
