import { $t } from '@partscope/i18n'
import React,{useState,useRef,useEffect} from 'react'
import {X,Search,HardDrive,MemoryStick,ChevronRight,Check,Plus,Columns2,FlipHorizontal2,Scan,Layers3,ArrowUpRight,Grid2x2,ChevronDown,ChevronLeft} from 'lucide-react'
import {atMark} from '@partscope/renderer/chip-sites'
import {pairPath} from '@partscope/renderer/recipes/relations'
import {paired,pairs,searchParts,chipMatrix,featureIndex} from './silicon-index.js'

const roleLabel=(x,code,back=false)=>{
 const i=featureIndex(x,code,back)
 return i==null?'':x.product.parts[i][0]
}
const tone=(x,n)=>{
 if(n===-1)return 'hole'
 if(n<0)return n===-3?'vacant':'other'
 if(n===1)return 'media'
 if(n===9)return 'xpoint'
 if(x.product.module)return n===x.product.targets.spd?'spd':n===x.product.targets.ckd?'clock':'ctl'
 return n===3||n===8?'ctl':'dram'
}
export function ChipDrawing({item,launch,asset,highlight='',onHighlight}){
 const {layout,product:p}=item
 const [hover,setHover]=useState(0)
 const [reverse,flip]=useState(!!layout?.marks.find(v=>v[0]===item.controller)?.[1])
 if(!layout)return <div className="diePreview guessed">
   <img alt="" src={asset(p)}/><small>{$t("内部位置未核实")}</small>
 </div>
 const [left,top,w,h]=layout.view.split(' ').map(Number)
 const canFlip=layout.marks.some(([n,b])=>n>=0&&!!b!==reverse)
 const shown=layout.marks.filter(([n,b])=>n===-1||!!b===reverse)
 return <div className="diePreview">
  <div className="drawTools">
   <small>{$t(hover?hover:(reverse?'PCB 背面':'PCB 正面')+(p.module?.approx?' · 推定':''))}</small>
   {canFlip&&<button type="button" onClick={()=>{setHover(0);onHighlight?.('');flip(!reverse)}} aria-label={$t(reverse?'查看正面布局':'查看背面布局')} title={$t(reverse?'查看正面布局':'查看背面布局')}><FlipHorizontal2/></button>}
  </div>
  <svg className="dieBoard" viewBox={layout.view} role="group" aria-label={$t(item.name+(reverse?' 背面':' 正面')+'封装位置')}>
   <g transform={reverse?'translate('+(left*2+w)+' 0) scale(-1 1)':undefined}>
    <polygon points={layout.bounds}/>
    {shown.map((mark,idx)=>{
     const [n,b,x,y,width,height,angle]=mark
     const pos=featureIndex(item,n,reverse),slot=atMark(p,mark)
     const caption=slot?.name||roleLabel(item,n,reverse)
     const go=()=>launch(p,pos,slot?.n)
     const action=pos==null?{}:{role:'button',tabIndex:0,'aria-label':caption,'data-site':slot?.n,
      onMouseEnter:()=>{setHover(caption);onHighlight?.(tone(item,n))},onMouseLeave:()=>{setHover(0);onHighlight?.('')},onFocus:()=>{setHover(caption);onHighlight?.(tone(item,n))},onBlur:()=>{setHover(0);onHighlight?.('')},onClick:go,
      onKeyDown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();go()}}}
     if(n===-1)return <ellipse className="hole" key={idx} cx={x+width*.5} cy={y+height*.5} rx={width*.45} ry={height*.45}/>
     return <g key={idx} transform={angle?'rotate('+angle+' '+(x+width/2)+' '+(y+height/2)+')':undefined} className={tone(item,n)+(pos!=null?' hit':'')+(hover===caption?' hovering':'')+(highlight&&highlight!==tone(item,n)?' muted':'')+(item.aux&&n!==8&&n!==9?' faded':'')} {...action}>
      <rect x={x} y={y} width={width} height={height} rx={Math.min(.57,width*.09)}/>
      {n>0&&width>=6&&<path d={'M'+(x+1.237)+' '+(y+1.409)+'h'+Math.min(3.281,width*.285)}/>}
      {pos!=null&&<title>{$t(caption)}</title>}
     </g>
    })}
   </g>
  </svg>
 </div>
}

function Sample({item,launch,asset,pinned,toggle,current}){
 const p=item.product,d=p.drive,m=p.module
 const open=n=>launch(p,n)
 const primary=m?'颗粒':item.aux?'傲腾主控':d.hybrid?'QLC 主控':'主控'
 const secondary=m?m.gen===4?'SPD':'PMIC':item.aux?'加速介质':d.cell==='3D XPoint'?'介质':'闪存'
 const pmic=m?.gen===4?p.targets.spd:p.targets?.power
 const detail=(name,value,n,kind,title)=>d?.inferred?
  <div key={name} className={'atlasDatum '+kind} title={$t(title||value)}><span>{$t(name)}</span> <b>{$t(value)}</b></div>:
  n>=0&&p.parts[n]&&<button key={name} className={'atlasDatum '+kind} onClick={()=>open(n)} title={$t(title||value)} data-to={n}>
  <span>{$t(name)}</span><b>{$t(value)}</b><ChevronRight/></button>
 const variant=p.variant?' · '+p.variant:''
 return <article className={'atlasSample'+(current?' shown':'')} data-sample={item.uid}>
  <header>
   <button className="atlasProduct" onClick={()=>open(-1)} title={$t('查看 '+item.name)}>
    <small>{$t(p.cn)}　{$t(p.form||p.generation)}　·　{$t(p.grade)}</small>
    <b>{$t(p.name)}{$t(variant)}</b>
   </button>
   <button className="atlasPin" aria-label={$t((pinned?'移出对比 ':'加入对比 ')+item.name)} title={$t(pinned?'移出对比':'加入对比')} aria-pressed={pinned} onClick={()=>toggle(p.id)}>{pinned?<Check/>:<Plus/>}</button>
  </header>
  <div className="atlasPair">
   <ChipDrawing {...{item,launch,asset}}/>
   <div className="atlasDetails">
    {$t(detail(primary,item.primary,m?1:item.controller,m?'media':'ctl',item.primaryCode||''))}
    {$t(m?detail(secondary,m.gen===4?'SPD EEPROM':p.specs[1]?.[1].find(([n])=>n==='电源管理')?.[1]||item.other,pmic,m.gen===4?'spd':'ctl')
      :detail(secondary,item.medium,item.chip,item.aux?'xpoint':'media',item.other))}
    {$t(m?.ckd?detail('时钟',m.ckdCode||'CKD · '+p.cell,p.targets.ckd,'clock'):m?detail('组织',p.cell+' · '+p.rank,p.targets.rear>=0?p.targets.rear:1,'media')
      :!item.aux&&d.cache?detail('缓存',d.cache,d.empty?3:4,'dram'):!item.aux&&d.dramless?d.vacancies?detail('预留',d.vacancies+' 大 · '+d.otherSites+' 小',4,'vacant'):detail('缓存','无独立 DRAM',4,'dram'):null)}
    {$t(item.aux&&detail('链路','PCIe 3.0 ×2',p.targets.buses,'dram'))}
   </div>
  </div>
  <footer>
   <div className="atlasCodes">
    <span>{$t(m?item.primaryCode:item.aux?'32 GB':d.flashMark||d.ctrlMark||d.sample)}</span>
    {d?.channels&&!item.aux&&<small>{$t(d.channels)} {$t("通道")}</small>}
    {item.count>0&&<small>{$t(d?.visiblePackages?'可见 ':'')}{$t(item.count)} {$t("颗")}</small>}
   </div>
   {d?.inferred?<button className="atlasJump" onClick={()=>open(-1)}><Scan/>{$t("查看外观")}</button>:
    d?.dies&&!item.aux?<button className="atlasJump" onClick={()=>open(p.stack)}><Layers3/>{$t(d.dies)} {$t("片堆叠")}</button>:
    <button className="atlasJump" onClick={()=>open(item.chip)}><Scan/>{$t(item.aux?'介质特写':'颗粒特写')}</button>}
  </footer>
 </article>
}

const words=x=>x==='DDR4 无板载 PMIC'?'DDR4\n无 PMIC':x==='SK hynix'?'SK\nhynix':x==='Kioxia / WD'?'Kioxia\n/ WD':x
function PairGrid({matrix,focus,pick,ram}){
 const {rows,cols,slice}=matrix,[row,col]=focus
 const pane=useRef()
 const [edges,update]=useState({l:false,r:false})
 useEffect(()=>{
  const el=pane.current
  function observed(){
   const l=el.scrollLeft>3,r=el.scrollLeft+el.clientWidth<el.scrollWidth-3
   update(old=>l===old.l&&r===old.r?old:{l,r})
  }
  observed()
  const bounds=new ResizeObserver(observed)
  bounds.observe(el);el.addEventListener('scroll',observed,{passive:true})
  return ()=>{bounds.disconnect();el.removeEventListener('scroll',observed)}
 },[cols.length,rows.length,ram])
 const slide=dir=>pane.current.scrollBy({left:dir*Math.max(75,pane.current.clientWidth-(ram?124:100)),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
 const show=(a,b)=>a&&b?a+' × '+b:a||b||'全部组合'
 return <><div className="crossScroll" ref={pane}>
  <div className={'crossGrid'+(ram?' ramCross':'')} style={{'--cols':cols.length}} aria-label={$t(ram?'内存颗粒与 PMIC 交叉表':'主控厂商与存储介质来源交叉表')}>
   <button className="crossOrigin" onClick={()=>pick('','')} aria-pressed={!row&&!col}>{$t("全部组合")}</button>
   {cols.map(v=><button key={v} className="axisCol" title={$t(v)} aria-pressed={col===v} onClick={()=>pick('',col===v&&!row?'':v)}>{$t(words(v))}</button>)}
   {rows.map(r=><React.Fragment key={r}>
     <button className="axisRow" aria-pressed={row===r} title={$t(r)} onClick={()=>pick(row===r&&!col?'':r,'')}>
     {$t(ram?<span>{$t(r.split(' · ')[0])}<small>{$t(r.split(' · ').slice(1).join(' · '))}</small></span>:r)}</button>
     {cols.map(c=>{
      const items=slice(r,c)
      const active=(!row||r===row)&&(!col||c===col)
      const lit=!!row&&!!col&&r===row&&c===col
      if(!items.length)return <span key={c} className={'crossEmpty'+(active?' guideOn':'')} aria-hidden="true"/>
      const est=items.every(x=>x.scope==='外观'),mixed=!est&&items.some(x=>x.scope==='外观')
      const label=show(r,c)+'，'+items.length+' 组'
      return <button key={c} className={'crossCell'+(active?'':' quiet')+(est?' estimated':mixed?' mixed':'')} data-count={items.length} data-pair={r+'|'+c}
       onClick={()=>pick(lit?'':r,lit?'':c)} title={$t(label)} aria-label={$t(label)} aria-pressed={lit}>{items.length}</button>
     })}
   </React.Fragment>)}
  </div>
 </div>
 {(edges.l||edges.r)&&<div className="crossPan">
   <button disabled={!edges.l} aria-label={$t("上一组列")} onClick={()=>slide(-1)}><ChevronLeft/></button>
   <span>{$t("横向浏览")}{$t(ram?'供电记录':'颗粒来源')}</span>
   <button disabled={!edges.r} aria-label={$t("下一组列")} onClick={()=>slide(1)}><ChevronRight/></button>
 </div>}
 </>
}

export default function SiliconAtlas({p,select,asset,compare,setModal,changeCompare,error}){
 const [type,chooseType]=useState(p.module?3:4)
 const [term,setTerm]=useState('')
 const [scope,chooseScope]=useState('all')
 const [focus,filter]=useState(['',''])
 const [open,setOpen]=useState(true)
 const list=useRef()
 const ram=type===3
 const entries=searchParts(type,term,scope)
 const matrix=chipMatrix(entries)
 const rows=matrix.slice(...focus)
 const ordered=rows.slice().sort((a,b)=>+(b.product.id===p.id)-+(a.product.id===p.id))
 const ids=[...new Set(ordered.map(x=>x.product.id))]
 const launch=(item,index,n)=>select(item,term||focus.some(Boolean)||scope!=='all'?ids:null,index,n)
 const reset=(s='all',q='')=>{filter(['','']);chooseScope(s);setTerm(q)}
 const go=(a,b)=>{filter([a,b]);if(innerWidth<935)setOpen(false)}
 useEffect(()=>{list.current?.scrollTo(0,0)},[focus,term,type,scope])
 const suggested=ordered.flatMap(x=>paired(x.product)).at(0)||pairs.find(e=>e.a.type===type)
 const label=focus.filter(Boolean).join(' × ')||'全部组合'
 return <>
 <div className="atlasToolbar">
  <div className="atlasModes">{[[4,HardDrive,'固态硬盘'],[3,MemoryStick,'内存']].map(([i,Icon,text])=><button key={i} aria-pressed={type===i} onClick={()=>{reset();chooseType(i);setOpen(true)}}><Icon/>{$t(text)}</button>)}</div>
  <div className="atlasSearch"><Search/><input type="search" aria-label={$t("搜索用料")} value={term} onChange={e=>reset(scope,e.target.value)} placeholder={$t(ram?'颗粒型号、PMIC、裸片版本':'主控、闪存丝印、产品型号')}/></div>
  <select value={scope} onChange={e=>reset(e.target.value,term)} aria-label={$t("样品范围")}>
   <option value="all">{$t("全部样品")}</option>
   {!ram&&<option value="direct">{$t("有裸板照片")}</option>}
   {ram?<><option value="ddr4">DDR4</option><option value="ddr5">DDR5</option><option value="ckd">{$t("带 CKD 的 CUDIMM")}</option></>:<><option value="alternate">{$t("同型号换料")}</option><option value="hybrid">{$t("双主控")}</option></>}
  </select>
 </div>
 {entries.length?<div className="atlasSplit">
  <section className={'atlasChart'+(open?' expanded':'')}>
   <div className="atlasAxes">
    <h3>{$t(ram?'颗粒与板载供电':'主控与存储介质')}</h3>
    <small>{matrix.rows.length} {$t(ram?'种裸片与密度':'家主控厂商')}　×　{matrix.cols.length} {$t(ram?'种供电记录':'种颗粒来源')}</small>
    <button className="atlasCollapse" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Grid2x2/>{$t(open?'收起':'展开')}{$t("图表")}<ChevronDown/></button>
   </div>
   <PairGrid matrix={matrix} focus={focus} pick={go} ram={ram}/>
   <div className="crossLegend">
    <small><i/>{$t("有记录")}</small>
    {entries.some(x=>x.scope==='外观')&&<small><i className="estimated"/>{$t("含仅展示外观的样品")}</small>}
    <small>{$t("·　暂无样品")}</small>
   </div>
   <p>{$t(ram?'按行查看颗粒来源、版本与单颗密度，按列查看板载供电。DDR4 不使用板载 PMIC。':'行选主控厂商，列选颗粒来源。点击数字查看样品。双主控盘按两组用料收录。')}</p>
  </section>
  <section className="atlasSide">
   <div className="atlasScope" aria-live="polite">
    <h3>{$t(label)}</h3><small>{ids.length} {$t("款 ·")} {ordered.length} {$t("组")}</small>
    {focus.some(Boolean)&&<button aria-label={$t("清除组合")} onClick={()=>filter(['',''])}><X/></button>}
   </div>
   <div className="atlasList" ref={list}>
    {ordered.map(info=><Sample key={info.uid} item={info} pinned={compare.includes(info.product.id)} current={info.product.id===p.id} {...{launch,asset}} toggle={changeCompare}/>)}
   </div>
  </section>
 </div>:<div className="atlasZero"><Scan/><b>{$t("没有匹配的样品")}</b><button onClick={()=>reset()}>{$t("清空筛选")}</button></div>}
 <footer className="atlasFooter">
  <span role="status">{$t(error||'点击器件或规格打开 3D 特写')}</span>
  {suggested&&<a className="pairOpen" href={pairPath(suggested.a,suggested.b)}><Layers3/>{$t("用料对照")}</a>}
  <button className="link" onClick={()=>setModal('compare')}><Columns2/>{$t("对比台")} {compare.length}/4<ArrowUpRight/></button>
 </footer>
 </>
}
