import { $t } from '@partscope/i18n'
import {referenceFrame} from '../engine/crew/evidence/frame.mjs'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Check,Crosshair,Move,CornerDownLeft,RotateCcw,ChevronDown,Plus,Ruler,Trash2,ClipboardCheck,Save,MapPin,LocateFixed,MousePointer2,ArrowRight,Target,LockKeyhole,Undo2,FilePlus2,ChevronRight,FileImage} from 'lucide-react'
import {Button,IconBtn,Input,Numeric,Select,Section,SourceSelect,Toggle,Modal,Pill,Main,Inspector,Next,Issues,fields,Tabs,SearchBox,useLoad,Note,Spinner,ShortSource,KeyVal,Empty,useDesk} from './common'
import {fmt,docImage,get} from './api'
import {Plane,atText,grid,useBitmap} from './Canvas'
import {paintBoard,pick} from './boardPaint'
import {project,calibrate,invert,bounds} from '../lib/spatial'
const faces={front:'正面',back:'背面'}
const pt=(x,y,mm=[null,null],check=false)=>({px:[+x.toFixed(4),+y.toFixed(4)],mm,check})
export function Align(){
 const {doc,target,go}=useDesk()
 const refs=doc.sources.filter(v=>v.board||v.format==='image')
 const [sel,choose]=useState(target||doc.board.source)
 useEffect(()=>{if(target)choose(target)},[target])
 const s=refs.find(s=>s.id===sel)||refs.find(s=>s.view===target)||refs[0]
 if(!s)return <><Main><Empty icon={FileImage} title={$t("等待标定图")} desc="先取得原图或点位图。用分散在四角的孔心和一处独立点检验。">
  <Button onClick={()=>go('sources')} kind="primary">{$t("导入参考")}</Button></Empty></Main><Inspector title={$t("标定规则")} footer={<Next/>}><Section><Issues/></Section></Inspector></>
 return <Calibration key={s.id+'_'+doc.identity.width+'_'+doc.identity.height} {...{s,refs,choose}}/>
}
function Calibration({s,refs,choose}){
 const {doc,run,go,busy,policy,notify,setDrawer}=useDesk()
 const {width:w,height:h}=doc.identity
 const original=doc.align[s.id]
 const [side,flip]=useState(original?.side||(!s.board&&s.view==='back'?'back':'front'))
 const [points,set]=useState(original?.points||[])
 const [mode,change]=useState('point'),[preset,usePreset]=useState(false),[snap,onSnap]=useState(true)
 const [showGrid,gridOn]=useState(true),[active,select]=useState(-1),[armed,arm]=useState(false)
 const ref=useRef(),pixel=useRef()
 const image=useBitmap(s.display?docImage(doc.id,s):'')
 const request=useLoad(signal=>s.board?get('projects/'+doc.id+'/source/'+s.id+'/board',signal):null,[s.id])
 const b=request.value
 const rect=b?.bounds||{x:0,y:0,w:s.width||1,h:s.height||1}
 const corners=side==='front'?[[0,0],[w,0],[w,h],[0,h]]:[[w,0],[0,0],[0,h],[w,h]]
 const fit=useMemo(()=>{
  if(!w||!h)return {error:'请先填入产品正视长宽。'}
  if(points.some(p=>p.mm.some(n=>typeof n!=='number')))return {error:'补齐所有选中点的毫米坐标。'}
  try{return calibrate(points,side,w,h)}catch(e){return {error:e.message}}
 },[points,side,w,h])
 const failed=[]
 if(fit.H){
  if(fit.mirrored!==fit.expected)failed.push('镜像方向错误')
  if(fit.coverage<.35)failed.push('基准点太集中')
  if(fit.rms>policy.maxRmsMM)failed.push('拟合误差过大')
  if(fit.maxCheck===null)failed.push('补充一处独立检查点')
  if(fit.maxCheck>policy.maxCheckMM)failed.push('独立检查点偏差过大')
 }
 const ready=!!fit.H&&!failed.length
 const dirty=JSON.stringify(original?.points||[])!==JSON.stringify(points)||side!==(original?.side||side)
 const nBase=points.filter(p=>!p.check).length
 const p=points[active]
 function swap(i,key,v){set(points.map((a,j)=>j===i?{...a,[key]:v}:a))}
 function remove(i){set(points.filter((a,j)=>j!==i));select(-1)}
 function snapTo(pos,s){
  if(!b||!snap)return pos
  const hit=pick(b.parts,pos,s)
  if(!hit)return pos
  const q=hit.nearest||hit.p
  return [q.x,q.y]
 }
 function click(point,scale){
  if(!w||!h){notify('需要先填正视宽度和高度','error');return}
  let [x,y]=snapTo(point,scale)
  const i=points.findIndex(a=>Math.hypot(a.px[0]-x,a.px[1]-y)*scale<9)
  if(i>=0){select(i);return}
  if(mode==='move')return
  if(b?x<rect.left||y<rect.top||x>rect.right||y>rect.bottom:x<0||y<0||x>rect.w||y>rect.h){notify('请在图像或点位范围内取点','error');return}
  const c=mode==='check',mm=preset&&!c&&nBase<4?corners[nBase]:[null,null]
  const q=pt(x,y,mm,c)
  if(mode==='replace'&&p){swap(active,'px',q.px);change('point');return}
  set([...points,q]);select(points.length);arm(false)
  if(preset&&!c&&nBase===3)change('check')
  if(window.innerWidth<=1010&&!preset)setDrawer('right')
 }
 function draw(c,v){
  if(b)paintBoard(c,v,b,{parts:b.parts.filter(p=>p.side!=='back'),labels:v.zoom>1.15,showRoutes:false,pins:true,plain:true,hovered:null})
  if(image.img){c.imageSmoothingQuality='high';c.drawImage(image.img,0,0)}
  const scale=v.s
  if(fit.H&&showGrid){
   c.lineJoin='round'
   c.beginPath()
   for(const [i,q] of fit.corners.entries())i?c.lineTo(...q):c.moveTo(...q)
   c.closePath();c.strokeStyle='#63ead6';c.lineWidth=1.7/scale;c.stroke()
   c.lineWidth=.85/scale;c.strokeStyle='#55efd486'
   for(let i=1;i<10;i++){
    c.beginPath();c.moveTo(...project(fit.inverse,[0,h*i/10]));c.lineTo(...project(fit.inverse,[w,h*i/10]));c.stroke()
    c.beginPath();c.moveTo(...project(fit.inverse,[w*i/10,0]));c.lineTo(...project(fit.inverse,[w*i/10,h]));c.stroke()
   }
  }
  for(const [i,m] of points.entries()){
   const [x,y]=m.px,color=m.check?'#ffaf63':'#69ebd8'
   c.beginPath();c.arc(x,y,(i===active?9:6)/scale,0,Math.PI*2);c.strokeStyle='#0d293b';c.lineWidth=4/scale;c.stroke()
   c.strokeStyle=color;c.lineWidth=2/scale;c.stroke()
   c.beginPath();c.moveTo(x-11/scale,y);c.lineTo(x+11/scale,y);c.moveTo(x,y-11/scale);c.lineTo(x,y+11/scale);c.lineWidth=1/scale;c.stroke()
   atText(c,v,(m.check?'C':'P')+(i+1),x,y,{color,bg:'#102534',dy:-22})
  }
 }
 function hover(p,s){
  if(!pixel.current||!p)return
  try{
   const v=snapTo(p,s),x=fit.H?project(fit.H,v):v
   pixel.current.textContent=fmt(x[0])+' , '+fmt(x[1])+'  '+(fit.H?'mm':b?b.unit:'px')
  }catch{}
 }
 async function commit(){
  const r=await run('align',{source:s.id,side,points})
  if(r){set(r.doc.align[s.id].points);arm(false)}
 }
 const removeSaved=async()=>{
  if(!armed){arm(true);return}
  const r=original?await run('dropAlign',{source:s.id}):true
  if(r){set([]);select(-1);arm(false)}
 }
 const frame=fit.H&&!s.board?referenceFrame(doc,s,{...fit,points,side}):null
 const partial=frame&&!frame.usable
 return <><Main className="alignWork">
  <div className="mapBar alignBar">
   <Select label={null} aria-label={$t("标定资料")} value={s.id} onChange={choose} options={refs.map(q=>[q.id,(doc.align[q.id]?'已存 · ':'')+q.label])}/>
   <Tabs options={{move:'平移',point:'基准点',check:'检查点',...(mode==='replace'?{replace:'重选位置'}:{})}} value={mode} onChange={change}/>
  </div>
  <div className="mapSurface">
   {!b&&!image.img?(image.error||request.error?<Empty title={$t("无法读取原件")} desc={request.error||image.error}/>:<Spinner/>):
   <Plane {...{draw,rect,mode,ref}} resetKey={s.id} pad={45} onTap={click} onHover={hover}>
    <div className="calBadge">{$t(mode==='move'?'拖动平移，滚轮缩放':mode==='replace'?'点选替换第 '+(active+1)+' 点':mode==='check'?'在未参与拟合的独立位置取点':preset&&nBase<4?'点选图中'+['左上','右上','右下','左下'][nBase]+'外角':'选择孔心、焊盘或定位端点')}</div>
    <div className="coords" ref={pixel}>X , Y</div>
   </Plane>}
  </div>
  <div className="calReport"><div><small>{$t("拟合 RMS")}</small><b>{$t(fmt(fit.rms,3))} mm</b></div><div><small>{$t("独立检查最大偏差")}</small><b>{$t(fmt(fit.maxCheck,3))} mm</b></div>
   <div><small>{$t("定位跨度")}</small><b>{$t(fit.H?fmt(fit.coverage*100,1)+'%':'—')}</b></div><Pill type={ready&&!partial?'ok':'sand'}>{$t(ready?partial?'仅局部':frame?.plane==='pcb'?'已校准裸板':'检查通过':'待校准')}</Pill>
  </div>
 </Main>
 <Inspector title={$t("配准")} tag={<Pill type={dirty?'sand':'ok'}>{$t(dirty?'未保存':original?'已保存':'新标定')}</Pill>}
  footer={<div className="stack tight"><Button block icon={Save} kind="primary" disabled={!fit.H||!!busy} onClick={commit}>{$t("保存配准")}</Button>
  {original&&ready&&!dirty&&<Button block kind="plain" onClick={()=>go('bom',s.id)}>{$t("在这张图上标零件")} <ArrowRight size={15}/></Button>}</div>}>
  <Section title={$t("公共毫米坐标")}>
   <Tabs options={faces} value={side} onChange={k=>{if(s.board&&k==='back'){notify('点位文件以正视公共坐标配准，背面可在点位图中查看');return}flip(k)}}/>
   {frame&&<><KeyVal k={frame.plane==='pcb'?'覆盖范围':'图内投影'}>{$t(frame.plane==='pcb'?'仅裸板平面':fmt(frame.areaRatio*100,1)+'% · '+frame.visible+' / 4 角')}</KeyVal>
    {partial?<Note type="warn">{$t("只可标注图中可见部分。")}{$t(frame.uncaptured.length?frame.uncaptured.length+' 个角在画面外。':'')}{$t("还需要整面照片完成复核。")}</Note>:frame.limits?<Note>{$t(frame.limits)}</Note>:null}</>}
   <KeyVal k="正视尺寸">{$t(w&&h?w+' × '+h+' mm':'未设定')}</KeyVal>
   {(!w||!h)?<Button onClick={()=>go('identity')}>{$t("填写正视尺寸")}</Button>:<>
   {s.board?<Toggle checked={snap} onChange={onSnap}>{$t("吸附至最近的焊盘中心")}</Toggle>:
    <Toggle checked={preset} onChange={usePreset}>{$t("按四个外角预填毫米坐标")}</Toggle>}
   <Toggle checked={showGrid} onChange={gridOn}>{$t("显示标定边界与十等分网格")}</Toggle></>}
  </Section>
  <Section title={$t('基准 '+nBase+'　检查 '+(points.length-nBase))} action={<IconBtn icon={Undo2} label="撤销末点" disabled={!points.length} onClick={()=>remove(points.length-1)}/>}>
   <Note type={ready?'ok':fit.error||failed[0]?.includes('补充')?'':'warn'}>{$t(fit.error||failed.join('、')||'基准与独立检查均通过')}。{$t(!ready&&'至少 4 个分散基准点与 1 个独立检查点。')}</Note>
   <div className="markers">{points.map((m,i)=><button key={i} className={(i===active?'on ':'')+(m.check?'holdout':'')} onClick={()=>select(i)}><b>{m.check?'C':'P'}{i+1}</b><span>{$t(fmt(m.mm[0]))} , {$t(fmt(m.mm[1]))}</span><small>{$t(fit.H?fmt(fit.errors[i].mm,3)+' mm':'—')}</small></button>)}</div>
   {p&&<div className="editPoint">
    <div className="fields"><Numeric label="X · mm" value={p.mm[0]} onChange={x=>swap(active,'mm',[x===''?null:+x,p.mm[1]])}/>
     <Numeric label="Y · mm" value={p.mm[1]} onChange={y=>swap(active,'mm',[p.mm[0],y===''?null:+y])}/></div>
    <KeyVal k={b?'文件坐标':'原始像素'}>{$t(fmt(p.px[0]))} , {$t(fmt(p.px[1]))}</KeyVal>
    <Toggle checked={p.check} onChange={v=>swap(active,'check',v)}>{$t("作为独立检查点")}</Toggle>
    <div className="actions"><Button kind="plain" onClick={()=>change('replace')} icon={Crosshair}>{$t("重新点选")}</Button><IconBtn icon={Trash2} label="删除该点" onClick={()=>remove(active)}/></div>
   </div>}
   {!!points.length&&<button className="link" onClick={removeSaved}>{$t(armed?'确认清空并撤销标定':'清空标定')}</button>}
  </Section>
  <Section title={$t("误差限值")}><p className="dim">{$t("拟合 ≤")} {$t(policy.maxRmsMM)} {$t("mm，检查 ≤")} {$t(policy.maxCheckMM)} {$t("mm。背面向正视方向镜像。只适用于同一平面，尺寸或源图变化需要重新检查。")}</p>
   <Issues onFix={i=>{const s=refs.find(s=>s.id===i.target||s.view===i.target);if(s)choose(s.id);else go('sources')}}/>
  </Section>
 </Inspector></>
}
