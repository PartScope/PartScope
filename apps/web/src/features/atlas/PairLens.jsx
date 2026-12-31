import { $t, msgText } from '@partscope/i18n'
import React,{useState,useEffect,useRef} from 'react'
import {Grid2x2,Check,ArrowUpRight,ExternalLink,Link,ArrowLeftRight,ChevronRight,Search} from 'lucide-react'
import {pairs,samples} from './silicon-index.js'
import {pairPath,findRelation,pmicOf,sampleName,pairSummary} from '@partscope/renderer/recipes/relations'
import {ChipDrawing} from './SiliconAtlas.jsx'
import {match} from '../../platform/data.ts'

function properties(p){
 const d=p.drive,m=p.module
 const cell=(label,value,index,color='')=>[label,{value,index,color}]
 if(!d&&!m)return new Map(p.specs.flatMap(([,rows])=>rows.map(([label,value,index])=>cell(label,value,index))))
 const packageCount=(a,b)=>a+' 正 / '+b+' 背'
 const lines=m?[
  cell('颗粒型号',m.ic||m.mark,1,'media'),
  cell('封装标记',m.packMark,1,'media'),
  cell('SPD 厂商读数',m.memoryId,p.targets.spd,'media'),
  cell('颗粒版本',p.memory+' '+p.die,1,'media'),
  cell('单颗密度',p.cell,1,'media'),
  cell('封装数量',m.count+' 颗 · '+packageCount(m.count/m.ranks,m.count-m.count/m.ranks),p.targets.rear>=0?p.targets.rear:1,'media'),
  cell('组织',p.rank,1,'media'),
  cell('供电',m.gen===4?'DDR4 无板载 PMIC':pmicOf(p),m.gen===4?undefined:p.targets.power,'ctl'),
  cell('供电丝印',m.powerMark,p.targets.power,'ctl'),
  cell('SPD Hub',m.hub,p.targets.spd,'ctl'),
  cell('时钟驱动',m.ckd?(m.ckdCode||'带 CKD'):'无 CKD',m.ckd?p.targets.ckd:undefined,'clock'),
  cell('传输率',m.rate.toLocaleString('en-US')+' MT/s',0),
  cell('时序',m.cl?String(m.cl):null,0),
  cell('单条容量',p.capacity,0),
  cell('单条型号',m.unit,0),
  cell('型号',m.sku,0)
 ]:[
  cell('主控',p.ctl,3,'ctl'),cell('主控丝印',d.ctrlMark,3,'ctl'),
  cell('通道数',d.channels&&d.channels+' 通道',3,'ctl'),
  cell('介质',p.flash,1,'media'),
  cell('颗粒丝印',d.flashMark,1,'media'),
  cell('封装厂',d.packager,1,'media'),
  cell('封装数量',d.faces?d.packages+' 颗 · '+packageCount(...d.faces):d.visiblePackages?'单侧可见 '+d.visiblePackages+' 颗':null,p.rear>=0?p.rear:1,'media'),
  cell('单颗容量',d.mediumGb?d.mediumGb+' Gb':d.dies&&d.bits?d.dies*d.bits+' Gb':null,1,'media'),
  cell('单颗堆叠',d.dies&&d.dies+' 片'+(p.density?' × '+p.density:''),p.stack,'media'),
  cell('阵列结构',d.decks?d.decks+' 层 PCM / OTS':null,p.deck,'media'),
  cell('预留焊位',d.vacancies?d.vacancies+' 大 · '+d.otherSites+' 小':d.empty?d.empty+' 组':null,4,'vacant'),
  cell('缓存',d.dramless?'无独立 DRAM':d.cache,d.dramless?undefined:d.hmb?3:4,'dram'),
  cell('缓存丝印',d.cacheMark,4,'dram'),
  cell('外形',p.form,2),cell('总线',p.bus,2),cell('容量',p.capacity,0),
  cell('版本',p.variant,0),cell('零售型号',d.sku,0)
 ]
 return new Map(lines)
}

const dataFor=(a,b)=>{
 const left=properties(a),right=properties(b)
 return Array.from(new Set([...left.keys(),...right.keys()]),label=>({label,l:left.get(label)||{},r:right.get(label)||{}}))
  .filter(x=>x.l.value||x.r.value)
  .map(x=>({...x,diff:x.l.value!==x.r.value,
   unknown:!x.l.value||!x.r.value||/未核|待核|未知/.test(x.l.value+' '+x.r.value)}))
}
const factsText=q=>q.facts.map(f=>f.value).join(' · ')
const groupName=q=>q.facts.map(f=>f.label).join(' · ')
const otherName=(a,b)=>a.name===b.name?[a.name,a.variant+' / '+b.variant]:[a.name,b.name]
const mediaTitle=p=>p.module?'DRAM 颗粒':!p.drive||p.drive.cell==='3D XPoint'?'存储介质':'NAND 颗粒'
function PairPanel({pair,select,asset}){
 const [highlight,mark]=useState(''),[diff,changes]=useState(false)
 const {a,b,facts}=pair,[first]=facts
 const open=(p,i,n)=>select(p,[a.id,b.id],i,n)
 const list=dataFor(a,b)
 const base=useRef()
 useEffect(()=>{base.current?.scrollTo(0,0);mark('')},[a,b])
 const item=p=>samples.find(x=>x.product===p&&!x.aux)
 const detail=(p,label,v)=>{
  if(!v.value)return <em className="noReading">{msgText('atlas.unverified')}</em>
  const {index,value,color}=v
  if(!Number.isInteger(index)||index<0)return <span>{$t(value)}</span>
  return <button aria-label={$t(p.name+' · '+label+' '+value)} onClick={()=>open(p,index)}
   data-side={p.id} data-to={index} onMouseEnter={()=>mark(color)} onFocus={()=>mark(color)} onBlur={()=>mark('')}>
   <span>{$t(value)}</span><ArrowUpRight/></button>
 }
 return <section className="pairMain" data-left={a.id} data-right={b.id} ref={base}>
  <div className="pairIntro">
   <div><span>{$t(first.label)}</span><h3>{$t(first.value)}</h3></div>
   <p>{$t(pairSummary(pair))}</p>
  </div>
  <div className="boardPair">
   {[a,b].map(p=><section key={p.id} data-board-compare={p.id}>
    <header><button onClick={()=>open(p,-1)} title={$t(sampleName(p))}>
     <small>{$t(p.brand)}　{$t(p.form||p.generation)}　 {$t(p.variant||p.capacity)}</small>
     <b>{$t(p.name)}<ArrowUpRight/></b>
    </button></header>
    {item(p)?<ChipDrawing item={item(p)} launch={open} asset={asset} highlight={highlight} onHighlight={mark}/>:<button type="button" className="pairPreview" onClick={()=>open(p,-1)} aria-label={msgText('phrases.3dDetail', p.name)}><img src={p.cover} alt={$t(p.name)}/></button>}
   </section>)}
  </div>
  <div className="pairTools">
   {item(a)&&item(b)?<div className="keyLayer">{[[a.module?'PMIC':'主控','ctl'],[mediaTitle(a),'media'],[a.module?'SPD / CKD':'缓存',a.module?'spd':'dram']].map(([label,role])=>
     <span key={role} className={role} onMouseEnter={()=>mark(role)} onMouseLeave={()=>mark('')}>{$t(label)}</span>)}</div>:<span>{msgText('atlas.compareVerifiedSpecificationsByModel')}</span>}
   <button aria-pressed={diff} onClick={()=>changes(!diff)}><i>{diff&&<Check/>}</i>{msgText('atlas.hideIdenticalRows')}</button>
  </div>
  <div className="comparePoints">
   {list.filter(x=>!diff||x.diff||x.unknown).map(({label,l,r,diff,unknown})=><div className={'pairLine'+(unknown?' certainUnknown':diff?' changed':' same')} key={label} onMouseLeave={()=>mark('')}>
    <div>{$t(detail(a,label,l))}</div><small>{$t(label)}</small><div>{$t(detail(b,label,r))}</div>
   </div>)}
  </div>
  <div className="pairFootnotes">
   {[a,b].map(p=><div key={p.id}>
    <small>{$t(p.sample)}</small>
    <a target="_blank" rel="noreferrer" href={p.evidence?.[0]?.[1]||p.url}>{$t(p.evidence?.[0]?.[0]||p.brand)}<ExternalLink/></a>
   </div>)}
  </div>
  <p className="pairFine">{msgText('atlas.eachLayoutIsScaledToItsPcb')}</p>
 </section>
}

export function PairLens({p,mate,select,asset,setModal}){
 const pair=findRelation(pairs,p.id,mate)||pairs[0]
 const [query,filter]=useState(''),[copy,show]=useState('')
 const rail=useRef()
 const rows=pairs.filter(q=>!query.trim()||[q.a,q.b].some(v=>match(v,query))||
  (factsText(q)+' '+groupName(q)).toLowerCase().includes(query.toLowerCase().trim()))
 const choices=[4,3].map(t=>[t===4?'固态硬盘':'内存',rows.filter(q=>q.a.type===t)]).filter(([,v])=>v.length)
 useEffect(()=>{
  const el=rail.current?.querySelector('[aria-current="true"]')
  if(el)el.scrollIntoView({block:'nearest',inline:'nearest'})
  show('')
 },[pair.key])
 const share=async()=>{
  try{await navigator.clipboard.writeText(location.href);show('ok')}catch{show(location.href)}
 }
 return <>
  <div className="pairShell">
   <aside className="pairRail">
    <div className="pairQuery"><Search/><input type="search" value={query} onChange={e=>filter(e.target.value)} aria-label={msgText('atlas.findPartsToCompare')} placeholder={msgText('atlas.searchByControllerIcOrModel')}/></div>
    <div className="pairItems" ref={rail}>
     {choices.map(([name,items])=><section key={name}>
      <h3>{$t(name)}<small>{items.length} {msgText('builder.groups')}</small></h3>
      {items.map(q=>{
       const [a,b]=otherName(q.a,q.b)
       return <a href={pairPath(q.a,q.b)} key={q.key} data-pair-link={q.key} aria-current={q.key===pair.key}>
        <span>{$t(groupName(q))}</span><strong>{$t(a)}</strong><em>{$t(b)}</em><ChevronRight/>
       </a>
      })}
     </section>)}
     {!rows.length&&<button onClick={()=>filter('')}>{msgText('atlas.noMatchesClearSearch')}</button>}
    </div>
   </aside>
   <select className="pairChoice" aria-label={msgText('atlas.changeComparison')} value={pair.key} onChange={e=>{
    const q=pairs.find(a=>a.key===e.target.value)
    if(q)location.hash=pairPath(q.a,q.b)
   }}>
    {[4,3].map(t=><optgroup key={t} label={t===4?'固态硬盘':'内存'}>
     {pairs.filter(e=>e.a.type===t).map(q=><option key={q.key} value={q.key}>{$t(q.facts[0].label)} · {$t(otherName(q.a,q.b).join(' / '))}</option>)}
    </optgroup>)}
   </select>
   <PairPanel {...{pair,select,asset}}/>
  </div>
  <footer className="pairBar">
   <button onClick={()=>setModal('atlas')}><Grid2x2/>{msgText('shell.componentMap')}</button>
   {copy&&copy!=='ok'?<input aria-label={msgText('atlas.comparisonLink')} readOnly onFocus={e=>e.target.select()} value={copy}/>:<span>{msgText('atlas.selectAComponentOrSpecToOpen')}</span>}
   <a href={pairPath(pair.b,pair.a)}><ArrowLeftRight/>{msgText('atlas.swapSides')}</a>
   <button onClick={share}>{copy==='ok'?<Check/>:<Link/>}{(copy==='ok'?msgText('atlas.copied'):msgText('atlas.shareComparison'))}</button>
  </footer>
 </>
}
