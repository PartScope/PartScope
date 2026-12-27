import { $t } from '@partscope/i18n'
import { useWorkCover, useInstalledProject } from './covers'
import PagedRow from './PagedRow'
import React,{useState,useEffect,useRef,useMemo} from 'react'
import {Check,Box,Boxes,Move,Camera,Trash2,CloudUpload,Upload,PanelRight,Focus,RotateCcw,ArrowRight,Eye,EyeOff,Plus,Minus,SlidersHorizontal,Sun,Image,ChevronRight,ChevronLeft,ChevronDown,Maximize,ZoomIn,ZoomOut,Scan,Settings2,Layers,CheckCheck,FileDigit,ScanEye,CircleDashed,Aperture,Microscope,MousePointer2,ExternalLink,ArrowUpRight} from 'lucide-react'
import {useDesk,Main,IconBtn,Button,Tabs,Input,SourceSelect,Inspector,Section,Note,Next,Issues,Stat,Empty,Pill,Spinner,ShortSource,KeyVal,Toggle,Modal,DownloadBtn,SearchBox} from './common'
import {projectUrl,docImage,fmt,viewOf,saveFile,byteLabel,nfmt,searchKey,when,post} from './api'
import {useVisible} from './visibility'
import {modes,mountStage,covers,withDisplay} from '../lib/stage'
import {TraceLayer,TraceInspector,useTrace} from './Trace'
import {ProofEntry,AssemblyProof} from './AssemblyProof'
import {SampleBuild} from './SampleBuild'
function payload(doc){
 const {width,height,depth}=doc.identity
 return {id:doc.id,hash:doc.model.hash,sku:doc.identity.sku,dimensions:{width:width||doc.model.summary.size[0],height:height||doc.model.summary.size[1],depth:depth||doc.model.summary.size[2]},
  components:doc.bom.parts.filter(p=>p.physical).map(p=>({...p,center:[p.x,p.y,p.z],size:[p.w,p.h,p.d],label:p.name}))}
}
function Importer({close}){
 const {doc,run,busy,snap,notify}=useDesk()
 const [sending,sent]=useState(false)
 async function draft(){
  sent(true)
  try{
   await post('live/'+doc.id+'/draft',{label:'预览 · '+file.name.slice(0,97)},file)
   close();location.hash='#live/'+doc.id
  }catch(e){notify(e.message,'error')}finally{sent(false)}
 }
 const [file,pick]=useState()
 const inFile=useRef()
 return <Modal title={$t("检入候选 GLB")} onClose={close}>
  <div className="stack">
   <input ref={inFile} hidden accept=".glb" type="file" onChange={e=>pick(e.target.files[0])}/>
   <button className="drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();pick(e.dataTransfer.files[0])}} onClick={()=>inFile.current.click()}>
    <Boxes/><b>{$t(file?file.name:'选择或拖入模型')}</b>
    <small>{$t(file?byteLabel(file.size):'静态 glTF 2.0 · GLB 单文件 · 至多 96 MB')}</small>
   </button>
   <Note>{$t("单位为米，正面朝 +Z。实体节点名称或 extras.partscopeId 与零件 ID 一致。保留法线，使用内嵌 PBR 材质和 PNG / JPEG 纹理。先应用实例、蒙皮和几何压缩前的原始网格。")}</Note>
   {doc.model&&<Note type="warn">{$t("将换入新候选。旧模型留在修订")} {$t(snap.rev)}{$t("。改变实体或材质后，需要重新对照和签核。")}</Note>}
   {import.meta.env.MODE==='studio'&&<Button disabled={!!busy||!file||sending} icon={Eye} onClick={draft}>{$t(sending?'正在发送…':'送至实时预览 · 保留当前修订')}</Button>}
   <Button kind="primary" disabled={!!busy||!file||sending} icon={Upload} onClick={async()=>{
    const r=await run('model',{filename:file.name},file)
    if(r)close()
   }}>{$t(busy?'正在检查…':'导入并校验')}</Button>
  </div>
 </Modal>
}
function DraftStatus({id}){
 const [latest,change]=useState(null)
 useEffect(()=>{
  if(import.meta.env.MODE!=='studio')return
  const stream=new EventSource('/api/live/'+encodeURIComponent(id)+'/events')
  stream.onmessage=e=>{const s=JSON.parse(e.data);if(s.id===id)change(s)}
  return ()=>stream.close()
 },[id])
 const q=latest?.id===id&&latest
 if(!q)return null
 const g=q.coverage
 return <div role="status" className="draftStatus">
  <b>{$t(q.draft?'制作中 · 尚未检入':q.phase==='writing'?'生成预览中':q.phase==='review'?'装配前核对':q.phase==='interrupted'?'构建中止':'等待第一帧')}</b>
  {g&&<span>{$t("部件组覆盖")} {$t(g.done)} / {$t(g.total)}{$t(g.next?'　待补 '+g.next:'')}</span>}
  <span>{$t(q.parts?'预览帧 '+q.seq+'　'+q.parts+' 个分组　':'')}{$t(q.label)}</span>
  <Button kind="ghost" icon={Eye} onClick={()=>location.hash='#live/'+id}>{$t("跟随建模预览")}</Button>
 </div>
}
function NoModel({open}){
 const {doc,go,tab,snap}=useDesk()
 const cover=useWorkCover(doc)
 const installed=useInstalledProject(doc.id)
 const pic=doc.sources.find(s=>s.format==='image'&&['front','angle','drawing'].includes(s.view))
 return <><Main title={$t(tab==='review'?'验收对照':'模型检入')} subtitle="检入 GLB 后，可逐件核对模型与零件清单。">
  <div className="emptyModel">
   {(pic||cover)?<figure><img src={pic?docImage(doc.id,pic):cover} alt={$t(doc.identity.name)}/><figcaption>{$t(pic?'资料库参考图':'模型包封面')}</figcaption></figure>:<Boxes size={74} strokeWidth={1.1}/>}
   <h2>{$t(doc.identity.name)}</h2><DraftStatus id={doc.id}/>
   <p>{$t(installed?'图鉴已有模型包，本项目尚未检入 GLB。':'本项目尚未检入 GLB。')}</p>
   <div className="actions wrap">
    {installed&&<a className="btn primary" href={'#'+doc.id}><Box size={16}/>{$t("查看图鉴模型")}</a>}
    <Button kind={installed?'':'primary'} icon={Upload} onClick={open}>{$t("导入 GLB")}</Button>
    <ProofEntry/><SampleBuild empty/>
    <Button icon={Layers} onClick={()=>go('bom')}>{$t("制作工单")}</Button></div>
  </div>
 </Main><Inspector title={$t("检入条件")} footer={<Button kind="primary" block icon={ArrowRight} onClick={()=>go('bom')}>{$t("整理零件与装配")}</Button>}>
  <Section title={$t("命名与坐标")}>
   <p className="dim">{$t("以外形中心为原点。GLB 单位为米，正面朝 +Z，+Y 向上。部件使用清单 ID，保持独立层级与实体厚度。")}</p>
   <KeyVal k="待匹配零件">{$t(snap.audit.metrics.parts+' 个')}</KeyVal>
   <a className="external" href="/manual/Blender制作.md" target="_blank" rel="noreferrer">{$t("查看制作说明")} <ArrowUpRight size={13}/></a>
  </Section>
  <Section title={$t("清单检查")}><Issues stage="bom"/></Section>
  <Section title={$t("检入检查")}><Issues stage="model" onFix={open}/></Section>
 </Inspector></>
}
function RiserCheck({doc}){
 const p=doc.bom.parts.find(q=>q.id==='DIMM2_CARD')
 const socket=doc.bom.parts.find(q=>q.id==='DIMM2')
 const result=doc.model.panel?.measured?.mount
 const seated=socket&&p?.parent===socket.id&&p.w<p.d&&Math.abs(p.x-socket.x)<.12
 const url='#live/'+encodeURIComponent(doc.id)+'/part/DIMM2_CARD?view='
 return <Section title={$t("Q-DIMM.2 装配")}>
  {!seated&&<Note type="warn">{$t("此检入版本将附件平放在主板上。请在实时预览中核对返修位置。")}</Note>}
  {seated&&result&&<>
   <KeyVal k="卡边中线">{$t('X '+result.contacts.axisX+' mm')}</KeyVal>
   <KeyVal k="两侧接点">{$t(result.contacts.rows.join(' + '))}</KeyVal>
   <KeyVal k="主板本体">{$t(result.hostHeight+' mm')}</KeyVal>
   <KeyVal k="装机总高">{$t(result.installedHeight+' mm')}</KeyVal>
   <p className="dim">{$t("按本版网格测量，插深和总高为照片推定。")}</p>
  </>}
  <div className="actions"><a className="link" href={url+'detail'}>{$t("看竖插")}</a><a className="link" href={url+'pull'}>{$t("拔出")}</a><a className="link" href={url+'remove'}>{$t("看空槽")}</a></div>
 </Section>
}
function ModelInfo({view,act,open,net}){
 const {doc,go,snap,policy,run,busy}=useDesk()
 const uploadProfile=useRef()
 const [q,set]=useState(''),[max,limit]=useState(60),[show,toggle]=useState(false)
 const m=doc.model.summary
 const p=doc.bom.parts.find(t=>t.id===view.target)
 const list=doc.bom.parts.filter(v=>v.physical&&searchKey(v.name+v.id+v.marking).includes(searchKey(q)))
 const problems=snap.audit.issues.filter(i=>i.stage==='model')
 return <Inspector title={$t(p?'部件特写':'模型检查')} tag={problems.length?<Pill type="sand">{problems.length} {$t("项待处理")}</Pill>:<Pill type="ok">{$t("几何检查通过")}</Pill>}
  footer={<div className="stack tight"><Next label="开始逐视角对照"/><Button kind="plain" icon={Upload} block onClick={open}>{$t("更换候选模型")}</Button></div>}>
  {!p&&<><ProofEntry/><SampleBuild act={act}/></>}
  {doc.bom.parts.some(q=>q.id==='DIMM2_CARD')&&<RiserCheck doc={doc}/>} 
  {doc.category==='board'&&!doc.sandbox&&<Section title={$t("主板交互定义")} action={<button className="link" disabled={!!busy} onClick={()=>uploadProfile.current?.click()}>{$t(doc.profile?'重新关联':'选择 JSON')}</button>}>
   <input hidden ref={uploadProfile} type="file" accept=".json" aria-label={$t("导入交互定义")} onChange={async e=>{const f=e.target.files[0];e.target.value='';if(f)await run('profile',{},f)}}/>
   {doc.profile?<p className="dim">{$t(doc.profile.parts)} {$t("个交互目标 ·")} {$t(doc.profile.modes)} {$t("套分配 ·")} {$t(doc.profile.paths)} {$t("组追踪 ·")} {$t(doc.profile.muxes)} {$t("组 MUX")}</p>:<p className="dim">{$t("关联 BoardUX 定义，核对镜头、链路、插槽遮罩与资源切换。")}</p>}
   {doc.stock&&<button className="link" onClick={()=>go('stock')}>{$t("公共器件 ·")} {$t(doc.stock.count)} {$t("处装配")} <ArrowRight size={14}/></button>}
  </Section>}
  {net?.show&&<TraceInspector {...{net,act}}/>}
  {p&&<Section title={$t(p.name)} action={<button className="link" onClick={()=>act('select','')}>{$t("取消选择")}</button>}>
   <div className="actions wrap"><Pill>{p.id}</Pill><Pill>{$t(policy.levels[p.level])}</Pill><Pill>{$t(policy.surfaces[p.material])}</Pill></div>
   <p className="dim">{$t(p.description||p.detail)}</p>
   {p.marking&&<KeyVal k="封装标识">{$t(p.marking)}</KeyVal>}
   <KeyVal k="毫米尺寸">{$t([p.w,p.h,p.d].join(' × '))}</KeyVal>
   <div className="dualActions"><Button icon={Focus} onClick={()=>act('focus',p.id)}>{$t("特写")}</Button><Button icon={EyeOff} onClick={()=>act('mute',p.id)}>{$t("隐藏")}</Button></div>
   <button className="link" onClick={()=>go('bom',p.id)}>{$t("在清单中核对")} <ArrowRight size={14}/></button>
  </Section>}
  {!!problems.length&&<Section title={$t("需修正")}><Issues stage="model" onFix={m=>m.target?go('bom',m.target):open()}/></Section>}
  {!p&&<Section title={$t(doc.model.name)}>
   <KeyVal k="外形">{$t(m.size.map(n=>fmt(n,3)).join(' × '))} mm</KeyVal>
   <div className="statGrid"><Stat label="关联实体">{$t(nfmt(Object.keys(snap.audit.mapped||{}).length))}</Stat><Stat label="三角面">{$t(nfmt(m.triangles))}</Stat></div>
   <button className="link" onClick={()=>toggle(!show)}>{$t("网格与材质")} <ChevronDown size={14}/></button>
   {show&&<><KeyVal k="文件大小">{$t(byteLabel(doc.model.bytes))}</KeyVal><KeyVal k="网格节点">{$t(String(m.nodes))}</KeyVal><KeyVal k="图像纹理">{$t(String(m.images))}</KeyVal>
   <KeyVal k="材质">{$t(String(m.materials.length))}</KeyVal>
   {m.materials.slice(0,60).map((q,i)=><div className="materialChip" key={i}><b>{$t(q.name||'材质 '+(i+1))}</b><small>{$t("金属")} {$t(fmt(q.metal))}　{$t("粗糙")} {$t(fmt(q.rough))}{$t(q.normal?'　法线':'')}{q.ao?'　AO':''}</small></div>)}</>}
  </Section>}
  {net&&!net.show&&<TraceInspector {...{net,act}}/>}
  <Section title={$t("可见性")} action={<button className="link" onClick={()=>act('restore')}>{$t("显示全部")}</button>}>
   <SearchBox value={q} onChange={set} placeholder={$t("筛选实体 ID 和名称")}/>
   <div className="meshList">{list.slice(0,max).map(x=>{
    const muted=view.muted?.includes(x.id)||view.view==='inside'&&covers.includes(x.kind)
    return <div key={x.id} className={(view.target===x.id?'on ':'')+(muted?'muted':'')}><button type="button" title={$t(x.name)} onClick={()=>act('select',x.id)}><b>{x.id}</b><span>{$t(x.name)}</span></button>
    <IconBtn icon={Focus} label={'特写 '+x.id} onClick={()=>act('focus',x.id)}/><IconBtn icon={muted?EyeOff:Eye} label={'切换可见性 '+x.id} onClick={()=>act('mute',x.id)}/></div>
   })}{list.length>max&&<button className="link" onClick={()=>limit(max+120)}>{$t("更多实体")}</button>}</div>
  </Section>
  <Section title={$t("摄影与光照")}><KeyVal k="等效焦距">67 mm</KeyVal><KeyVal k="影棚环境">{$t(view.ibl===null?'载入中':view.ibl?'HDR / PMREM':'备用灯光')}</KeyVal>
   <KeyVal k="色调映射">PBR Neutral</KeyVal>
   {!view.hdr&&<Note>{$t("当前设备使用兼容渲染，屏幕空间间接光未开启。")}</Note>}
  </Section>
 </Inspector>
}
function SignView({current,change,source,pick,author,setAuthor,capture,preview,openComparison}){
 const {doc,snap,policy,go,run,busy,notify}=useDesk()
 const [comment,note]=useState(''),[waiting,wait]=useState(false)
 const entries=Object.entries(policy.comparisons)
 const selected=doc.comparisons[current]
 const done=v=>doc.comparisons[v]?.digest===snap.audit.content
 const complete=entries.filter(([k])=>done(k)).length
 const refs=doc.sources.filter(s=>s.view===viewOf(current)&&s.format==='image')
 const disabled=busy||!source||!author.trim()||!comment.trim()||!preview||waiting
 const submit=async()=>{
  if(disabled)return
  wait(true)
  try{
   const bytes=await capture()
   const result=await run('compare',{source:source.id,view:current,by:author,note:comment,digest:snap.audit.content},bytes)
   if(result){
    note('')
    const next=entries.find(([v])=>v!==current&&!done(v))?.[0]
    if(next)change(next)
   }
  }catch(e){notify(e.message,'error')}
  finally{wait(false)}
 }
 return <Inspector title={$t("逐视角验收")} tag={<Pill type={complete===8?'ok':''}>{$t(complete)} / 8</Pill>} footer={<div className="stack tight">
  <Button kind="primary" icon={Check} disabled={disabled} block onClick={submit}>{$t(waiting?'正在渲染…':done(current)?'更新此视角':'通过并保存此视角')}</Button>
  <Next label="查看交付检查"/></div>}>
  <Section title={$t(policy.comparisons[current])}>
   <div className="viewList">{entries.map(([v,title])=><button id={'check-'+v} className={current===v?'on':''} key={v} onClick={()=>change(v)}>
    {done(v)?<Check size={14}/>:<CircleDashed size={14}/>}{$t(title)}</button>)}</div>
   {source?<><ShortSource s={source}/><button className="link" onClick={openComparison}>{$t("打开对照滑块")} <ArrowRight size={13}/></button></>:
    <Note type="warn">{$t("缺少")}{$t(policy.views[viewOf(current)])}{$t("参考。")}<button className="link" onClick={()=>go('sources')}>{$t("补充原图")}</button></Note>}
   {refs.length>1&&<SourceSelect label="实物对照" filter={s=>refs.includes(s)} value={source?.id} onChange={pick}/>}
  </Section>
  {selected&&<Section title={$t(done(current)?'上次核对':'对照已过期')}>
   <img className="savedShot" src={projectUrl(doc.id,'shot/'+current+'?r='+snap.rev)} alt={$t("原验收截图")}/>
   <p className="dim">{$t(selected.note)}</p><small className="subtle">{$t(selected.by)}　·　{$t(when(selected.at))}</small>
  </Section>}
  <Section title={$t("记录结论")}>
   <Input label="核对人" value={author} onChange={setAuthor} placeholder={$t("姓名或代号")}/>
   <Input textarea label="所见差异与结论" rows={4} value={comment} onChange={note} placeholder={$t("核对结构、比例、材料和动作反馈")}/>
   <p className="dim">{$t("确认当前视角与实物一致后再通过。此操作会保存当前画面。后续修改会使对照失效。")}</p>
  </Section>
 </Inspector>
}
function Wipe({data,close}){
 const [t,move]=useState(50),[mode,switchMode]=useState('wipe')
 const [scale,setScale]=useState(1),[dx,X]=useState(0),[dy,Y]=useState(0)
 useEffect(()=>()=>URL.revokeObjectURL(data.shot),[data.shot])
 return <Modal className="compareModal" title={$t("实物与候选对照")} onClose={close}>
  <div className="stack">
   <div className="flexRow"><Tabs value={mode} onChange={switchMode} options={{wipe:'滑动对照',pair:'并排查看'}}/>
    <button className="link" onClick={()=>{X(0);Y(0);setScale(1);move(50)}}>{$t("还原位置")}</button></div>
   <div className={'wipe '+mode}>
    <div><img src={data.source} alt={$t("实物参考")} style={{transform:'translate('+dx+'%,'+dy+'%) scale('+scale+')'}}/></div>
    <div style={mode==='wipe'?{clipPath:'inset(0 0 0 '+t+'%)'}:null}><img src={data.shot} alt={$t("实时渲染")}/></div>
    <span>{$t("参考")}</span><span>{$t("渲染")}</span>
    {mode==='wipe'&&<><b style={{left:t+'%'}}/><input aria-label={$t("参考与模型分割位置")} min="0" max="100" step=".1" value={t} type="range" onChange={e=>move(+e.target.value)}/></>}
   </div>
   <div className="sliders">
    <label>{$t("参考大小")} <input value={scale} min=".3" max="3" step=".005" type="range" onChange={e=>setScale(+e.target.value)}/></label>
    <label>{$t("水平")} <input value={dx} min="-75" max="75" step=".1" type="range" onChange={e=>X(+e.target.value)}/></label>
    <label>{$t("垂直")} <input value={dy} min="-75" max="75" step=".1" type="range" onChange={e=>Y(+e.target.value)}/></label>
   </div>
   <p className="dim">{$t("拖动分界线。这里只改变查看位置，毫米配准与验收原图保持不变。")}</p>
  </div>
 </Modal>
}
function Studio({open}){
 const visible=useVisible()
 const {doc,tab,target,snap,notify,busy,policy}=useDesk(),review=tab==='review'
 const stage=useRef(),node=useRef()
 const [view,status]=useState({view:'angle',amount:0,ev:0})
 const [setup,tune]=useState(false),[comparison,setComparison]=useState(),[issue,warn]=useState('')
 const [author,setAuthor]=useState('')
 const [arm,setArm]=useState(review&&Object.hasOwn(modes,target)?target:review?'front':target?.startsWith('net:')?'inside':'angle')
 const [refId,setRef]=useState('')
 const pending=useRef(arm)
 const data=useMemo(()=>withDisplay(payload(doc),snap.display),[snap.audit.content,snap.display?.edition])
 const im=doc.factory?.imprint
 const url=im?.model&&im.asset===doc.model.hash&&im.asset===doc.factory.receipt?.asset?'/api/factory/'+doc.id+'/print?hash='+im.model:projectUrl(doc.id,'model?hash='+doc.model.hash)
 const act=(...args)=>stage.current?.act(...args)
 const net=useTrace(view,act,review)
 const source=doc.sources.find(s=>s.id===refId&&s.format==='image'&&s.view===viewOf(arm))||doc.sources.find(s=>s.format==='image'&&!s.quarantine&&s.view===viewOf(arm))
 const ready=!!view.loaded&&view.progress==='ready'&&view.ibl!==null
 const change=m=>{pending.current=m;setArm(m);setRef('');act('view',m);tune(false)}
 useEffect(()=>{
  if(!visible){status(v=>({...v,loaded:false,progress:'loading'}));return}
  let mounted=true,initialized=false
  try{
   stage.current=mountStage(node.current,url,data,v=>{
    if(!mounted)return
    status(v)
    if(v.loaded&&!initialized){
     initialized=true
     if(target&&data.components.some(p=>p.id===target))act('focus',target)
     else act('view',pending.current)
    }
   })
  }catch(e){warn('此浏览器无法打开 WebGL 2。请启用硬件加速后重试。')}
  return ()=>{mounted=false;stage.current?.close();stage.current=null}
 },[url,snap.audit.content,data.edition,visible])
 useEffect(()=>{if(review&&Object.hasOwn(modes,target)&&target!==arm)change(target)},[target])
 const save=async()=>{try{saveFile(await stage.current.capture(),doc.id+'-'+view.view+'.png')}catch(e){notify(e.message,'error')}}
 const wipe=async()=>{
  if(!ready||!source)return
  const current=stage.current
  try{
   const bytes=await current.capture()
   if(current===stage.current)setComparison({source:docImage(doc.id,source),shot:URL.createObjectURL(bytes)})
  }
  catch(e){notify(e.message,'error')}
 }
 const error=issue||view.error
 const selected=doc.bom.parts.find(p=>p.id===view.target)
 const showModel=!(view.view==='inside'&&!data.components.some(p=>covers.includes(p.kind)))
 const suitable=ready&&view.view===arm&&(!review||view.clay===(arm==='clay')&&(arm==='explode'?view.amount>.1:view.amount===0))
 return <>
  <Main className="modelWork">
   <div className="modelBar">
    <PagedRow name="模型视角" className="views" current={review?arm:view.view}>{Object.entries(modes).map(([key,label])=><button key={key} aria-pressed={(review?arm:view.view)===key} onClick={()=>change(key)}>{$t(label)}</button>)}</PagedRow>
    <div className="actions"><IconBtn label="摄影设置" icon={SlidersHorizontal} active={setup} onClick={()=>tune(!setup)}/><IconBtn label="导出 PNG" icon={Camera} disabled={!ready} onClick={save}/></div>
   </div>
   <div className={'studioSurface'+(view.paper?' paperMode':'')}>
    <div className="studioCanvas" data-ready={ready} data-print={data.print?.model} data-finish={data.edition} ref={node}/>
    <TraceLayer net={net} stage={stage} ready={ready}/>
    <div className="mapRibbon"><div><small>{$t(doc.sandbox?'CALIBRATION / 校验演练':'STUDIO / 候选模型')}</small>
    <b>{$t(selected?.name||doc.identity.name)}</b></div>
    <div className="mapScale">{$t(doc.model.summary.size.join(' × '))} mm</div></div>
    {error?<div className="stageStatus" role="alert">{$t(error)}</div>:!view.loaded?<div className="stageStatus"><Spinner>{$t("读取 GLB 与场景材质")}</Spinner></div>:null}
    {setup&&<div className="pop studioOptions stack">
     <div className="flexRow"><b>{$t("影棚设置")}</b><button className="link" onClick={()=>act('reset')}>{$t("重置")}</button></div>
     <div className="stack tight"><KeyVal k="曝光">{$t(fmt(view.ev,1))} EV</KeyVal><input aria-label={$t("曝光调整")} type="range" min="-2" max="2" step=".1" value={view.ev} onChange={e=>act('ev',e.target.value)}/></div>
     <Toggle checked={view.ao} disabled={!view.hdr} onChange={v=>act('ao',v)}>{$t("接触遮蔽")}</Toggle>
     <Toggle checked={view.gi} disabled={!view.hdr} onChange={v=>act('gi',v)}>{$t("屏幕空间间接光")}</Toggle>
     <Toggle checked={view.clay} onChange={v=>act('clay',v)}>{$t("去纹理")}</Toggle>
     <Toggle checked={view.paper} onChange={v=>act('paper',v)}>{$t("浅色影棚")}</Toggle>
    </div>}
    {review&&source&&<button className="compareThumb" aria-label={$t("对照滑块")} onClick={wipe} disabled={!ready}><img src={docImage(doc.id,source)} alt={$t("实物对照")}/><span><ScanEye size={14}/>{$t("对照滑块")}</span></button>}
    {!review&&<div className="lensTag"><Aperture size={14}/>67 mm <i/>{view.ibl?'HDR':'STUDIO'} <i/>{$t(modes[view.view])}</div>}
    <div className="planeNav">
     <IconBtn label="拉远" onClick={()=>act('zoom',1.22)} icon={Minus}/><IconBtn label="靠近" onClick={()=>act('zoom',.81)} icon={Plus}/>
     <i/><IconBtn label="重置视图" onClick={()=>{if(review)change(arm);else act('reset')}} icon={RotateCcw}/>
    </div>
   </div>
   {review&&!suitable&&ready&&<Note type="warn">{$t("视图已偏离当前核对项目。")}<button className="link" onClick={()=>change(arm)}>{$t("还原核对视角")}</button></Note>}
   <div className="modelFoot">
    <div className="explode"><Layers size={16}/><span>{$t("分解")}</span><input type="range" aria-label={$t("分解程度")} min="0" max="1" step=".01" value={view.amount} onChange={e=>act('explode',e.target.value)}/><b>{Math.round(view.amount*100)}%</b></div>
    <span className="subtle">{$t(!showModel?'未标记外壳，请核对内层结构':view.target?'已选 '+view.target+' · 双击查看特写':'拖动旋转 · 滚轮缩放 · 双击特写')}</span>
   </div>
  </Main>
  {review?<SignView key={arm} current={arm} change={change} source={source} pick={setRef} author={author} setAuthor={setAuthor} preview={suitable} capture={()=>stage.current.capture()} openComparison={wipe}/>:<ModelInfo {...{view,act,open,net}}/>}
  {comparison&&<Wipe data={comparison} close={()=>setComparison(null)}/>}
 </>
}
export default function Model(){
 const {doc,tab,target}=useDesk(),[show,display]=useState(false)
 if(tab==='model'&&target==='proof')return <AssemblyProof/>
 const open=()=>display(true)
 return <>{doc.model?<Studio open={open}/>:<NoModel open={open}/>}{show&&<Importer close={()=>display(false)}/>}</>
}
