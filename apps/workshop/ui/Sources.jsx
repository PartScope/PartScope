import { $t, msgText } from '@partscope/i18n'
import {Billing} from './Billing'
import {CompareButtons,CompareInspector,CompareSources,CompareStyle,useCompareSources} from './SourceCompare'
import React,{useRef,useState,useEffect,useMemo} from 'react'
import {Files,BookOpen,Monitor,Search,RefreshCcw,ZoomIn,FileDown,PenLine,Check,ArrowRight,CircleHelp,FilePlus,Upload,FileText,Plus,Undo2,Trash2,Boxes,Scan,Crosshair,Link2,TriangleAlert,Download,ArrowLeft,ArrowUpRight,FileImage,ChevronRight,ChevronLeft,Database,Globe,Table2,CircuitBoard,Sparkles,ScanSearch,Microscope,ShieldCheck,X,Film,Play,Pause,Camera,Settings2,CloudDownload,ExternalLink,SearchCheck,ListFilter} from 'lucide-react'
import {useDesk,Button,IconBtn,Input,Numeric,Select,SourceSelect,Section,Modal,Pill,Main,Inspector,Next,Issues,fields,Tabs,SearchBox,useLoad,Note,Spinner,ShortSource,KeyVal,Toggle,Empty,Thumb,Ext,DownloadBtn} from './common'
import {fmt,get,post,docImage,sourceUrl,searchKey,when,byteLabel,searchURL} from './api'
import {Plane,useBitmap} from './Canvas'
import {AddFact} from './Specs'
import {matchedQuotes,paragraphs,searchPage} from '../lib/reader'
import {accessOf} from '../lib/access'
const modes={local:'本地文件',links:'公开链接',report:'检测报告',video:'视频取帧'}
const reportList={spd:'SPD / Thaiphoon',nvme:'NVMe identify',mp:'MP 只读报告'}
const formatLabels={image:'图像',pdf:'PDF',text:'正文',report:'报告',board:'点位'}
const guess=n=>/\.((ki)?cad|brd|bvr|gcd|kicad_pcb|bdv|fz|asc|zip|rar|7z)$/i.test(n)?'board':/\.(txt|md|html?|xml)$/i.test(n)?'spec':/\.pdf$/i.test(n)?'manual':/\.(jpg|jpeg|png|tiff?|webp|heic|avif)$/i.test(n)?'photo':''
const inferView=name=>/back|rear|bottom|反面|背面/i.test(name)?'back':/front|正面/i.test(name)?'front':/bare|裸板|拆解/i.test(name)?'bare':/detail|微距/i.test(name)?'detail':/angle|斜视/i.test(name)?'angle':/side|侧面/i.test(name)?'side':'other'
const guessFields={origin:'',url:'',role:'',owner:'own',view:'other',boardNo:'',revision:'',terms:'内部核对',batch:'',note:''}
export function OriginFields({m,set,kind,auto=false}){
 const {doc,policy}=useDesk(),bind=fields(m,set)
 const board=kind==='board'||m.role==='board'
 const report=kind==='report'
 const image=kind==='image'||['drawing','photo','teardown','clip'].includes(m.role)
 const owners=Object.entries(policy.owners).filter(([k])=>doc.sandbox||k!=='fixture')
 const roles=Object.entries(policy.roles).filter(([k])=>k!=='report'||report)
 return <div className="fields">
  {!report&&<Select label="资料用途" {...bind('role')} empty={auto?'按文件识别':undefined} options={roles} disabled={kind==='board'}/>}
  {!report&&<Select label="来源类别" {...bind('owner')} options={owners}/>}
  {(image||auto)&&!board&&!report&&<Select label="视角" {...bind('view')} options={policy.views}/>}
  {(!report||!auto)&&<Input label="批次代号" placeholder={msgText('workshop.optional')} disabled={report&&!auto} {...bind('batch')}/>}
  <Input wide label={report?'测量工具与取得说明':'来源机构或取得说明'} required={!m.url} placeholder={(report?msgText('workshop.forExampleNvmeCliRealHardwareRead'):msgText('workshop.selfShotManufacturerDownloadCenterOrDisassembly'))} {...bind('origin')}/>
  {!report&&<Input wide label="原始链接" type="url" placeholder="https://" {...bind('url')}/>}
  {board&&<><Input label="文件板号" {...bind('boardNo')}/><Input label="文件修订" {...bind('revision')}/></>}
  <Input wide label="使用范围" {...bind('terms')}/>
  <Input wide textarea rows={2} label="补充说明" {...bind('note')}/>
 </div>
}
function VideoSample({file,onFrame}){
 const el=useRef(),[src,setSrc]=useState(''),[hash,setHash]=useState(''),[duration,dur]=useState(0),[sec,seek]=useState(0),[msg,message]=useState('')
 useEffect(()=>{
  if(!file)return
  setHash('');message('');seek(0);dur(0)
  if(file.size>720*1024**2){message('单段视频超过 720 MB，请先截取片段');return}
  const url=URL.createObjectURL(file);setSrc(url);let valid=true
  file.arrayBuffer().then(b=>crypto.subtle.digest('SHA-256',b)).then(bytes=>{
   if(valid)setHash([...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,'0')).join(''))
  }).catch(()=>message('无法计算原片指纹'))
  return ()=>{URL.revokeObjectURL(url);valid=false}
 },[file])
 async function snap(){
  const v=el.current
  v.pause()
  const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight
  const seconds=v.currentTime
  c.getContext('2d').drawImage(v,0,0)
  const frame=await new Promise(r=>c.toBlob(r,'image/png'))
  if(!frame){message('此视频不能导出当前帧');return}
  onFrame({blob:frame,meta:{hash,seconds}})
 }
 return <div className="stack tight">
  {src&&<video controls muted src={src} ref={el} onLoadedMetadata={e=>dur(e.target.duration)} onTimeUpdate={e=>seek(e.target.currentTime)} onError={()=>message('浏览器无法解码这个片段')}/>}
  {msg&&<Note type="warn">{$t(msg)}</Note>}
  <div className="actions"><Numeric min="0" max={duration} step=".001" label="时间（秒）" value={Number(sec.toFixed(3))} onChange={val=>{if(el.current){el.current.pause();el.current.currentTime=+val;seek(+val)}}}/><Button kind="primary" disabled={!hash||!duration} onClick={snap} icon={Camera}>{msgText('workshop.takeCurrentFrame')}</Button></div>
  <p className="dim">{msgText('workshop.onlyStoreTheSelectedFramesTimePoints')}</p>
 </div>
}
function Intake({close,initialMode='local',isBoard,initialFiles=[],done,srcHint}){
 const {doc,base,run,busy,notify,policy}=useDesk()
 const [mode,change]=useState(initialMode)
 const start={...guessFields,...srcHint,role:isBoard?'board':srcHint?.role||'',owner:isBoard?'community':srcHint?.owner||'own'}
 const [m,set]=useState(start),bind=fields(m,set)
 const [reportKind,report]=useState(doc.category==='ram'?'spd':'nvme')
 const [files,setFiles]=useState(initialFiles),[frame,cut]=useState(),[progress,tick]=useState([]),[doing,setDoing]=useState(false)
 const [action,setAction]=useState('save')
 const fileInput=useRef()
 const single=files.length===1,local=mode!=='links',video=mode==='video',reports=mode==='report'
 const autoRole=single?guess(files[0].name):''
 const guessedRole=video?'clip':reports?'report':m.role||autoRole
 function accept(list){
  const files=[...list]
  if(!files.length)return
  if(files.length>65){notify('请每次选择最多 65 份资料','error');return}
  if(files[0].type.startsWith('video/')&&mode!=='video')change('video')
  setFiles(files);tick([]);cut(null)
  if(files.length===1){
   const role=guess(files[0].name)
   set(o=>({...o,role:role||o.role,view:inferView(files[0].name)}))
  }
 }
 function switchMode(v){
  if(doing)return
  change(v);tick([]);cut(null);setFiles([])
  set({...guessFields,owner:v==='links'?'maker':v==='report'?'measurement':'own',role:v==='video'?'clip':''})
 }
 const fileQueue=video&&frame?[new File([frame.blob],files[0].name.replace(/\.[^.]*$/,'')+'-'+frame.meta.seconds.toFixed(3)+'.png',{type:'image/png'})]:files
 async function submit(e){
  e.preventDefault()
  if(doing||busy)return
  if(!local){
   if(action==='save'){
    const r=await run('addLink',{link:{...m,role:m.role||'other',title:m.label||m.origin||m.url}})
    if(r){close();done(null,'links')}
   }else{
    const r=await run('fetch',{meta:{...m,role:m.role||undefined,origin:m.origin||new URL(m.url).hostname}})
    if(r){close();done(r.target)}
   }
   return
  }
  if(!files.length||video&&!frame)return
  setDoing(true)
  let last,good=0
  const rows=[]
  for(const f of fileQueue){
   const meta={...m,filename:f.name,label:single?m.label||undefined:undefined,role:guessedRole||guess(f.name)||undefined,
    view:m.view!=='other'?m.view:inferView(f.name),reportKind:reports?reportKind:undefined,frame:video?frame.meta:undefined}
   if(reports){meta.label=undefined;meta.owner='measurement';meta.url=''}
   try{
    const r=await run('source',{meta},f,{propagate:true,quiet:true})
    if(!r)throw Error('上传中断')
    last=r.target;good++
    rows.push({name:f.name,ok:true,text:r.message})
   }catch(e){rows.push({name:f.name,text:e.message});if(e.code==='STALE')break}
   tick([...rows])
  }
  setDoing(false)
  if(good===fileQueue.length){notify(single?rows[0].text:good+' 份资料处理完毕');close();done(last)}
  else if(last)done(last,'keep')
 }
 return <Modal title={msgText('workshop.addEvidence')} onClose={()=>{if(!doing)close()}}>
  <form className="stack" onSubmit={submit}>
   <Tabs options={modes} value={mode} onChange={switchMode}/>
   {local?<><input hidden type="file" key={mode} ref={fileInput} multiple={!video&&!reports} accept={video?'video/*':undefined} onChange={e=>accept(e.target.files)}/>
    <button type="button" className="drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();accept(e.dataTransfer.files)}} onClick={()=>fileInput.current.click()}>
     {video?<Film/>:reports?<Database/>:<Upload/>}
     <b>{(files.length?((single?$t(files[0].name):msgText('workshop.files', files.length))):msgText('workshop.selectAFileOrDragAndDrop'))}</b>
     <small>{(video?msgText('workshop.localVideoFormatsDecodableByBrowser'):(reports?msgText('workshop.jsonTextOrTableExportedFromDetection'):msgText('workshop.imagesPdfWebPagesTextPlainText')))}</small>
    </button>
    {guessedRole==='board'&&<Note>{msgText('workshop.youCanDirectlySelectAZipFile')}</Note>}
    {video&&single&&<VideoSample file={files[0]} onFrame={cut}/>}
    {video&&frame&&<Note type="ok">{msgText('builder.selected')} {$t(fmt(frame.meta.seconds,3))} {msgText('workshop.captureFrameAfterChangingTimePleaseRe')}</Note>}
    {reports&&<><div className="fields"><Select label="解析器" options={reportList} value={reportKind} onChange={report}/><Input label="批次代号" required placeholder={msgText('workshop.forExampleSampleA')} {...bind('batch')}/></div><Note>{msgText('workshop.onlyReadWhitelistedFieldsRetainCompleteFile')}</Note></>}
   </>:<><Tabs value={action} onChange={setAction} options={{save:'仅记录线索',fetch:'取得公开原件'}}/>
   <Note>{(action==='save'?msgText('workshop.savingALinkDoesNotConsiderThe'):msgText('workshop.collectOnlyFromSupportedHttpsPublicSources'))}</Note></>}
   {!reports&&(single||!local)&&<Input label={local?'资料标题':'线索名称'} required={!local&&action==='save'} placeholder={$t(files[0]?.name||'官方规格、拆解或同版点位图')} {...bind('label')}/>}
   <OriginFields m={{...m,role:guessedRole}} set={set} kind={reports?'report':null} auto={!reports}/>
   {progress.map((v,i)=><Note key={i} type={v.ok?'ok':'warn'}>{$t(v.name)} · {$t(v.text)}</Note>)}
   <Button type="submit" disabled={doing||!!busy||(local?(!files.length||video&&!frame):!m.url)} kind="primary">
    {(doing?msgText('workshop.archiving3', progress.length, fileQueue.length):(local?msgText('workshop.storeLocalDatabaseEntry'):(action==='save'?msgText('workshop.saveClue'):msgText('workshop.acquireAndParse'))))}
   </Button>
  </form>
 </Modal>
}
function Adjust({s,close}){
 const {run,doc,go,busy}=useDesk()
 const [m,set]=useState({...Object.fromEntries(Object.keys(guessFields).map(k=>[k,s[k]||''])),label:s.label})
 const [arming,arm]=useState(false)
 return <Modal title={msgText('workshop.editSourceInformation')} onClose={close}>
  <form className="stack" onSubmit={async e=>{e.preventDefault();if(await run('sourceInfo',{source:s.id,meta:m}))close()}}>
   <Input label="标题" required {...fields(m,set)('label')}/>
   <OriginFields {...{m,set,kind:s.format}}/>
   <div className="flexRow">
    {arming?<Button kind="danger" onClick={async()=>{if(await run('dropSource',{source:s.id})){close();go('sources')}}}>{msgText('workshop.confirmRemovingFromCurrentDatabase')}</Button>:
    <Button kind="plain" icon={Trash2} onClick={()=>arm(true)}>{msgText('workshop.removeFromCurrentProject')}</Button>}
    <Button kind="primary" type="submit" disabled={!!busy}>{msgText('workshop.saveSource')}</Button>
   </div>
   {arming&&<Note>{msgText('workshop.originalItemsWithReferencesCannotBeRemoved')}</Note>}
  </form>
 </Modal>
}
function Brain({s,page,close}){
 const {doc,base,run,busy,go}=useDesk()
 const [r,set]=useState(),[consent,allow]=useState(false),[working,start]=useState(false)
 const img=s.format==='image'
 useEffect(()=>{post('probe').then(set).catch(e=>set({error:e.message}))},[])
 const extract=async()=>{
  start(true)
  const next=await run('ai',{source:s.id,page,consent})
  start(false)
  if(next){close();go('facts')}
 }
 return <Modal title={msgText('workshop.aiAssistedVerification')} onClose={()=>{if(!working)close()}} narrow>
  <div className="stack">
   <div className="infoRow"><Sparkles/><div><b>{$t(base.requested)}</b><p>{msgText('workshop.oneInputCorrespondsToOneIndependentRead')}</p></div></div>
   <Billing result={r}/>
   {!r?<Spinner>{msgText('workshop.detectLocalCodexAppServer')}</Spinner>:r.error||!r.available||img&&r.image===false?
    <Note type="warn">{$t(r.error||'指定模型或图片能力暂不可用。请保留本机资料，稍后再试。')}</Note>:
    <Note type="ok">{msgText('workshop.modelAvailableIfLocalResultsAlreadyExist')}</Note>}
   <div className="comparisonBox"><KeyVal k="所选原件">{$t(s.label)}</KeyVal><KeyVal k="范围">{(img?msgText('workshop.aPreviewImageWithoutMetadata'):msgText('workshop.pageExtractBodyTextOnly', page))}</KeyVal>
    <KeyVal k="用途">{msgText('workshop.candidateValues')}{(img?msgText('workshop.atThePositionShownInTheDiagram'):msgText('workshop.withCitation'))}</KeyVal></div>
   {img&&<img className="aiThumb" src={'/api/projects/'+doc.id+'/source/'+s.id+'/image'} alt={msgText('workshop.imagesToBeProcessed')}/>}
   <p className="dim">{msgText('workshop.executionWillAccessTheModelViaYour')}</p>
   <Toggle checked={consent} onChange={allow}>{msgText('workshop.iHaveVerifiedTheScopeOfDocuments')}</Toggle>
   <Button icon={Sparkles} disabled={!consent||!!busy||!r?.available||img&&r?.image===false} kind="primary" onClick={extract}>{(working?msgText('workshop.extracting'):msgText('workshop.extractCandidates'))}</Button>
  </div>
 </Modal>
}
function Picture({url,selectText}){
 const {img,error}=useBitmap(url)
 if(!img)return error?<Empty title={msgText('workshop.readFailed')} desc={error}/>:<Spinner>{msgText('workshop.decodeImage')}</Spinner>
 return <Plane rect={{w:img.width,h:img.height}} pad={28} resetKey={url} draw={c=>{c.imageSmoothingQuality='high';c.drawImage(img,0,0)}}/>
}
function Reader({s,page,body,selectText}){
 const {doc,go}=useDesk()
 const quotes=useMemo(()=>matchedQuotes(body,doc.facts.filter(f=>f.source===s.id&&f.page===page)),[s.id,page,doc.facts,body])
 const [q,type]=useState(''),[mode,choose]=useState(quotes.length?'quotes':'all'),[length,more]=useState(60)
 const [anchor,point]=useState(-1)
 const textRef=useRef(),area=useRef()
 const needle=q.trim().slice(0,96)
 const results=useMemo(()=>searchPage(body,needle),[body,needle])
 const lines=useMemo(()=>paragraphs(body,quotes),[body,quotes])
 const active=needle?'results':quotes.length?mode:'all'
 useEffect(()=>{
  if(area.current&&anchor>=0){area.current.scrollIntoView({block:'center',behavior:'instant'})}
  else if(textRef.current)textRef.current.scrollTop=0
 },[active,needle,anchor])
 function jump(at){
  type('');choose('all');point(at);selectText('')
  more(Math.max(60,lines.findIndex(l=>l.end>at)+12))
 }
 function mark(){
  const sel=window.getSelection(),t=sel?.toString().trim()
  selectText(t&&body.includes(t)?t:'')
 }
 const rows=active==='results'?results:active==='quotes'?quotes:lines
 if(!body)return <Empty title={msgText('workshop.thisPageHasNoSearchableText')} desc="请打开原页，按图像核对。"/>
 return <><div className="readTools">
  <SearchBox value={q} placeholder={msgText('workshop.retrieveCurrentBodyText')} onChange={v=>{type(v.slice(0,96));point(-1);more(60);selectText('')}}/>
  {needle?<span className="dim">{results.length}{results.length===500?'+':''} {msgText('workshop.matchPlace')}</span>:quotes.length?<Tabs value={active} options={{quotes:'规格原文 '+quotes.length,all:'全文'}} onChange={v=>{choose(v);point(-1);more(60);selectText('')}}/>:<span className="dim">{body.length.toLocaleString()} {msgText('workshop.character')}</span>}
 </div>
 <div className="textSource" ref={textRef}>
  {!rows.length&&<p>{msgText('workshop.theCurrentMainTextDoesNotContain')}</p>}
  {rows.slice(0,length).map(({start,end,lo,hi,f},i)=>{
   const marked=anchor>=start&&anchor<end
   if(active==='all')return <p onMouseUp={mark} onTouchEnd={mark} className={marked?'readingTarget':''} ref={marked?area:null} key={i}>{$t(body.slice(start,end))}</p>
   return <article className="excerpt" key={i}>
    <header>{f&&<b>{$t(f.field)}</b>}<span>#{$t(start+1)} – {$t(end)}</span><span className="flex"/>{f&&<button className="link" onClick={()=>go('facts',f.id)}>{msgText('workshop.verifySpecifications2')}</button>}
     <button className="link" onClick={()=>jump(start)}>{msgText('workshop.context')} <ChevronRight size={14}/></button></header>
    <p onMouseUp={mark} onTouchEnd={mark}>{$t(needle?<>{$t(body.slice(lo,start))}<mark>{$t(body.slice(start,end))}</mark>{$t(body.slice(end,hi))}</>:body.slice(start,end))}</p>
   </article>
  })}
  {rows.length>length&&<Button kind="plain small" onClick={()=>more(n=>n+100)}>{msgText('workshop.continueReadingRemaining')} {rows.length-length} {msgText('workshop.segment')}</Button>}
 </div></>
}
function SourceDisplay({s,page,setPage,selectText,openImport}){
 const {doc,go}=useDesk()
 const [view,change]=useState('image')
 const textOnly=s?.format==='text'||s?.format==='report'||s?.format==='pdf'&&view==='text'
 const {value,error,pending}=useLoad(signal=>textOnly?get('projects/'+doc.id+'/source/'+s.id+'/page/'+page,signal):null,[s?.id,page,textOnly])
 if(!s)return <Empty title={msgText('workshop.addTheFirstSetOfOriginalMaterials')} desc="先从原厂手册或能看到型号标记的实拍图开始。也可以直接选取已登记的链接。" icon={FileImage}>
  <Button kind="primary" onClick={openImport}>{msgText('workshop.importLocalFiles')}</Button></Empty>
 if(s.board)return <div className="fileCard">
  <CircuitBoard size={45}/><strong>{$t(s.boardNo||s.board.format)}</strong>
  <p>{s.board.counts.references.toLocaleString()} {msgText('workshop.unitNumber2')} {s.board.counts.pads.toLocaleString()} {msgText('workshop.onePad')} {s.board.counts.nets.toLocaleString()} {msgText('workshop.aNetwork')}</p>
  <p>{$t(s.board.sourceNote)}</p>
  <Button kind="primary" icon={ArrowRight} onClick={()=>go('board',s.id)}>{msgText('workshop.openPointMap')}</Button>
 </div>
 return <>
 {s.format==='pdf'&&<div className="pdfMenu">
  <div className="actions">
   <IconBtn label="上一页" icon={ChevronLeft} disabled={page<=1} onClick={()=>setPage(page-1)}/>
   <input key={page} type="number" title={msgText('workshop.pageNumber')} defaultValue={page} min="1" max={s.pages} onKeyDown={e=>{if(e.key==='Enter')e.target.blur()}} onBlur={e=>{const n=Math.min(s.pages,Math.max(1,Math.floor(Number(e.target.value)||page)));e.target.value=n;setPage(n)}}/><span>/ {$t(s.pages)}</span>
   <IconBtn label="下一页" icon={ChevronRight} disabled={page>=s.pages} onClick={()=>setPage(page+1)}/></div>
  <Tabs value={view} onChange={change} options={{image:'原页',text:'正文'}}/>
 </div>}
 {textOnly?(pending?<Spinner/>:error?<Note type="warn">{$t(error)}</Note>:<Reader key={page} s={s} page={page} body={value?.text||''} selectText={selectText}/>):<Picture url={s.format==='pdf'?sourceUrl(doc.id,s.id,'pdf/'+page):docImage(doc.id,s)}/>}
 </>
}
function Links({add,take,selected}){
 const {doc,run,base,busy,notify,snap}=useDesk()
 const eligible=l=>base.allowedHosts.includes(new URL(l.url).hostname)
 const archived=l=>doc.sources.find(s=>s.url===l.url)
 const list=doc.links.filter(l=>eligible(l)&&!archived(l))
 const [batch,setBatch]=useState(null),[loading,load]=useState('')
 const [query,search]=useState('')
 const [events,setEvents]=useState({})
 const [armed,arm]=useState('')
 async function fetchOne(l){
  load(l.id)
  try{
   const r=await run('fetch',{link:l.id},null,{quiet:true,propagate:true})
   if(!r)return null
   setEvents(a=>({...a,[l.id]:{state:'saved',message:r.message}}))
   return r
  }catch(e){setEvents(a=>({...a,[l.id]:{state:'failed',message:e.message}}));return null}
  finally{load('')}
 }
 const getAll=async()=>{
  let n=0,success=0
  setBatch({n:0,max:list.length})
  for(const l of list){
   if(await fetchOne(l))success++
   n++;setBatch({n,max:list.length})
  }
  notify('本轮已保存 '+success+' 份，'+(n-success)+' 份未取得。',success===n?'ok':'error')
  setBatch(null)
 }
 return <div className="pageContent leads">
  <div className="leadBar">
   <SearchBox value={query} onChange={search} placeholder={msgText('workshop.filterBySourceAndVersionNumber')}/>
   <Button icon={CloudDownload} disabled={!!busy||!!batch||!list.length} onClick={getAll}>{(batch?$t(batch.n+' / '+batch.max):msgText('workshop.collectPendingDocuments', list.length))}</Button>
  </div>
  {!doc.links.length&&<Empty icon={Globe} title={msgText('workshop.noLinkYet')} desc="记录已知来源。清单也可以保留需要权限的论坛索引。">
   <Button kind="primary" onClick={()=>add({})}>{msgText('workshop.registerPublicLink')}</Button>
  </Empty>}
  {doc.links.filter(l=>searchKey(l.title+l.note+l.boardNo+l.url).includes(searchKey(query))).map(l=>{
   const ok=archived(l),can=eligible(l),last=events[l.id]||snap.attempts?.find(x=>x.link===l.url),access=accessOf(l)
   return <article className="lead paper" key={l.id}>
    <div className="leadHead"><span>{l.role==='board'?<CircuitBoard/>:l.role==='photo'?<FileImage/>:<BookOpen/>}</span>
     <div><Ext url={l.page||l.url}>{$t(l.title)}</Ext><small>{$t(new URL(l.url).hostname)} {$t(l.boardNo&&' · '+l.boardNo)} {$t(l.revision&&' · Rev '+l.revision)}</small></div>
     <Pill type={ok?'ok':!can?'sand':''}>{(ok?msgText('workshop.archived'):(can?msgText('workshop.pendingCollection'):$t(access?.label||'仅线索')))}</Pill>
    </div>
    {(access||l.note)&&<p className="dim">{$t(access?.info||l.note)}</p>}
    {access?.ref&&<Ext url={access.ref}>{$t(access.caption)}</Ext>}
    {last?.state==='failed'&&<Note type="warn">{$t(last.message)}</Note>}
    <div className="actions wrap">
     {can&&<Button icon={RefreshCcw} kind={ok?'plain':'primary'} onClick={()=>fetchOne(l)} disabled={!!batch||!!busy}>{(loading===l.id?msgText('workshop.collecting'):(ok?msgText('workshop.checkForUpdates'):(last?.state==='failed'?msgText('shell.retry'):msgText('workshop.acquireAndParse'))))}</Button>}
     {ok&&<Button onClick={()=>take(ok.id)}>{msgText('workshop.viewOriginal')}</Button>}
     {!can&&<Button icon={FilePlus} onClick={()=>add(l,true)}>{msgText('workshop.importOriginalAcquiredItems')}</Button>}
     <span className="flex"/>
     {armed===l.id?<Button kind="danger" onClick={()=>run('dropLink',{id:l.id})}>{msgText('workshop.confirmRemoval2')}</Button>:<IconBtn icon={Trash2} label="移除线索" onClick={()=>arm(l.id)}/>}
    </div>
   </article>
  })}
 </div>
}
function PdfSearch({s,setPage}){
 const [q,setQ]=useState(''),[t,setT]=useState('')
 const {doc}=useDesk()
 useEffect(()=>{const h=setTimeout(()=>setT(q.trim()),230);return ()=>clearTimeout(h)},[q])
 const {value,pending,error}=useLoad(signal=>t?get('projects/'+doc.id+'/source/'+s.id+'/search?q='+encodeURIComponent(t),signal):null,[t,s.id])
 return <div className="stack tight"><SearchBox value={q} onChange={setQ} placeholder={msgText('workshop.retrieveAllPagesOfTheManual')}/>
  {t&&(pending?<Spinner/>:error?<p>{$t(error)}</p>:value?.length?<div className="pdfMatches">{value.map(v=><button key={v.page} onClick={()=>{setPage(v.page);setQ('')}}><b>p.{$t(v.page)}</b><span>{$t(v.snippet)}</span></button>)}</div>:<p className="dim">{msgText('workshop.noTextFoundScanPageToView')}</p>)}
 </div>
}
export function Sources(){
 const {doc,snap,base,run,busy,policy,target,go,notify,setDrawer}=useDesk()
 const compare=useCompareSources(doc.id,snap.rev,target)
 const [selected,setSel]=useState(''),[page,setPage]=useState(1),[query,setQ]=useState(''),[folder,change]=useState(doc.sources.length?'files':'links')
 const view=compare.enabled?'compare':folder
 const switchView=v=>{
  if(v==='compare')return go('sources','compare')
  change(v)
  if(target==='compare'||target.startsWith('compare~')||target==='links')go('sources',v==='links'?'links':'')
 }
 const [modal,show]=useState(null),[drag,over]=useState(false),[filter,byType]=useState('all'),[quote,pick]=useState('')
 const close=()=>show(null)
 function take(id,mode){
  if(mode==='links'){change('links');return}
  change('files');pick('');setPage(1);setSel(id);setQ('');byType('all')
 }
 function add(hint={},isFile=false){
  const {role,view,owner,boardNo,revision,url,title}=hint
  const srcHint=hint.url?{role:role||'',view:view||'other',owner:owner||'maker',boardNo,revision,url,origin:new URL(url).hostname,label:title}:{}
  show({name:'intake',initialMode:isFile?'local':'links',srcHint})
 }
 useEffect(()=>{
  const [id,p]=target.split('~')
  const file=doc.sources.find(s=>s.id===id)
  if(file){take(id);if(+p>0&&+p<=file.pages)setPage(+p)}
  if(target==='add-board')show({name:'intake',isBoard:true})
  else if(target.startsWith('archive:')){
   const lead=doc.links.find(l=>l.id===target.slice(8))
   if(lead)add(lead,true)
  }
  else if(target==='links')change('links')
  else if(!target&&doc.sources.length)change('files')
 },[target])
 const available=doc.sources.filter(s=>(filter==='all'||filter===s.format)&&searchKey(s.label+' '+s.origin+' '+s.boardNo+' '+s.revision+' '+s.note).includes(searchKey(query)))
 const s=available.find(s=>s.id===selected)||available[0]
 const i=s?available.indexOf(s):-1
 const strip=useRef()
 useEffect(()=>{
  const row=strip.current,choice=row?.querySelector('[aria-pressed="true"]')
  if(!choice)return
  const a=row.getBoundingClientRect(),b=choice.getBoundingClientRect()
  if(b.left<a.left||b.right>a.right)row.scrollBy({left:(b.left+b.right-a.left-a.right)/2,behavior:'instant'})
 },[i,view,query,filter])
 const next=n=>{setSel(available[n].id);setPage(1);pick('')}
 const currentPage=Math.max(1,Math.min(s?.pages||1,page))
 useEffect(()=>{pick('')},[s?.id,currentPage,view])
 const changePage=n=>{setPage(n);pick('')}
 function selectText(text){pick(text.slice(0,900))}
 const newFile=()=>show({name:'intake'})
 const photo=s?.format==='image'
 const m=s?.format==='pdf'
 const url=s&&sourceUrl(doc.id,s.id,'original')
 const roleFile=doc.facts.filter(f=>f.source===s?.id)
 return <>
  <CompareStyle/>
  <Main title={msgText('workshop.evidenceLibrary')} className={compare.count?'hasComparison':''} actions={view==='compare'?<CompareButtons/>:<><Button icon={Link2} onClick={()=>add()}>{msgText('workshop.addLink')}</Button>
   <Button icon={Upload} kind="primary" onClick={newFile}>{msgText('workshop.importMaterials')}</Button></>}>
   <div className="sourceNav"><Tabs label="证据分类" options={{files:'已归档 '+doc.sources.length,links:'线索与采集 '+doc.links.length,
     ...(compare.count?{compare:'补充参考 '+compare.count}:{})}} value={view} onChange={switchView}/>
    {view==='files'&&<div className="actions"><SearchBox placeholder={msgText('workshop.byFilenameOrBoardNumber')} value={query} onChange={v=>{setQ(v);setPage(1);setSel('')}}/>
     <Select label={null} aria-label={msgText('workshop.fileFormat')} value={filter} onChange={v=>{byType(v);setPage(1);setSel('')}} options={{all:'全部',...formatLabels}}/></div>}</div>
   {view==='compare'?<CompareSources compare={compare}/>:view==='links'?<Links add={add} take={take}/>:<>
   <section className={'sourceDisplay '+(drag?'dragging':'')+(s?.board?' boardFile':'')} onDragEnter={()=>over(true)} onDragOver={e=>{e.preventDefault();over(true)}} onDragLeave={()=>over(false)} onDrop={e=>{
    e.preventDefault();over(false);const incoming=[...e.dataTransfer.files];if(incoming.length)show({name:'intake',initialFiles:incoming,initialMode:incoming[0].type.startsWith('video/')?'video':'local'})
   }}>
    <SourceDisplay key={s?.id||'empty'} s={s} page={currentPage} setPage={changePage} selectText={selectText} openImport={newFile}/>
    {!!quote&&!s?.quarantine&&<button className="captureText" onClick={()=>show({name:'fact'})}><Plus size={14}/>{msgText('workshop.useSelectedTextAsCandidate')}</button>}
   </section>
   {available.length>0&&<div className="sourceStrip"><IconBtn icon={ChevronLeft} label="上一份" disabled={i<=0} onClick={()=>next(i-1)}/>
    <div className="queue" ref={strip}>{available.map((v,idx)=><button key={v.id} title={$t(v.label)} aria-pressed={v.id===s?.id} onClick={()=>next(idx)}><Thumb s={v}/><small>{(v.quarantine?msgText('workshop.isolation'):(v.view&&v.view!=='other'?$t(policy.views[v.view]):$t(policy.roles[v.role])))}</small></button>)}</div>
    <IconBtn icon={ChevronRight} label="下一份" disabled={i>=available.length-1} onClick={()=>next(i+1)}/></div>}
   </>}
  </Main>
  {view==='compare'?<CompareInspector compare={compare}/>:view==='links'?<Inspector title={msgText('workshop.collectionRules')} footer={<Next/>}>
   <Section title={msgText('workshop.searchStrategy')}><p className="dim">{msgText('workshop.prioritizeOfficialSpecificationsManualsAndCorrespondingRevised')}</p><Ext url={searchURL(doc)}>{msgText('workshop.searchByModelNumber')}</Ext></Section>
   <Section title={msgText('workshop.obtainAndClean')}><p className="dim">{msgText('workshop.processOneAtATimeDeduplicateBy')}</p>
    <Note>{msgText('workshop.noAccountPasswordOrSiteLoginState')}</Note></Section>
   <Section title={msgText('workshop.resourceInspection')}><Issues max={4}/></Section>
  </Inspector>:s?<Inspector title={msgText('workshop.dataInformation')} tag={<IconBtn label="编辑来源" icon={PenLine} onClick={()=>show({name:'edit'})}/>} footer={
   <div className="stack tight">
    {s.board?<Button kind="primary" block icon={CircuitBoard} onClick={()=>go('board',s.id)}>{msgText('workshop.openPointMap')}</Button>:photo?
     <Button kind="primary" block icon={Crosshair} onClick={()=>go('align',s.id)}>{msgText('workshop.calibrateThisImage')}</Button>:
     m?<Button kind="primary" block icon={FileImage} onClick={async()=>{const r=await run('page',{source:s.id,page:currentPage});if(r)take(r.target)}} disabled={!!busy||s.quarantine}>{msgText('workshop.saveTheNumberTh')} {$t(currentPage)} {msgText('workshop.pageAsReferenceImage')}</Button>:
     <Button kind="primary" icon={ScanSearch} onClick={()=>go('facts',roleFile[0]?.id||'')} block>{msgText('workshop.verifySpecifications2')} {roleFile.length||''}</Button>}
    {!s.board&&!s.quarantine&&<div className="dualActions"><Button icon={Plus} onClick={()=>show({name:'fact'})}>{msgText('workshop.excerpt')}</Button>
     {s.format!=='report'?<Button icon={Sparkles} onClick={()=>show({name:'ai'})}>{msgText('workshop.aiExtraction')}</Button>:<Button icon={Database} onClick={()=>run('scan',{source:s.id})}>{msgText('workshop.localParsing')}</Button>}</div>}
   </div>}>
   <Section title={$t(s.label)}>
    <div className="actions wrap"><Pill>{$t(policy.roles[s.role])}</Pill><Pill>{$t(policy.owners[s.owner])}</Pill>{s.quarantine&&<Pill type="red">{msgText('workshop.isolated')}</Pill>}</div>
    {s.quarantine&&<Note type="warn">{$t(s.quarantine)} {msgText('workshop.noModelAdoptionOrSubmissionAllowedDuring')}</Note>}
    {m&&<PdfSearch key={s.id} s={s} setPage={changePage}/>}
    <KeyVal k="取得说明">{$t(s.origin)}</KeyVal>
    {s.container&&<><KeyVal k={s.container.type+' 中的文件'}>{$t(s.container.member)}</KeyVal>
     <details className="details"><summary>{msgText('workshop.archiveSha256')}</summary><p className="mono hash dim" style={{overflowWrap:'anywhere'}}>{s.container.hash}</p></details>
     {s.container.matched&&<Note type="ok">{msgText('workshop.matchesTheRegisteredCompressedPackageFingerprintBoard')}</Note>}</>}
    {s.url&&<Ext url={s.url}>{msgText('workshop.openSource')}</Ext>}
    <KeyVal k="归档时间">{$t(when(s.added))}</KeyVal>
    <KeyVal k="格式">{$t(formatLabels[s.format])} · {$t(byteLabel(s.bytes))}</KeyVal>
    {photo&&<><KeyVal k="视角">{$t(policy.views[s.view])}</KeyVal><KeyVal k="原始像素" mono>{$t(s.originalWidth)} × {$t(s.originalHeight)}</KeyVal></>}
    {s.frame&&<KeyVal k="取帧时间">{$t(s.frame.seconds)} s</KeyVal>}
    {s.parent&&<button className="link" onClick={()=>{take(s.parent.source);setPage(s.parent.page)}}>{msgText('workshop.goToOriginalFileAt')} {$t(s.parent.page)} {msgText('workshop.page')} <ArrowRight size={13}/></button>}
    {s.batch&&<KeyVal k="样本批次">{$t(s.batch)}</KeyVal>}
    <KeyVal k="使用范围">{$t(s.terms)}</KeyVal>
    {s.note&&<p className="dim">{$t(s.note)}</p>}
    <details className="details"><summary>{msgText('workshop.sha256Fingerprint')}</summary><code>{$t(s.originalHash||s.hash)}</code>{s.frame&&<><p>{msgText('workshop.originalFilm')}</p><code>{s.frame.hash}</code></>}</details>
   </Section>
   {!!roleFile.length&&<Section title={msgText('workshop.specificationRecords', roleFile.length)}><button className="link" onClick={()=>go('facts',roleFile[0].id)}>{msgText('workshop.reviewSpecificationsAgainstOriginalSentence')} <ArrowRight size={14}/></button></Section>}
   {s.extracted&&!s.quarantine&&<button className="link" onClick={()=>run('scan',{source:s.id})}><RefreshCcw size={14}/>{msgText('workshop.rerunLocalRules')}</button>}
   {!!s.links?.length&&<Section title={msgText('workshop.pageFileLinks')}>
    <details className="details"><summary>{msgText('atlas.view')} {s.links.length} {msgText('workshop.candidates')}</summary>
    <div className="linksSlim">{s.links.map((l,i)=><div key={i}><Ext url={l.url}>{$t(l.title||'图片 '+(i+1))}</Ext>
     <IconBtn label="添加链接" icon={Plus} onClick={()=>add({...l,owner:s.owner})}/></div>)}</div></details>
   </Section>}
   <Section><DownloadBtn url={url} name={s.id+(m?'.pdf':s.format==='image'?'.'+s.kind:s.board?'.txt':s.format==='report'?'.json':'.txt')}>{(s.format==='report'?msgText('workshop.exportCleaningReport'):msgText('workshop.downloadPrivateOriginal'))}</DownloadBtn></Section>
  </Inspector>:<Inspector title={msgText('workshop.resourceInspection')} footer={<Next/>}><Section title={msgText('workshop.pendingMaterials')}><Issues max={8}/></Section></Inspector>}
  {modal?.name==='intake'&&<Intake {...modal} done={take} close={close}/>}
  {modal?.name==='edit'&&s&&<Adjust s={s} close={close}/>}
  {modal?.name==='ai'&&s&&<Brain s={s} page={currentPage} close={close}/>}
  {modal?.name==='fact'&&s&&<AddFact initial={{source:s.id,page:currentPage,level:['fixture','measurement','maker'].includes(s.owner)?'verified':'observed',quote,batch:s.batch||''}} close={close} after={v=>go('facts',v)}/>}
 </>
}
