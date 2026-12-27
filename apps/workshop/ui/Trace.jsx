import { $t } from '@partscope/i18n'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ChevronRight,Network,ArrowUpRight,Locate,Layers,X,Crosshair,ScanLine} from 'lucide-react'
import {useDesk,useLoad,Note,Section,SearchBox,Pill,Button,Tabs,IconBtn,Toggle,Spinner} from './common'
import {searchKey,get,nfmt} from './api'
import {traceAnchor,buildTrace} from '../lib/tracing'

const ink={front:'#ffbd65',back:'#67edf4',projected:'#e2aaff'}
const names={front:'正面',back:'背面',projected:'层位待核'}
const show=(s,f)=>f==='both'||s===f
function paint(cnv,project,width,height,t,face,labels,hot){
 if(!cnv||width<1||height<1)return
 const s=Math.min(3,Math.max(1.75,devicePixelRatio))
 const c=cnv.getContext('2d')
 if(cnv.width!==Math.round(width*s)||cnv.height!==Math.round(height*s)){
  cnv.width=Math.round(width*s);cnv.height=Math.round(height*s)
 }
 c.setTransform(s,0,0,s,0,0);c.clearRect(0,0,width,height)
 c.lineJoin='round';c.lineCap='round'
 const point=p=>project(p,t.base)
 for(const {side,points} of t.lines){
  if(!show(side,face))continue
  c.setLineDash(side==='projected'?[5,5]:[])
  c.beginPath()
  let path=false
  for(const xyz of points){
   const xy=point(xyz)
   if(!xy){path=false;continue}
   if(path)c.lineTo(...xy);else c.moveTo(...xy)
   path=true
  }
  c.strokeStyle='#112533b2';c.lineWidth=5;c.stroke()
  c.strokeStyle=ink[side];c.lineWidth=2.45;c.stroke()
 }
 c.setLineDash([])
 const dot=(q,r,bg,fg,w=1.5)=>{
  c.beginPath();c.arc(...q,r,0,Math.PI*2);c.fillStyle=bg;c.fill();c.strokeStyle=fg;c.lineWidth=w;c.stroke()
 }
 for(const via of t.vias)for(const side of ['front','back']){
  const xy=point(via[side])
  if(!xy||!show(side,face))continue
  dot(xy,3.7,'#1a3343',ink[side])
 }
 const occupied=[[0,0,width*.58,74],[0,height-51,width,55],[width-195,0,198,65]],toLabel=[]
 const visible=t.pads.filter(v=>show(v.side,face)),r=visible.length>120?2.8:5.5
 for(const a of visible){
  const xy=point(a.at)
  if(!xy||xy[0]<0||xy[1]<0||xy[0]>width||xy[1]>height)continue
  const active=hot&&a.ref===hot.ref&&a.num===hot.num
  if(active)dot(xy,r+6,'#135d6333','#fff',2.3)
  dot(xy,r+1.7,'#0f2233da','#0f2233be',1)
  dot(xy,r,'#0d2232f2',ink[a.side],r>4?2.1:1.45)
  if(a.fitted&&r>4)dot(xy,1.55,ink[a.side],ink[a.side],.4)
  if(active||labels&&visible.length<=32)toLabel.push({xy,hot:!!active,text:a.ref+' / '+a.num,side:a.side})
 }
 c.font='600 11px Inter, "Microsoft YaHei UI", sans-serif'
 c.textAlign='center';c.textBaseline='middle'
 const avoid=([x,y,w,h])=>occupied.some(([l,t,a,b])=>x<l+a+4&&x+w+4>l&&y<t+b+3&&y+h+3>t)
 for(const p of toLabel)occupied.push([p.xy[0]-8,p.xy[1]-8,16,16])
 for(const {xy:[x,y],hot,text,side} of toLabel.sort((p,q)=>Number(q.hot)-Number(p.hot))){
  const w=c.measureText(text).width+16,h=21
  const options=[[0,-30],[0,30],[w/2+18,0],[-w/2-18,0],[-w/2,-38],[w/2,38],[w/2,-38],[-w/2,38],[0,58],[0,-58]]
  for(const [dx,dy] of options){
   const a=x+dx-w/2,b=y+dy-h/2,rect=[a,b,w,h]
   if(a<4||a+w>width-4||b<4||b+h>height-4||avoid(rect))continue
   c.beginPath();c.moveTo(x+dx*.19,y+dy*.19);c.lineTo(x+dx,y+dy);c.strokeStyle=ink[side];c.lineWidth=1;c.stroke()
   c.fillStyle=hot?'#163541':'#0d2033ef';c.beginPath();c.roundRect(...rect,4);c.fill()
   c.strokeStyle=hot?'white':ink[side]+'b0';c.stroke()
   c.fillStyle=hot?'#fff':ink[side];c.fillText(text,x+dx,y+dy+.5)
   occupied.push(rect);break
  }
 }
}
export function useTrace(view,act,review){
 const {doc,snap,target}=useDesk()
 const source=!review&&traceAnchor(doc,snap.audit)
 const {value:data,pending,error}=useLoad(signal=>source?get('projects/'+doc.id+'/source/'+source.s.id+'/board',signal):null,[doc.id,source?.s?.data,!!source])
 const [name,choose]=useState(target?.startsWith('net:')?target.slice(4):'')
 const [hot,highlight]=useState(null),[face,setFace]=useState('both'),[labels,toggle]=useState(true)
 const [show,open]=useState(!!name)
 useEffect(()=>{
  if(target?.startsWith('net:')){choose(target.slice(4));open(true)}
 },[target])
 const trace=useMemo(()=>source&&data?buildTrace(data,source,name,doc):null,[doc,data,source?.s?.id,name])
 const ref=doc.bom.parts.find(x=>x.id===view.target)?.ref
 const pinNets=useMemo(()=>new Set(data?.parts.find(p=>p.ref===ref)?.pins.filter(a=>a.net).map(a=>a.net)),[ref,data])
 function select(name,frame=true){
  choose(name);highlight(null);setFace('both')
  if(name&&frame)act('view','inside')
 }
 function close(){select('');open(false)}
 return source?{trace,name,select,ref,pinNets,data,show,open,close,pending,error,hot,highlight,face,setFace,labels,toggle}:null
}
export function TraceInspector({net,act}){
 const {go}=useDesk()
 const [q,setQ]=useState(''),[limit,more]=useState(18)
 const [scope,change]=useState('part')
 if(!net)return null
 const {show,open,close,trace:t,name,select,data,pending,error,hot,highlight,face,setFace,labels,toggle,ref,pinNets}=net
 if(!show)return <Section><Button icon={Network} onClick={()=>open(true)}>{$t(ref?'查看 '+ref+' 引脚与网络':'在模型上核对网络')}</Button></Section>
 const choices=data?.nets.filter(x=>searchKey(x.name).includes(searchKey(q))&&(!pinNets.size||scope==='all'||pinNets.has(x.name)))||[]
 return <Section className="traceInspector" title={$t(t?.name||'焊盘与网络')} action={<IconBtn icon={X} label="关闭网络核对" onClick={close}/>}>
  {pending?<Spinner/>:error?<Note type="warn">{$t(error)}</Note>:t?<>
   <div className="traceKey"><span>{$t("正面")}</span><span>{$t("背面")}</span><span>{$t("投影层")}</span></div>
   <p className="dim">{$t(nfmt(t.pads.length))} {$t("个焊盘 ·")} {$t(nfmt(t.refs))} {$t("个位号 ·")} {$t(nfmt(t.lines.length))} {$t("段铜线 ·")} {$t(nfmt(t.vias.length))} {$t("个过孔")}</p>
   <Tabs label="投影面" value={face} onChange={f=>{setFace(f);if(f!=='both')act('view',f)}} options={{both:'叠加',front:'正面',back:'背面'}}/>
   <Toggle checked={labels} onChange={toggle}>{$t("显示脚号")}</Toggle>
   {t.lines.length?<p className="dim">{$t("按文件的 XY 位置投到板面，透过遮挡显示。层名为")} {$t(t.layers.join('、'))}{$t("。未推算内层深度或缺失线段。")}</p>:<Note>{$t("只有同网端点，没有可以复现的铜线段。")}</Note>}
   <div className="actions wrap">
    <button className="link" onClick={()=>go('board',name)}>{$t("打开点位图")} <ArrowUpRight size={14}/></button>
    <button className="link" onClick={()=>select('')}>{$t("切换网络")}</button>
   </div>
   <div className="pinList pinFocus">{t.pads.slice(0,limit).map((v,i)=>
    <button key={i} className={hot===v?'on':''} onClick={()=>{highlight(hot===v?null:v);if(!showFace(v.side,face))setFace('both')}}>
     <b>{$t(v.ref)}</b><span>{$t(v.num)}</span><small>{$t(names[v.side])}</small><Crosshair size={13}/>
    </button>)}</div>
   {t.pads.length>limit&&<button className="link" onClick={()=>more(m=>m+80)}>{$t("再显示 80 个端点")}</button>}
  </>:<>
   {name&&<Note type="warn">{$t("当前点位中未找到这个网络。")}</Note>}
   {ref&&pinNets.size>0&&<Tabs value={scope} onChange={change} options={{part:ref+' · '+pinNets.size,all:'全部网络'}}/>}
   <SearchBox placeholder={$t("按网名搜索")} value={q} onChange={v=>{setQ(v);more(18)}}/>
   <div className="netList pinFocus">{choices.slice(0,limit).map(x=><button type="button" key={x.name} onClick={()=>select(x.name)}><span>{$t(x.name)}</span><small>{$t(nfmt(x.pins))} {$t("脚")}</small><ChevronRight size={14}/></button>)}</div>
   {choices.length>limit&&<button className="link" onClick={()=>more(n=>n+60)}>{$t("更多网络")}</button>}
   {!choices.length&&<p className="dim">{$t("没有匹配的具名网络。")}</p>}
   <p className="dim">{$t("选择网络后切到去盖视角。只有本机画布显示点位层，不写入商品包和验收截图。")}</p>
  </>}
 </Section>
}
function showFace(side,face){return show(side,face)}
export function TraceLayer({net,stage,ready}){
 const canvas=useRef()
 useEffect(()=>{
  const api=stage.current
  if(!api||!ready||!net?.trace)return
  const draw=(project,w,h)=>paint(canvas.current,project,w,h,net.trace,net.face,net.labels,net.hot)
  api.overlay(draw)
  return ()=>api.overlay(null)
 },[net?.trace,net?.face,net?.labels,net?.hot,ready])
 return !net?.trace?null:<>
  <canvas className="traceOverlay" ref={canvas} aria-label={$t('当前网络 '+net.name+' 的板面投影')}/>
  <button type="button" className="exitTrace" onClick={net.close}><Network size={15}/><b>{$t(net.name)}</b><span>{$t(net.trace.lines.length?'板面投影':'仅同网端点')}</span><X size={14}/></button>
 </>
}
