import React,{useEffect,useMemo,useRef,useState} from 'react'
import {ArrowUpRight,Box,ChevronDown,ChevronLeft,ChevronRight,EyeOff,Focus,Layers3,Link2,ListFilter,MoveUpRight,PanelLeft,Search,Undo2,X} from 'lucide-react'
import {backAssembly,bareParts,exteriorPart,candidates,coverFor,packagedChip,plugInCard,hasDonor,origins,overlayPart,partLink,readPartLink,resolvePart,shield,stageView,travels} from './LivePartView.js'
import './live-parts.css'
import PackageCompare from '../atlas/PackageCompare.jsx'
import {overviewView} from './LivePartView.js'

export function usePartRequest(active){
 const [request,set]=useState(null)
 useEffect(()=>{
  if(!active){set(null);return}
  const changed=()=>set(readPartLink(location.hash))
  changed()
  window.addEventListener('hashchange',changed)
  return ()=>window.removeEventListener('hashchange',changed)
 },[active])
 return request
}
const scopeName=p=>overlayPart(p)?'原件与样板合并':hasDonor(p)?'样板推断':exteriorPart(p)?'外观推定':'目标分件'
const mm=n=>n.toLocaleString('zh-CN',{maximumFractionDigits:3})
const sizeOf=p=>p?.size?.length?p.size.map(mm).join(' × ')+' mm':'本帧未提供尺寸'
function Popover({label,close,children}){
 const ref=useRef()
 React.useLayoutEffect(()=>{
  const dialog=ref.current
  const active=document.activeElement
  dialog.showModal()
  dialog.querySelector('input')?.focus()
  return ()=>{dialog.close();if(active?.isConnected)active.focus({preventScroll:true})}
 },[])
 return <dialog ref={ref} className="lp-dialog" aria-label={label} onCancel={close} onClick={e=>{if(e.target===e.currentTarget)close()}}>
  <article>
   <header><h2>{label}</h2><button className="lp-icon" title="关闭" aria-label="关闭对话框" onClick={close}><X/></button></header>
   {children}
  </article>
 </dialog>
}
function Finder({model,pick,close,scope,selected}){
 const [query,search]=useState(''),[tab,setTab]=useState('all'),[page,next]=useState(0)
 const groups=[['all','全部'],['movable','可分离'],...(scope?[['target','目标外观'],['relative','参照推断']]:[])]
 const list=useMemo(()=>candidates(model,query,tab),[model,query,tab])
 const count=Math.max(1,Math.ceil(list.length/36)),n=Math.min(page,count-1),onPage=list.slice(n*36,n*36+36)
 const pane=useRef(),input=useRef()
 useEffect(()=>{pane.current.scrollTop=0},[query,n,tab])
 return <Popover label="零件特写" close={close}>
  <label className="lp-find"><Search/><input ref={input} type="search" placeholder="输入零件名称、编号或丝印" aria-label="搜索本帧零件" value={query}
    onChange={e=>{search(e.target.value);next(0)}} onKeyDown={e=>{
     if(e.key==='Enter'&&onPage[0]&&!e.nativeEvent.isComposing){e.preventDefault();pick(onPage[0])}
    }}/></label>
  <div className="lp-pages">
   <div className="lp-choice" role="group" aria-label="筛选分件">
    {groups.map(([k,v])=><button key={k} aria-pressed={tab===k} onClick={()=>{setTab(k);next(0)}}>{v}</button>)}
   </div>
   <span role="status">{list.length} 个</span>
   {count>1&&<div className="lp-steps">
    <button className="lp-icon" aria-label="上一页零件" disabled={!n} onClick={()=>next(n-1)}><ChevronLeft/></button>
    <span>{n+1} / {count}</span>
    <button className="lp-icon" aria-label="下一页零件" disabled={n+1===count} onClick={()=>next(n+1)}><ChevronRight/></button>
   </div>}
  </div>
  <div className="lp-list" ref={pane} aria-label="本帧分件">
   {onPage.map(p=><button type="button" key={p.id} onClick={()=>pick(p)} aria-pressed={selected===p.id} data-member={p.id}>
    <div><b>{p.label||p.id}</b><small>{p.id}</small></div>
    {scope?<em data-source={hasDonor(p)||exteriorPart(p)?'sample':'target'}>{scopeName(p)}</em>:<small>{p.side==='back'?'背面':p.side==='front'?'正面':''}</small>}
    <ChevronRight/>
   </button>)}
   {!onPage.length&&<div className="lp-empty" role="status">本帧没有匹配的零件。{(query||tab!=='all')&&
    <button className="lp-clear" onClick={()=>{search('');setTab('all');next(0);input.current?.focus()}}>清除筛选</button>}</div>}
  </div>
  <footer>选中零件可查看装配位置、单件外形和分离效果。</footer>
 </Popover>
}
const confidence=(part,model)=>part?.evidenceKind==='design'?'原创设计':({observed:model?.skill?.evidenceKind==='measurement'?'工程可见':'照片可见',verified:'原厂或实测',corroborated:'多源印证',inferred:'结构推定',unknown:'待核实'})[part?.level]
function EvidenceDetails({part,stream,model,close}){
 const label=confidence(part,model)
 return <Popover label="分件依据" close={close}>
  <div className="lp-provenance">
   <section><small>{part.id}　·　{label}</small><h3>{part.label||part.id}</h3>
    <p>模型包围尺寸　{sizeOf(part)}</p>
    {part.description&&<p>{part.description}</p>}
   </section>
   <section><small>取证范围</small>
    <p>{part.detail||'尚未补充本件测量说明。'}</p>
    {stream.draft&&<p>当前为工位预览，依据随本帧更新。</p>}
    <a href={'#workshop/'+stream.id+'/sources'}>查看工单证据库 <ArrowUpRight/></a>
    <a href={'#workshop/'+stream.id+'/bom'}>{model?.skill?.evidenceKind==='measurement'?'查看工程标注':'查看照片标注'} <ArrowUpRight/></a>
   </section>
  </div>
 </Popover>
}
function OriginDetails({scope,part,stream,close}){
 const ref=part?.source
 return <Popover label="装配来源" close={close}>
  <div className="lp-provenance">
   <section><small>目标实物</small><h3>{scope.target}</h3>
    <p>外壳、导光件、板边与接点共 {scope.remaining} 个独立分件。依据本项目实拍和厂图还原可见轮廓，遮挡区、内壁厚度和材质参数含推定。</p>
    <a href={'#workshop/'+stream.id+'/bom'}>查看目标原片标注 <ArrowUpRight/></a>
   </section>
   <section><small>授权参照 · 推断</small><h3>{scope.donor}</h3>
    <p>内部布局取自另一件样板，共 {scope.layout} 个位置{scope.stock?'，复用 '+scope.stock+' 个公共件版本':''}。目标实物的芯片型号、布线、焊球和不可见结构仍待核实。</p>
    {scope.overlay>0&&<p>{scope.overlay} 个原分件在这次预览中叠加了样板轮廓或开孔，原项目保持独立。</p>}
    <a href={'#workshop/'+stream.id+'/bom/donor'}>查看参照原片标注 <ArrowUpRight/></a>
   </section>
   {part&&<section>
    <small>{scopeName(part)}　·　{part.id}</small><h3>{part.label}</h3>
    <p>{sizeOf(part)}　{part.side==='back'?'背面':part.side==='front'?'正面':''}</p>
    {(ref?.detail||part.detail)&&<p>{ref?.detail||part.detail}</p>}
    {exteriorPart(part)&&part.proof&&<small>外观依据　{part.proof}</small>}
    {(ref?.stockKey||ref?.id)&&<p>{[ref.id,ref.stockKey].filter(Boolean).join(' · ')}</p>}
    {ref?.hash&&<code>{ref.hash}</code>}
   </section>}
  </div>
 </Popover>
}

export default function LiveParts({host,model,stream,stage,interact,status,ready,options,request,sequence}){
 const selected=model.components.find(p=>p.id===status.target)
 const plates=model.skill?.packages||[]
 const plate=plates.find(p=>p.parts.includes(selected?.id))
 const [sample,sampleFor]=useState('')
 function displayPackage(item,reference){
  const part=item.parts.includes(selected?.id)?selected:model.components.find(c=>item.parts.includes(c.id))
  if(!part)return
  pick(part,'detail',true)
  sampleFor(reference?item.id:'')
  show('')
 }
 useEffect(()=>{
  if(sample&&(!plate||plate.id!==sample||!ready)){sampleFor('');return}
  if(ready)stage.current?.act('sample',sample||null)
 },[sample,plate?.id,ready,stage])
 const io=model.components.find(shield),scope=origins(stream,model)
 const heat=coverFor(model,selected),chip=packagedChip(model,selected)
 const socket=model.skill?.boardPoses?.sockets?.[selected?.id]
 const socketOwner=selected&&Object.entries(model.skill?.boardPoses?.sockets||{}).find(([,poses])=>poses.detail.hidden.includes(selected.id))?.[0]
 const rear=useMemo(()=>backAssembly(model),[model])
 const plug=useMemo(()=>plugInCard(model),[model])
 const cartridge=plug&&(selected===plug.root||selected===plug.socket)
 const motion=cartridge?plug.root:selected
 const [dialog,show]=useState(''),[mode,setMode]=useState(''),[alert,report]=useState(''),[share,setShare]=useState('')
 const current=useRef(null),handled=useRef(null),timer=useRef()
 const available=stream.source!=='prefab'||!!scope
 const tag=stream.id+'|'+(model.edition||model.hash)
 function message(text){
  clearTimeout(timer.current);report(text)
  if(text)timer.current=setTimeout(()=>report(''),5000)
 }
 useEffect(()=>()=>clearTimeout(timer.current),[])
 function pick(p,next='detail',direct=false){
  if(!ready||!stage.current)return
  if(!p){message('本帧尚未包含指定的分件');return}
  if(!available&&['inside','back'].includes(next)){message('当前只核实了外观分件');return}
  try{
   if(next==='inside'&&scope){
    // The independently registered sample is seated on the negative-Z
    // side. Removing the verified covers alone must not hide these parts.
    const hidden=bareParts(model)
    stage.current.arrange({view:'inside',direction:[.04,-.11,-1],up:[0,1,0],target:p.id,hidden,resetMuted:true,instant:direct})
   }else stageView(stage.current,model,p,next,{tight:host.current?.clientWidth<720,instant:direct})
   current.current={tag,id:p.id,mode:next}
   setMode(next);show('');message('')
  }catch(e){message(e.message)}
 }
 function general(view){
  current.current=null;setMode('');show('');message('')
  if(view==='inside'&&scope){
   const hidden=bareParts(model)
   stage.current?.arrange({view:'inside',direction:[.04,-.11,-1],up:[0,1,0],hidden,resetMuted:true,yaw:170})
  }else if(view&&stage.current){
   if(!overviewView(stage.current,model,view))stage.current.act('view',view)
  }
  else stage.current?.act('reset')
 }
 interact.current={reset:()=>general(),select:id=>{
  const p=model.components.find(p=>p.id===id)
  if(plug?.ids.has(id)&&(p.kind==='spreader'||p.id==='DIMM2_HINGE'||p.hotspot===false))pick(plug.root)
  else if(p&&p.hotspot!==false)pick(p)
  else if(selected)general()
 }}
 useEffect(()=>{
  if(!ready)return
  const prev=current.current
  if(request&&request!==handled.current&&(request.id===stream.id||request.id==='current')){
   if(request.seq&&(sequence!==request.seq||!stream.steps?.some(s=>s.seq===request.seq&&s.hash===model.hash)))return
   const dest=resolvePart(stream,request)
   if(dest?.saved&&model.hash!==stream.saved?.hash||dest?.step&&model.hash!==dest.step.hash||
      !dest&&stream.model?.hash!==model.hash&&stream.model?.components.some(v=>v.id===request.part))return
   handled.current=request
   if(request.frame&&request.frame!==model.hash){message('链接对应的预览帧已更换');return}
   pick(model.components.find(p=>p.id===request.part),request.view,true)
   return
  }
  if(prev&&tag!==prev.tag){
   const p=model.components.find(p=>p.id===prev.id)
   if(p)pick(p,prev.mode,true)
   else{general();message('新帧未保留原选件，已显示整件')}
  }
 },[ready,tag,request,sequence,stream.id])
 useEffect(()=>{if(!ready)show('')},[ready])
 async function copy(){
  const step=stream.steps?.some(s=>s.seq===sequence&&s.hash===model.hash)?sequence:undefined
  const link=location.href.split('#')[0]+partLink(stream.id,selected.id,mode||'detail',step,model.hash,model.hash===stream.saved?.hash&&stream.saved?.hash!==stream.model?.hash)
  try{await navigator.clipboard.writeText(link);message('已复制特写链接')}
  catch{setShare(link);show('link')}
 }
 const exposed=cartridge&&(mode==='uncover'||mode==='reverseCard')
 const picked=selected&&ready
 const lane=cartridge?({detail:'竖插 · 内存侧',outside:'竖插 · 板边侧',remove:'空槽',pull:'整卡拔出',uncover:'外侧 · DIMM.2_2',reverseCard:'内侧 · DIMM.2_1',solo:selected===plug.socket?'插槽':'整卡'})[mode]||'装配':({detail:heat?'已移开散热装甲':'装配',lift:'装甲分离示意',covered:'装甲已装回',remove:'已拆下',solo:'单件',pull:'分离',front:'正面',back:'背面',inside:'裸板',explode:'爆炸视图'})[mode]||'装配'
 const views=options.filter(([key])=>available||!['inside','back'].includes(key))
 const special=[
  plug&&['cartridge','DIMM.2',()=>pick(plug.root)],
  rear&&['plate',selected===rear.root&&mode==='remove'?'装背甲':'拆背甲',()=>pick(rear.root,selected===rear.root&&mode==='remove'?'detail':'remove')],
  io&&['shield','挡板特写',()=>pick(io)]
 ].filter(Boolean)
 return <>
  <div className="live-view-pills lp-controls" role="group" aria-label="预览视角">
   {plates.length>0&&<button className="lp-open" disabled={!ready} onClick={()=>show('packages')} aria-haspopup="dialog"><Layers3/>丝印对照</button>}
   <button className="lp-open" disabled={!ready} onClick={()=>show('parts')} aria-haspopup="dialog" title="按编号或名称搜索本帧零件"><ListFilter/>零件特写</button>
   {plug&&<button className="lp-shield" disabled={!ready} onClick={()=>pick(plug.root)} aria-pressed={!!cartridge} title="查看扩展卡和专用插槽"><Layers3/>DIMM.2</button>}
   {rear&&<button className="lp-shield" disabled={!ready} onClick={()=>pick(rear.root,selected===rear.root&&mode==='remove'?'detail':'remove')} aria-pressed={selected===rear.root&&mode==='remove'} title="背面散热片与标贴一起拆装"><Layers3/>{selected===rear.root&&mode==='remove'?'装背甲':'拆背甲'}</button>}
   {io&&<button className="lp-shield" disabled={!ready} onClick={()=>pick(io)} aria-pressed={selected===io} title={io.label}><PanelLeft/>挡板特写</button>}
   {views.map(([id,t])=>
    <button className="lp-view" key={id} disabled={!ready} onClick={()=>general(id)} aria-pressed={status.view===id}>{t}</button>)}
   <label className="lp-view-select">
    <span>{views.find(([key])=>key===status.view)?.[1]||'切换视角'}</span><ChevronDown/>
    <select disabled={!ready} aria-label="切换视角" value={views.some(([v])=>v===status.view)?status.view:''} onChange={e=>{
     const key=e.target.value,extra=special.find(([id])=>id===key)
     if(extra)extra[2]();else general(key)
    }}>
     <option value="" disabled hidden>切换视角</option>
     <optgroup label="预览视角">{views.map(([v,t])=><option key={v} value={v}>{t}</option>)}</optgroup>
     {special.length>0&&<optgroup label="零件操作">{special.map(([v,t])=><option key={v} value={v}>{t}</option>)}</optgroup>}
    </select>
   </label>
  </div>
  {scope&&<button className="lp-origin" aria-haspopup="dialog" aria-label="查看装配来源" onClick={()=>show('source')}>
   <Layers3/><span>{scope.target}</span><b>{scope.donor} · 推断</b><ChevronRight/>
  </button>}
  {picked&&<div className="lp-picked" role="group" aria-label="选件特写" data-part={selected.id} data-view={mode}>
   <div className="lp-identity" aria-live="polite">
    <b title={selected.label}>{selected.label||selected.id}</b>
    <small title={sizeOf(selected)}>{selected.id}　·　{socket&&({detail:'针床',lift:'保护盖已移开',covered:'已装保护盖',explode:'插座拆分'})[mode]||lane}</small>
   </div>
   {scope&&<button className="lp-source" data-source={hasDonor(selected)||exteriorPart(selected)?'sample':'target'} onClick={()=>show('source')}>{scopeName(selected)}</button>}
   {!scope&&confidence(selected,model)&&<button className="lp-source" data-source={['inferred','unknown'].includes(selected.level)?'sample':'target'}
    title="查看尺寸、证据和未核实的结构" onClick={()=>show('basis')} aria-haspopup="dialog">{confidence(selected,model)}<ChevronRight/></button>}
   <div className="lp-choice">
    {plate&&<button onClick={()=>show('packages')} aria-haspopup="dialog">丝印对照</button>}
    {socketOwner&&<button onClick={()=>pick(model.components.find(c=>c.id===socketOwner),'lift')}><Layers3/>拆盖看针床</button>}
    {socket&&<><button onClick={()=>pick(selected,'covered')} aria-pressed={mode==='covered'}><Layers3/>闭盖</button>
     <button onClick={()=>pick(selected,'lift')} aria-pressed={mode==='lift'||mode==='explode'}><MoveUpRight/>拆盖</button></>}
    {heat&&<button onClick={()=>pick(selected,'covered')} aria-pressed={mode==='covered'} title={'装回 '+heat.label}><Layers3/>装回</button>}
    {heat&&travels(heat)&&<button onClick={()=>pick(selected,'lift')} aria-pressed={mode==='lift'} title="沿已登记的分离方向抬起散热装甲"><MoveUpRight/>抬起</button>}
    <button onClick={()=>pick(selected,cartridge&&mode==='detail'?'outside':'detail')} aria-pressed={mode==='detail'||cartridge&&mode==='outside'} title={heat?'移开对应散热装甲，查看封装':cartridge&&mode==='detail'?'从主板边缘查看装机方向':cartridge&&mode==='outside'?'从内存侧查看装机方向':'装配位置特写'}><Focus/>{socket?'针床':heat?'去盖':cartridge?mode==='detail'?'板边侧':mode==='outside'?'内存侧':'竖插':'装配'}</button>
    {chip&&<button onClick={()=>pick(chip)} title={chip.label}><Layers3/>看芯片</button>}
    {exposed?<button onClick={()=>pick(selected,mode==='uncover'?'reverseCard':'uncover')} title="从扩展卡另一侧查看 M.2 插座"><Undo2/>翻面</button>:<button onClick={()=>pick(selected,'solo')} aria-pressed={mode==='solo'} title="单独查看零件"><Box/>{cartridge?(selected===plug.socket?'座体':'整卡'):'单件'}</button>}
    {cartridge&&<button onClick={()=>pick(selected,exposed?'solo':'uncover')} aria-pressed={exposed} title={exposed?'装回两片散热件':'移开扩展卡的两片散热件'}><Layers3/>{exposed?'合盖':'拆盖'}</button>}
    {!socket&&travels(motion)&&<button onClick={()=>pick(selected,'pull')} aria-pressed={mode==='pull'} title={'沿本帧指定方向分离　'+mm(Math.hypot(...motion.explode))+' mm'}><MoveUpRight/>{cartridge?'拔出':'分离'}</button>}
    {!socket&&(!heat||mode==='remove')&&model.components.length>1&&<button onClick={()=>pick(selected,mode==='remove'?'detail':'remove')} aria-pressed={mode==='remove'} title="拆下或装回此件">
     {mode==='remove'?<><Undo2/>装回</>:<><EyeOff/>{cartridge?'空槽':'拆下'}</>}</button>}
   </div>
   <button className="lp-icon" title="复制特写链接" aria-label="复制特写链接" onClick={copy}><Link2/></button>
   <button className="lp-icon" title="取消选中" aria-label="取消选中" onClick={()=>general()}><X/></button>
  </div>}
  {alert&&<div className="lp-message" role="status">{alert}</div>}
  {sample&&plate&&<button className="pc-mounted" onClick={()=>sampleFor('')}><EyeOff/>样片印字 · 仅供参考　返回实装</button>}
  {dialog==='packages'&&plates.length>0&&<PackageCompare plates={plates} start={plate?.id} close={()=>show('')} showModel={displayPackage} sampling={sample}/>}
  {dialog==='parts'&&<Finder model={model} selected={selected?.id} scope={scope} pick={p=>pick(p)} close={()=>show('')}/>}
  {dialog==='basis'&&picked&&<EvidenceDetails model={model} part={selected} stream={stream} close={()=>show('')}/>}
  {dialog==='source'&&scope&&<OriginDetails scope={scope} stream={stream} part={selected} close={()=>show('')}/>}
  {dialog==='link'&&<Popover label="复制特写链接" close={()=>show('')}>
    <input aria-label="特写链接" className="lp-url" readOnly value={share} onFocus={e=>e.target.select()}/>
   </Popover>}
 </>
}
