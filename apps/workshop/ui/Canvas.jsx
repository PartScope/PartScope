import { $t, msgText } from '@partscope/i18n'
import {useVisible} from './visibility'
import React,{useEffect,useImperativeHandle,useRef,forwardRef} from 'react'
import {Plus,Minus,Scan,RotateCw,FlipHorizontal2,Maximize,Hand,LocateFixed} from 'lucide-react'
import {IconBtn} from './common'
export function frame2(b){
 if(!b)return {x:0,y:0,w:100,h:80}
 return {x:b.left??b.x??0,y:b.top??b.y??0,w:Math.max(b.w||1,.0001),h:Math.max(b.h||1,.0001)}
}
export function smartSpacing(min){
 const p=Math.floor(Math.log10(min)),x=min/(10**p)
 return (x<2?2:x<5?5:10)*10**p
}
export function grid(c,{s,bounds:b},colors=['#25404c40','#37556352']){
 const step=smartSpacing(19/s)
 for(let j=0;j<2;j++){
  const h=step*(j?5:1)
  c.beginPath()
  for(let x=Math.floor(b.x/h)*h;x<b.x+b.w;x+=h){c.moveTo(x,b.y);c.lineTo(x,b.y+b.h)}
  for(let y=Math.floor(b.y/h)*h;y<b.y+b.h;y+=h){c.moveTo(b.x,y);c.lineTo(b.x+b.w,y)}
  c.lineWidth=1/s;c.strokeStyle=colors[j];c.stroke()
 }
}
export function atText(c,v,str,x,y,{color='#e1eced',font='600 11px Inter, sans-serif',align='center',bg,dy=0}={}){
 const [a,b]=v.screen(x,y)
 if(a<-150||b<-50||a>v.w+150||b>v.h+50)return
 c.save();c.setTransform(v.d,0,0,v.d,0,0)
 c.textAlign=align;c.textBaseline='middle';c.font=font
 if(bg){
  const w=c.measureText(str).width
  c.fillStyle=bg;c.beginPath();c.roundRect(a-(align==='center'?w/2:0)-4,b+dy-8,w+8,16,3);c.fill()
 }
 c.fillStyle=color;c.fillText(str,a,b+dy);c.restore()
}
export const Plane=forwardRef(function Plane({draw,rect,onTap,onHover,onDrag,mirror=false,mode='move',resetKey,rotation=0,pad=34,controls=true,label,children,className=''},api){
 const visible=useVisible()
 const canvas=useRef(),ops=useRef({}),events=useRef({}),unit=useRef()
 events.current={draw,rect,onTap,onHover,onDrag,mirror,mode,rotation,pad}
 useEffect(()=>{
  if(!visible)return
  const el=canvas.current,c=el.getContext('2d',{alpha:true})
  let raf=0,w=0,h=0,d=1,cx=0,cy=0,s=1,fitScale=1,didFit=false,angle=0,over=null,pointer,dragged=false,pan=false,dragging=false,pinching=false
  let prevPair,focusBox=null
  const pointers=new Map()
  function basis(){
   const a=(angle+(events.current.rotation||0))*Math.PI/2,u=events.current.mirror?-1:1
   return [Math.cos(a)*u,Math.sin(a)*u,-Math.sin(a),Math.cos(a)]
  }
  const screen=(x,y)=>{
   const [a,b,q,t]=basis()
   return [w/2+((x-cx)*a+(y-cy)*q)*s,h/2+((x-cx)*b+(y-cy)*t)*s]
  }
  const raw=(X,Y)=>{
   const [a,b,q,t]=basis()
   return [cx+((X-w/2)*a+(Y-h/2)*b)/s,cy+((X-w/2)*q+(Y-h/2)*t)/s]
  }
  function render(){
   if(!w||!h||!s)return
   c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,el.width,el.height)
   const [a,b,q,t]=basis(),[x0,y0]=screen(0,0)
   c.save();c.setTransform(a*s*d,b*s*d,q*s*d,t*s*d,x0*d,y0*d)
   const p=raw(0,0),r=raw(w,h)
   const bounds={x:Math.min(p[0],r[0]),y:Math.min(p[1],r[1]),w:Math.abs(p[0]-r[0]),h:Math.abs(p[1]-r[1])}
   events.current.draw?.(c,{s,w,h,d,screen,raw,bounds,hover:over,zoom:s/fitScale})
   c.restore()
   if(unit.current)unit.current.textContent=(s/fitScale).toFixed(s/fitScale<10?2:1)+'×'
  }
  function tick(){cancelAnimationFrame(raf);raf=requestAnimationFrame(render)}
  function fit(box,margin){
   const b=frame2(box||events.current.rect),m=Math.min(margin??events.current.pad,w*.17,h*.19)
   if(!w||!h)return
   const sideways=Math.abs(basis()[1])>.5
   const scale=Math.min((w-2*m)/(sideways?b.h:b.w),(h-2*m)/(sideways?b.w:b.h))
   if(!box){fitScale=scale;didFit=true;focusBox=null}
   else focusBox=box
   cx=b.x+b.w*.5;cy=b.y+b.h*.5
   s=Math.max(fitScale*.35,Math.min(fitScale*350,scale))
   tick()
  }
  function resize(){
   if(!el.clientWidth||!el.clientHeight)return
   w=el.clientWidth;h=el.clientHeight;d=Math.min(3,Math.max(1.5,devicePixelRatio||1))
   el.width=Math.round(w*d);el.height=Math.round(h*d)
   if(!didFit||Math.abs(s-fitScale)<1e-9)fit()
   else tick()
  }
  function slide(pt,x,y){
   const a=raw(x,y)
   cx+=pt[0]-a[0];cy+=pt[1]-a[1]
  }
  function zoom(factor,x=w/2,y=h/2){
   const old=raw(x,y)
   s=Math.max(fitScale*.35,Math.min(fitScale*350,s*factor));slide(old,x,y);tick()
  }
  const point=e=>{const b=el.getBoundingClientRect();return [e.clientX-b.left,e.clientY-b.top]}
  function wheel(e){
   e.preventDefault()
   const v=e.deltaY*(e.deltaMode===1?18:1)
   zoom(Math.exp(-Math.min(300,Math.max(-300,v))*.00188),...point(e))
  }
  function down(e){
   if(e.button>2)return
   el.setPointerCapture(e.pointerId)
   const pos=point(e)
   pointers.set(e.pointerId,pos)
   if(pointers.size>1){pinching=true;dragging=false;pointer=null;prevPair=null;return}
   pointer={p:pos,at:raw(...pos),id:e.pointerId,button:e.button}
   dragged=false;pan=e.button!==0||events.current.mode==='move'||e.altKey
   dragging=true;over=null
   if(pan)el.classList.add('grabbing')
   if(!pan)events.current.onDrag?.(pointer.at,pointer.at,'start',s)
  }
  function move(e){
   const pos=point(e)
   if(pointers.has(e.pointerId))pointers.set(e.pointerId,pos)
   if(pinching&&pointers.size===2){
    const [a,b]=[...pointers.values()]
    const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],len=Math.max(2,Math.hypot(a[0]-b[0],a[1]-b[1]))
    if(prevPair){const before=raw(...prevPair.mid);zoom(len/prevPair.len,...mid);slide(before,...mid)}
    prevPair={mid,len};tick();return
   }
   const pt=raw(...pos)
   if(!dragging||!pointer){
    over={point:pt,xy:pos};events.current.onHover?.(pt,s,pos);tick();return
   }
   if(!dragged&&Math.hypot(pos[0]-pointer.p[0],pos[1]-pointer.p[1])>=3)dragged=true
   if(dragged){
    if(pan)slide(pointer.at,...pos)
    else events.current.onDrag?.(pointer.at,pt,'move',s)
    tick()
   }
  }
  function up(e){
   pointers.delete(e.pointerId)
   if(!pinching&&pointer?.id===e.pointerId&&e.type!=='pointercancel'){
    const pt=raw(...point(e))
    if(dragged&&!pan)events.current.onDrag?.(pointer.at,pt,'end',s)
    else if(!dragged&&pointer.button===0)events.current.onTap?.(pt,s,e)
   }
   pointer=null;dragging=false;if(!pointers.size)pinching=false
   el.classList.remove('grabbing');tick()
  }
  function leave(){over=null;events.current.onHover?.(null,s);tick()}
  const prevent=e=>e.preventDefault()
  function key(e){
   if(e.key==='+'||e.key==='=')zoom(1.3)
   if(e.key==='-')zoom(1/1.3)
   if(e.key==='0')fit()
  }
  const listeners={wheel,pointerdown:down,pointermove:move,pointerup:up,pointerleave:leave,pointercancel:up,keydown:key,contextmenu:prevent}
  for(const [name,cb] of Object.entries(listeners))el.addEventListener(name,cb,{passive:false})
  const ro=new ResizeObserver(resize);ro.observe(el)
  ops.current={fit,zoom,tick,raw,screen,rotate:()=>{angle=(angle+1)%4;fit()}}
  resize()
  return ()=>{ro.disconnect();cancelAnimationFrame(raf);ops.current={};el.width=el.height=1;for(const [name,cb] of Object.entries(listeners))el.removeEventListener(name,cb)}
 },[visible])
 useImperativeHandle(api,()=>({fit:(...args)=>ops.current.fit?.(...args),zoom:(n)=>ops.current.zoom?.(n),tick:()=>ops.current.tick?.(),rotate:()=>ops.current.rotate?.()}),[])
 useEffect(()=>{ops.current.fit?.()},[resetKey,rotation])
 useEffect(()=>{ops.current.tick?.()})
 return <div className={'plane '+className}>
  <canvas ref={canvas} tabIndex={0} className={mode==='move'?'':'precision'} aria-label={$t(label||'工作画布，可拖动或使用加减键缩放')}/>
  {controls&&<div className="planeNav" aria-label={msgText('workshop.canvasControl')}>
   <IconBtn label="缩小" icon={Minus} onClick={()=>ops.current.zoom(.75)}/><span ref={unit}>1×</span>
   <IconBtn label="放大" icon={Plus} onClick={()=>ops.current.zoom(1.33)}/>
   <i/><IconBtn label="顺时针旋转" icon={RotateCw} onClick={()=>ops.current.rotate()}/>
   <IconBtn label="适应窗口" icon={Scan} onClick={()=>ops.current.fit()}/></div>}
  {children}
 </div>
})
export function useBitmap(source){
 const url=useVisible()?source:null
 const [state,set]=React.useState({url:null})
 React.useEffect(()=>{
  if(!url){set({url:null});return}
  let stop=false
  const img=new Image()
  img.onload=()=>{if(!stop)set({url,img})}
  img.onerror=()=>{if(!stop)set({url,error:'无法读取图像，请检查原件'})}
  img.src=url
  return ()=>{stop=true;img.onload=null;img.onerror=null;img.removeAttribute('src')}
 },[url])
 return state.url===url?state:{pending:true}
}
