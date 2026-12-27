import { $t } from '@partscope/i18n'
import React,{useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Columns2,ChevronLeft,ChevronRight,X,ZoomIn,ZoomOut,ArrowUpRight} from 'lucide-react'
import './print-review.css'

const size=([w,h],flipped)=>(flipped?[h,w]:[w,h]).join(' × ')

function Loupe({id,hash,s}){
 const [cut,split]=useState(Math.max(...s.from)<80?17:37),[zoom,magnify]=useState(false),[failed,broken]=useState(false)
 const pane=useRef(),raw=useRef(),display=useRef(),proof=useRef()
 const resin=s.material==='mould'&&s.width&&s.height&&s.stock
 const [shaded,shade]=useState(true),[angle,rotate]=useState(349),[ok,ready]=useState(false),[fallback,fallbackToPrint]=useState(false)
 useEffect(()=>{
  if(!resin)return
  let stopped=false
  const element=raw.current
  Promise.all([import('./proof-material.js'),element.decode()]).then(([m])=>{
   if(stopped)return
   const rig=m.materialProof(display.current,element,s)
   if(!rig){fallbackToPrint(true);return}
   proof.current=rig
   ready(true)
  }).catch(()=>{if(!stopped)fallbackToPrint(true)})
  return ()=>{stopped=true;proof.current?.release();proof.current=null}
 },[s,resin])
 useEffect(()=>{if(ok)proof.current?.update(angle+s.orientation)},[angle,ok,s.orientation])
 const flip=s.orientation%180===90
 const [w,h]=s.to,ratio=flip?h/w:w/h
 const url='/api/factory/'+id+'/sheet?hash='+hash+'&index='+s.index+'&face='
 const reset=()=>{pane.current.style.removeProperty('--ox');pane.current.style.removeProperty('--oy')}
 const follow=e=>{
  if(!zoom||!pane.current)return
  const {x,y,width,height}=pane.current.getBoundingClientRect()
  const coord=v=>Math.max(0,Math.min(100,v*100))+'%'
  pane.current.style.setProperty('--ox',coord((e.clientX-x)/width))
  pane.current.style.setProperty('--oy',coord((e.clientY-y)/height))
 }
 const presentation={width:flip?100/ratio+'%':'100%',height:flip?ratio*100+'%':'100%',transform:'translate(-50%,-50%) rotate('+s.orientation+'deg) scale('+(zoom?2:1)+') scaleX('+(s.mirrorX?-1:1)+')'}
 const label=side=><button type="button" aria-pressed={cut===(side?0:100)} onClick={()=>split(cut===(side?0:100)?50:(side?0:100))}>
   {$t(side?resin&&shaded&&ok?'材质预览':'重绘':'原始')} <b>{$t(size(side?s.to:s.from,flip))}</b>
 </button>
 return <>
   <div className="proof-compare">{$t(label(false))}<button type="button" aria-label={$t(zoom?'恢复原图大小':'两倍放大')} aria-pressed={zoom} onClick={()=>{reset();magnify(!zoom)}}>{zoom?<ZoomOut/>:<ZoomIn/>} 2×</button>{$t(label(true))}</div>
   <div className="proof-canvas" data-zoom={zoom} onPointerMove={follow} ref={pane} style={{'--cut':cut+'%','--ratio':ratio}}>
    {failed?<p role="alert">{$t("这份工单已更新，请刷新后再查看。")}</p>:<>
    {['after','before'].map(face=><div key={face} className={'proof-photo '+face}>
      <img ref={face==='after'?raw:null} data-swap={flip?'':undefined} src={s.facesByUrl?.[face]||url+face} alt={$t((face==='after'?'重绘':'原始')+s.name)} draggable={false} onError={()=>broken(true)}
       style={presentation}/>
      {face==='after'&&resin&&<canvas ref={display} style={presentation} role="img" aria-label={$t("环氧塑封材质光照预览")} data-swap={flip?'':undefined} data-ready={ok} hidden={!shaded||!ok}/>}
    </div>)}
    <i className="proof-cut"><Columns2/></i>
    <input aria-label={$t("原始贴图占比")} type="range" min="0" max="100" value={cut} onChange={e=>split(+e.target.value)}/>
    </>}
   </div>
   {resin&&(fallback?<p>{$t("当前设备无法加载材质光照，显示纯色字层。")}</p>:<div className="proof-light">
    <div role="group" aria-label={$t("对照方式")}>
     <button type="button" aria-pressed={shaded} disabled={!ok} onClick={()=>shade(true)}>{$t("环氧塑封")}</button>
     <button type="button" aria-pressed={!shaded} onClick={()=>shade(false)}>{$t("纯色字层")}</button>
    </div>
    <label><span>{$t("光向")}</span><input type="range" min="0" max="360" step="1" aria-label={$t("塑封光向")} value={angle} disabled={!shaded||!ok} onChange={e=>rotate(+e.target.value)}/><output>{$t(angle)}°</output></label>
   </div>)}
  </>
}
function Sheet({assembly,sheets,close}){
 const [i,set]=useState(0)
 const s=sheets[i],d=useRef()
 useEffect(()=>{const ref=d.current;ref.showModal();return()=>ref.close()},[])
 const previous=()=>set((i+sheets.length-1)%sheets.length)
 const next=()=>set((i+1)%sheets.length)
 return createPortal(<dialog ref={d} className="proof-sheet" aria-label={$t("丝印对照")} onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();close()}}}
 onClick={e=>{if(e.target===d.current)close()}}>
  <section>
   <header><div><small>{$t("丝印对照")}</small><h2>{$t(s.name)}</h2></div>
    {sheets.length>1&&<nav><button type="button" onClick={previous} aria-label={$t("上一张丝印")}><ChevronLeft/></button><span>{i+1} / {sheets.length}</span><button type="button" onClick={next} aria-label={$t("下一张丝印")}><ChevronRight/></button></nav>}
    <button type="button" onClick={close} aria-label={$t("关闭丝印对照")}><X/></button>
   </header>
   <Loupe key={s.index} s={s} id={assembly.id} hash={assembly.print.model}/>
   <footer>
    <strong>{$t(s.lines?'字体重排 '+s.lines+' 行':s.bare?'未辨认出丝印':'图案重绘')}{$t(s.material&&' · '+(s.material==='lid'?'金属顶盖':'环氧塑封')+'，顶面与侧壁材质连续')}</strong>
    <p>{$t(s.reason)}</p>{s.refs.length>0&&<p>{$t(s.refs[0].use)}</p>}
    {(s.original||s.refs.length>0)&&<div className="proof-links">{s.original&&<a href={s.original} target="_blank" rel="noreferrer">{$t("工单原始资料")} <ArrowUpRight/></a>}{s.refs.map(({url,use},j)=><a href={url} key={url+j} target="_blank" rel="noreferrer" title={$t(use)}>{$t(new URL(url).hostname.replace(/^www\./,''))} <ArrowUpRight/></a>)}</div>}
   </footer>
  </section>
 </dialog>,document.body)
}
export function PrintReview({assembly,area}){
 const [open,toggle]=useState(false)
 const sheets=assembly.print.sheets?.filter(s=>s.areas.includes(area))||[]
 if(!sheets.length)return null
 return <>
  <button className="microInline proof-open" type="button" onClick={()=>toggle(true)}><Columns2/>{$t("丝印对照")}</button>
  {open&&<Sheet assembly={assembly} sheets={sheets} close={()=>toggle(false)}/>}
 </>
}
