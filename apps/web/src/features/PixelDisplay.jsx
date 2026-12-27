import { $t } from '@partscope/i18n'
import React,{useCallback,useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import {Eraser,Grid3X3,PanelRight,Pause,Play,Power,RotateCcw,Undo2,X} from 'lucide-react'
import {displaySpec,screenProgram,frameDelay,pixelTime,paintPixels,palette} from '@partscope/renderer/studio/pixel-program'
import './pixel-display.css'

const transient=new Map()
const eventName='partscope-pixel-change'
const read=key=>{
 if(!key)return null
 if(transient.has(key))return transient.get(key)
 try{return localStorage.getItem(key)}catch{return null}
}
function parse(value){
 try{return value?.length<100000?JSON.parse(value):null}catch{return null}
}

// One local preset per case. A shared rig or model archive never contains the
// owner's caption. Drawing does not reload models or rerun the fit solver.
export function usePixelScreen(id,raw){
 const spec=displaySpec(raw)
 const key=spec&&id?'partscope.pixel.v1.'+id:''
 const subscribe=useCallback(callback=>{
   if(!key)return ()=>{}
   const changed=e=>{if(e.type===eventName?e.detail===key:!e.key||e.key===key)callback()}
   window.addEventListener(eventName,changed)
   window.addEventListener('storage',changed)
   return ()=>{window.removeEventListener(eventName,changed);window.removeEventListener('storage',changed)}
 },[key])
 const value=useSyncExternalStore(subscribe,()=>read(key),()=>null)
 return useMemo(()=>{
   if(!key)return null
   const program=screenProgram(spec,parse(value))
   const save=next=>{
     const json=next?JSON.stringify(next):null
     try{
       if(next)localStorage.setItem(key,json)
       else localStorage.removeItem(key)
       transient.delete(key)
     }catch{transient.set(key,json)}
     window.dispatchEvent(new CustomEvent(eventName,{detail:key}))
   }
   const change=patch=>{
     const prev=screenProgram(spec,parse(read(key)))
     save(screenProgram(spec,{...prev,...patch,...(patch.paused&&!prev.paused?{pausedAt:Date.now()}:{})}))
   }
   return {spec,program,change,reset:()=>save(null),stored:!transient.has(key)}
 },[spec,key,value])
}

function PixelGrid({screen,editing,bank,paint,brush}){
 const {spec,program}=screen
 const {columns:w,rows:h}=spec
 const {left,size}=bank||{left:0,size:w}
 const node=useRef(null),pen=useRef(null)
 const [cursor,setCursor]=useState(null)
 useEffect(()=>{
   const canvas=node.current
   const unit=editing?22:10
   canvas.width=unit*size;canvas.height=unit*h
   const ctx=canvas.getContext('2d',{alpha:false})
   if(!ctx)return
   const rgba=new Uint8Array(w*h*4)
   const preset={...program,enabled:true,brightness:100}
   const delay=frameDelay(preset)
   let timer
   const draw=()=>{
     const now=Date.now(),{step,date}=pixelTime(preset,now)
     paintPixels(rgba,spec,preset,step,date)
     ctx.fillStyle='#080e15'
     ctx.fillRect(0,0,canvas.width,canvas.height)
     for(let y=0;y<h;y++){
       for(let x=0;x<size;x++){
         const i=((y*w)+x+left)*4
         ctx.fillStyle=rgba[i]||rgba[i+1]||rgba[i+2]?'rgb('+rgba[i]+' '+rgba[i+1]+' '+rgba[i+2]+')':'#1a2632'
         ctx.beginPath()
         ctx.arc((x+.5)*unit,(y+.5)*unit,unit*.375,0,Math.PI*2)
         ctx.fill()
       }
     }
     if(editing&&cursor){
       ctx.lineWidth=2
       ctx.strokeStyle='#fff'
       ctx.strokeRect(cursor.x*unit+1,cursor.y*unit+1,unit-2,unit-2)
     }
     if(delay&&!document.hidden)timer=setTimeout(draw,Math.max(8,delay-now%delay))
   }
   const restart=()=>{clearTimeout(timer);if(!document.hidden)draw()}
   draw()
   document.addEventListener('visibilitychange',restart)
   return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',restart)}
 },[spec,program,editing,cursor,h,w,left,size])
 function stroke(point,fresh=false){
    const start=pen.current||point
    const count=Math.max(1,Math.abs(point.x-start.x),Math.abs(point.y-start.y))
    const keys=[]
    for(let i=0;i<=count;i++){
      const x=Math.round(start.x+(point.x-start.x)*i/count)
      const y=Math.round(start.y+(point.y-start.y)*i/count)
      keys.push(y*w+x+left)
    }
    paint([...new Set(keys)],brush,fresh)
    pen.current=point
 }
 const offset=(v,n)=>Math.min(n-1,Math.max(0,Math.floor(v*n)))
 const location=e=>{
    const r=node.current.getBoundingClientRect()
    return {x:offset((e.clientX-r.left)/r.width,size),y:offset((e.clientY-r.top)/r.height,h)}
 }
 const start=e=>{
   if(!editing||!e.isPrimary||e.button!==0)return
   e.currentTarget.setPointerCapture(e.pointerId)
   setCursor(null)
   pen.current=null
   stroke(location(e),true)
 }
 const move=e=>{
   if(!editing||!pen.current||!e.isPrimary||!e.currentTarget.hasPointerCapture(e.pointerId))return
   const next=location(e)
   if(next.x!==pen.current.x||next.y!==pen.current.y)stroke(next)
 }
 function key(e){
   if(!editing)return
   const {x=0,y=0}=cursor||{}
   const delta={ArrowRight:[1,0],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowUp:[0,-1]}[e.key]
   if(delta)setCursor({x:Math.min(size-1,Math.max(0,x+delta[0])),y:Math.min(h-1,Math.max(0,y+delta[1]))})
   else if([' ','Enter','Delete','Backspace'].includes(e.key))paint([y*w+x+left],['Delete','Backspace'].includes(e.key)?0:brush,true)
   else return
   e.preventDefault();e.stopPropagation()
 }
 return <canvas className="pxGrid" ref={node} style={{aspectRatio:size+'/'+h,opacity:editing?1:Math.max(.34,program.brightness/100)}}
    data-edit={!!editing} tabIndex={editing?0:undefined} role={editing?'application':'img'}
    aria-label={$t(editing?bank.name+'点阵绘制区，方向键移动，空格上色，删除键擦除':'点阵预览，'+w+' 列 × '+h+' 行')}
    onPointerDown={start} onPointerMove={move} onLostPointerCapture={()=>pen.current=null}
    onFocus={()=>editing&&setCursor({x:0,y:0})} onBlur={()=>setCursor(null)} onKeyDown={key}/>
}

const modes=[['caption','文字'],['clock','时钟'],['wave','波形'],['draw','绘制']]
const names=['橡皮擦','白色','薄荷绿','蓝色','靛蓝','紫色','玫红','橙色','黄色','浅绿']

export function PixelEditor({screen,master=true,close,onDock}){
 const {spec,program:p,change,reset,stored}=screen
 const [side,dock]=useState(false)
 useEffect(()=>{onDock?.()},[side,onDock])
 const [brush,color]=useState(1)
 const [part,focus]=useState(0)
 const undo=useRef([])
 const last=useRef(p.drawing)
 const draw=p.mode==='draw'
 const motions=p.mode==='clock'||p.mode==='wave'||p.mode==='caption'&&p.scroll
 const banks=[]
 let left=0
 for(const panel of spec.panels){
    const n=Math.ceil(panel.columns/32)
    for(let i=0;i<n;i++){
      const size=Math.floor(panel.columns*(i+1)/n)-Math.floor(panel.columns*i/n)
      banks.push({left,size,name:panel.label+(n>1?' '+(i+1):'')})
      left+=size
    }
 }
 const active=banks[part]||banks[0]
 function commit(value,start){
   if(value===last.current)return
   if(start)undo.current=[...undo.current.slice(-19),last.current]
   last.current=value
   change({drawing:value})
 }
 useEffect(()=>{if(last.current!==p.drawing){undo.current=[];last.current=p.drawing}},[p.drawing])
 function paint(indices,index,start){
   const cells=last.current.split('')
   for(const i of indices)cells[i]=String(index)
   commit(cells.join(''),start)
 }
 const header=<><strong><Grid3X3/>{$t("机箱点阵")}</strong>
    {close&&<button className="deskDock" title={$t("切换面板位置")} aria-label={$t("切换面板位置")} aria-pressed={side} onClick={()=>dock(!side)}><PanelRight/></button>}
    <button title={$t("恢复点阵默认设置")} aria-label={$t("恢复点阵默认设置")} onClick={()=>{undo.current=[];reset()}}><RotateCcw/></button>
    <button aria-label={$t("点阵电源")} className="rgb-power" aria-pressed={p.enabled} title={$t(p.enabled?'关闭点阵':'点亮点阵')} onClick={()=>change({enabled:!p.enabled})}><Power/></button>
    {close&&<button title={$t("关闭点阵面板")} aria-label={$t("关闭点阵面板")} onClick={close}><X/></button>}</>
 const body=<div className="pixelEditor">
   <div className="pxReadout">
    <div className="pxMeta"><span>{$t(spec.columns)} × {$t(spec.rows)} · {spec.columns*spec.rows} {$t("颗 LED")}</span>
       <span>{$t(!master?'整机灯光已关':!p.enabled||!p.brightness?'已熄屏':motions&&p.paused?'已暂停':'实时预览')}</span></div>
    <PixelGrid screen={screen}/>
    <div className="pxMarkers">{spec.panels.map(v=><span key={v.id} style={{flex:v.columns}}>{$t(v.label)}</span>)}</div>
   </div>
   <div role="group" aria-label={$t("点阵模式")} className="pxTabs">{modes.map(([id,name])=>
     <button key={id} aria-pressed={p.mode===id} onClick={()=>change({mode:id,paused:false})}>{$t(name)}</button>)}</div>
   {p.mode==='caption'&&spec.panels.map(({id,label,columns},i)=>{
     const length=Array.from(p.labels[i]).reduce((v,ch)=>v+(/^[a-zA-Z0-9 :.!?+/-]$/.test(ch)?6:Math.min(spec.rows,16)+1),-1)
     return <label key={id} className="pxCaption"><span>{$t(label)}</span>
       <input value={p.labels[i]} autoComplete="off" spellCheck="false" placeholder={$t("留空熄灭该面")} aria-label={$t(label+'点阵文字')} onChange={e=>change({labels:p.labels.map((s,j)=>i===j?e.target.value:s)})}/>
       {!p.scroll&&length>columns&&<small>{$t("超过")} {$t(columns)} {$t("列，开启滚动可看全")}</small>}</label>
   })}
   {p.mode==='clock'&&<p>{$t("使用本机时间，侧面显示时分秒，正面显示月日。")}</p>}
   {draw&&<>
     {banks.length>1&&<div role="group" aria-label={$t("绘制位置")} className="pxTabs">{banks.map((v,i)=><button key={v.left} aria-pressed={part===i} onClick={()=>focus(i)}>{$t(v.name)}</button>)}</div>}
     <PixelGrid key={active.left} screen={screen} editing paint={paint} brush={brush} bank={active}/>
   </>}
   <div className="pxDots" role="group" aria-label={$t(draw?'画笔颜色':'点阵颜色')}>
     {(draw?palette:palette.slice(1)).map((c,i)=>{
        const selected=draw?brush===i:p.ink===c
        return <button key={c} style={{'--swatch':c}} title={$t(names[draw?i:i+1])} aria-label={$t(names[draw?i:i+1])} aria-pressed={selected}
          onClick={()=>draw?color(i):change({ink:c})}>{draw&&!i?<Eraser/>:<i/>}</button>
     })}
     {!draw&&<label title={$t("自选颜色")}><input aria-label={$t("自选点阵颜色")} type="color" value={p.ink} onChange={e=>change({ink:e.target.value})}/></label>}
   </div>
   {draw&&<div className="pxActions"><span>{$t("拖动上色")}</span>
     <button aria-label={$t("撤销上一步绘制")} disabled={!undo.current.length} onClick={()=>commit(undo.current.pop(),false)}><Undo2/>{$t("撤销")}</button>
     <button disabled={!/[1-9]/.test(p.drawing)} onClick={()=>commit('0'.repeat(p.drawing.length),true)}>{$t("清空画布")}</button></div>}
   {(p.mode==='caption'||motions)&&<div className="pxActions">
      {p.mode==='caption'&&<label><input type="checkbox" checked={p.scroll} onChange={e=>change({scroll:e.target.checked,paused:false})}/>{$t("横向滚动")}</label>}
      {motions&&<button aria-label={$t(p.paused?'继续点阵':'暂停点阵')} onClick={()=>change({paused:!p.paused})}>{p.paused?<Play/>:<Pause/>}{$t(p.paused?'继续':'暂停')}</button>}</div>}
   <label className="pxLevel">{$t("亮度")}<input type="range" min={0} max={100} aria-label={$t("点阵亮度")} value={p.brightness} onChange={e=>change({brightness:+e.target.value})}/><output>{$t(p.brightness)}%</output></label>
   <p className="pxNote">{$t(stored?'图鉴和装机台共用本机设置。':'暂存于此标签页。')}{$t("仅模拟显示，不写入硬件或分享链接。")}</p>
   {spec.note&&<details><summary>{$t("点阵布局与依据")}</summary><p>{$t(spec.note)}</p>{/^https?:\/\//.test(spec.source)&&<a target="_blank" rel="noreferrer" href={spec.source}>{$t("查看资料 ↗")}</a>}</details>}
 </div>
 return close?<aside className={'rgb-desk frosted pxDesk'+(side?' on-left':'')} aria-label={$t("机箱点阵编辑器")}
       onPointerDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key!=='Escape')e.stopPropagation()}}>
     <header>{$t(header)}</header><div className="rgb-scroll">{$t(body)}</div></aside>:
     <section className="rigPixel" aria-label={$t("机箱点阵编辑器")}><div className="pxTitle">{$t(header)}</div>{$t(body)}</section>
}
