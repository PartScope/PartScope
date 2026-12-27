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
  {(!report||!auto)&&<Input label="批次代号" placeholder="选填" disabled={report&&!auto} {...bind('batch')}/>}
  <Input wide label={report?'测量工具与取得说明':'来源机构或取得说明'} required={!m.url} placeholder={report?'例如 nvme-cli 实机读取':'自摄、厂商下载中心或拆解文章署名'} {...bind('origin')}/>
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
  {msg&&<Note type="warn">{msg}</Note>}
  <div className="actions"><Numeric min="0" max={duration} step=".001" label="时间（秒）" value={Number(sec.toFixed(3))} onChange={val=>{if(el.current){el.current.pause();el.current.currentTime=+val;seek(+val)}}}/><Button kind="primary" disabled={!hash||!duration} onClick={snap} icon={Camera}>取当前帧</Button></div>
  <p className="dim">只把所选画面、时间点和原片指纹存入资料库。原视频在浏览器内处理。</p>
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
 return <Modal title="添加证据" onClose={()=>{if(!doing)close()}}>
  <form className="stack" onSubmit={submit}>
   <Tabs options={modes} value={mode} onChange={switchMode}/>
   {local?<><input hidden type="file" key={mode} ref={fileInput} multiple={!video&&!reports} accept={video?'video/*':undefined} onChange={e=>accept(e.target.files)}/>
    <button type="button" className="drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();accept(e.dataTransfer.files)}} onClick={()=>fileInput.current.click()}>
     {video?<Film/>:reports?<Database/>:<Upload/>}
     <b>{files.length?(single?files[0].name:files.length+' 份文件'):'选择文件或拖放到这里'}</b>
     <small>{video?'本机视频 · 浏览器可解码的格式':reports?'由检测工具导出的 JSON、文本或表格':'图片、PDF、网页、文本、明文 GenCAD、KiCad PCB、点位压缩包或 CSV · 每份 64 MB 内'}</small>
    </button>
    {guessedRole==='board'&&<Note>可直接选择只含一份点位文件的 ZIP。RAR 和 7z 需要本机 bsdtar 支持。工坊保留工程文件和压缩包指纹，忽略包内无关内容。</Note>}
    {video&&single&&<VideoSample file={files[0]} onFrame={cut}/>}
    {video&&frame&&<Note type="ok">已选 {fmt(frame.meta.seconds,3)} 秒处画面。更改时间后请重新取帧。</Note>}
    {reports&&<><div className="fields"><Select label="解析器" options={reportList} value={reportKind} onChange={report}/><Input label="批次代号" required placeholder="例如 样本 A" {...bind('batch')}/></div><Note>仅读取白名单字段，保留完整文件指纹，不保存原始报告正文。请先检查报告未夹带个人信息。</Note></>}
   </>:<><Tabs value={action} onChange={setAction} options={{save:'仅记录线索',fetch:'取得公开原件'}}/>
   <Note>{action==='save'?'保存链接不会将内容视为已验证资料。':'只采集支持的 HTTPS 公开来源。需要授权的附件请在取得原件后本地导入。'}</Note></>}
   {!reports&&(single||!local)&&<Input label={local?'资料标题':'线索名称'} required={!local&&action==='save'} placeholder={files[0]?.name||'官方规格、拆解或同版点位图'} {...bind('label')}/>}
   <OriginFields m={{...m,role:guessedRole}} set={set} kind={reports?'report':null} auto={!reports}/>
   {progress.map((v,i)=><Note key={i} type={v.ok?'ok':'warn'}>{v.name} · {v.text}</Note>)}
   <Button type="submit" disabled={doing||!!busy||(local?(!files.length||video&&!frame):!m.url)} kind="primary">
    {doing?'正在归档 '+progress.length+' / '+fileQueue.length:local?'存入本机资料库':action==='save'?'保存线索':'取得并解析'}
   </Button>
  </form>
 </Modal>
}
function Adjust({s,close}){
 const {run,doc,go,busy}=useDesk()
 const [m,set]=useState({...Object.fromEntries(Object.keys(guessFields).map(k=>[k,s[k]||''])),label:s.label})
 const [arming,arm]=useState(false)
 return <Modal title="编辑来源信息" onClose={close}>
  <form className="stack" onSubmit={async e=>{e.preventDefault();if(await run('sourceInfo',{source:s.id,meta:m}))close()}}>
   <Input label="标题" required {...fields(m,set)('label')}/>
   <OriginFields {...{m,set,kind:s.format}}/>
   <div className="flexRow">
    {arming?<Button kind="danger" onClick={async()=>{if(await run('dropSource',{source:s.id})){close();go('sources')}}}>确认移出当前资料库</Button>:
    <Button kind="plain" icon={Trash2} onClick={()=>arm(true)}>移出当前项目</Button>}
    <Button kind="primary" type="submit" disabled={!!busy}>保存来源</Button>
   </div>
   {arming&&<Note>有引用的原件无法移除。可从项目历史恢复未使用的资料。</Note>}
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
 return <Modal title="AI 辅助核对" onClose={()=>{if(!working)close()}} narrow>
  <div className="stack">
   <div className="infoRow"><Sparkles/><div><b>{base.requested}</b><p>一个输入对应一条独立的只读临时对话</p></div></div>
   <Billing result={r}/>
   {!r?<Spinner>检测本机 Codex App Server</Spinner>:r.error||!r.available||img&&r.image===false?
    <Note type="warn">{r.error||'指定模型或图片能力暂不可用。请保留本机资料，稍后再试。'}</Note>:
    <Note type="ok">模型可用。若已有本机结果，会复用并去重。</Note>}
   <div className="comparisonBox"><KeyVal k="所选原件">{s.label}</KeyVal><KeyVal k="范围">{img?'一张去除元数据的预览图':'第 '+page+' 页 · 仅提取正文'}</KeyVal>
    <KeyVal k="用途">候选值{img?'与图中位置':'与引文'}</KeyVal></div>
   {img&&<img className="aiThumb" src={'/api/projects/'+doc.id+'/source/'+s.id+'/image'} alt="将要处理的图像"/>}
   <p className="dim">执行会通过你当前的 Codex 配置访问模型，可能产生用量。请确认资料允许此用途。不附加其他报告、点位文件或历史消息。模型回复不会自动通过验收。</p>
   <Toggle checked={consent} onChange={allow}>我已核对资料范围，允许本次处理</Toggle>
   <Button icon={Sparkles} disabled={!consent||!!busy||!r?.available||img&&r?.image===false} kind="primary" onClick={extract}>{working?'提取中…':'提取候选'}</Button>
  </div>
 </Modal>
}
function Picture({url,selectText}){
 const {img,error}=useBitmap(url)
 if(!img)return error?<Empty title="读取失败" desc={error}/>:<Spinner>解码图像</Spinner>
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
 if(!body)return <Empty title="本页没有可检索文字" desc="请打开原页，按图像核对。"/>
 return <><div className="readTools">
  <SearchBox value={q} placeholder="检索当前正文" onChange={v=>{type(v.slice(0,96));point(-1);more(60);selectText('')}}/>
  {needle?<span className="dim">{results.length}{results.length===500?'+':''} 处匹配</span>:quotes.length?<Tabs value={active} options={{quotes:'规格原文 '+quotes.length,all:'全文'}} onChange={v=>{choose(v);point(-1);more(60);selectText('')}}/>:<span className="dim">{body.length.toLocaleString()} 字符</span>}
 </div>
 <div className="textSource" ref={textRef}>
  {!rows.length&&<p>当前正文里没有这段文字。</p>}
  {rows.slice(0,length).map(({start,end,lo,hi,f},i)=>{
   const marked=anchor>=start&&anchor<end
   if(active==='all')return <p onMouseUp={mark} onTouchEnd={mark} className={marked?'readingTarget':''} ref={marked?area:null} key={i}>{body.slice(start,end)}</p>
   return <article className="excerpt" key={i}>
    <header>{f&&<b>{f.field}</b>}<span>#{start+1} – {end}</span><span className="flex"/>{f&&<button className="link" onClick={()=>go('facts',f.id)}>核对规格</button>}
     <button className="link" onClick={()=>jump(start)}>上下文 <ChevronRight size={14}/></button></header>
    <p onMouseUp={mark} onTouchEnd={mark}>{needle?<>{body.slice(lo,start)}<mark>{body.slice(start,end)}</mark>{body.slice(end,hi)}</>:body.slice(start,end)}</p>
   </article>
  })}
  {rows.length>length&&<Button kind="plain small" onClick={()=>more(n=>n+100)}>继续阅读 · 剩余 {rows.length-length} 段</Button>}
 </div></>
}
function SourceDisplay({s,page,setPage,selectText,openImport}){
 const {doc,go}=useDesk()
 const [view,change]=useState('image')
 const textOnly=s?.format==='text'||s?.format==='report'||s?.format==='pdf'&&view==='text'
 const {value,error,pending}=useLoad(signal=>textOnly?get('projects/'+doc.id+'/source/'+s.id+'/page/'+page,signal):null,[s?.id,page,textOnly])
 if(!s)return <Empty title="添加第一份原始资料" desc="先从原厂手册或能看到型号标记的实拍图开始。也可以直接选取已登记的链接。" icon={FileImage}>
  <Button kind="primary" onClick={openImport}>导入本机文件</Button></Empty>
 if(s.board)return <div className="fileCard">
  <CircuitBoard size={45}/><strong>{s.boardNo||s.board.format}</strong>
  <p>{s.board.counts.references.toLocaleString()} 个位号 · {s.board.counts.pads.toLocaleString()} 个焊盘 · {s.board.counts.nets.toLocaleString()} 个网络</p>
  <p>{s.board.sourceNote}</p>
  <Button kind="primary" icon={ArrowRight} onClick={()=>go('board',s.id)}>打开点位图</Button>
 </div>
 return <>
 {s.format==='pdf'&&<div className="pdfMenu">
  <div className="actions">
   <IconBtn label="上一页" icon={ChevronLeft} disabled={page<=1} onClick={()=>setPage(page-1)}/>
   <input key={page} type="number" title="页码" defaultValue={page} min="1" max={s.pages} onKeyDown={e=>{if(e.key==='Enter')e.target.blur()}} onBlur={e=>{const n=Math.min(s.pages,Math.max(1,Math.floor(Number(e.target.value)||page)));e.target.value=n;setPage(n)}}/><span>/ {s.pages}</span>
   <IconBtn label="下一页" icon={ChevronRight} disabled={page>=s.pages} onClick={()=>setPage(page+1)}/></div>
  <Tabs value={view} onChange={change} options={{image:'原页',text:'正文'}}/>
 </div>}
 {textOnly?(pending?<Spinner/>:error?<Note type="warn">{error}</Note>:<Reader key={page} s={s} page={page} body={value?.text||''} selectText={selectText}/>):<Picture url={s.format==='pdf'?sourceUrl(doc.id,s.id,'pdf/'+page):docImage(doc.id,s)}/>}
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
   <SearchBox value={query} onChange={search} placeholder="筛选来源与版号"/>
   <Button icon={CloudDownload} disabled={!!busy||!!batch||!list.length} onClick={getAll}>{batch?batch.n+' / '+batch.max:'采集待取的 '+list.length+' 份'}</Button>
  </div>
  {!doc.links.length&&<Empty icon={Globe} title="还没有链接" desc="记录已知来源。清单也可以保留需要权限的论坛索引。">
   <Button kind="primary" onClick={()=>add({})}>登记公开链接</Button>
  </Empty>}
  {doc.links.filter(l=>searchKey(l.title+l.note+l.boardNo+l.url).includes(searchKey(query))).map(l=>{
   const ok=archived(l),can=eligible(l),last=events[l.id]||snap.attempts?.find(x=>x.link===l.url),access=accessOf(l)
   return <article className="lead paper" key={l.id}>
    <div className="leadHead"><span>{l.role==='board'?<CircuitBoard/>:l.role==='photo'?<FileImage/>:<BookOpen/>}</span>
     <div><Ext url={l.page||l.url}>{l.title}</Ext><small>{new URL(l.url).hostname} {l.boardNo&&' · '+l.boardNo} {l.revision&&' · Rev '+l.revision}</small></div>
     <Pill type={ok?'ok':!can?'sand':''}>{ok?'已归档':can?'待采集':access?.label||'仅线索'}</Pill>
    </div>
    {(access||l.note)&&<p className="dim">{access?.info||l.note}</p>}
    {access?.ref&&<Ext url={access.ref}>{access.caption}</Ext>}
    {last?.state==='failed'&&<Note type="warn">{last.message}</Note>}
    <div className="actions wrap">
     {can&&<Button icon={RefreshCcw} kind={ok?'plain':'primary'} onClick={()=>fetchOne(l)} disabled={!!batch||!!busy}>{loading===l.id?'采集中':ok?'检查更新':last?.state==='failed'?'重试':'取得并解析'}</Button>}
     {ok&&<Button onClick={()=>take(ok.id)}>查看原件</Button>}
     {!can&&<Button icon={FilePlus} onClick={()=>add(l,true)}>导入取得的原件</Button>}
     <span className="flex"/>
     {armed===l.id?<Button kind="danger" onClick={()=>run('dropLink',{id:l.id})}>确认移除</Button>:<IconBtn icon={Trash2} label="移除线索" onClick={()=>arm(l.id)}/>}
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
 return <div className="stack tight"><SearchBox value={q} onChange={setQ} placeholder="检索手册所有页"/>
  {t&&(pending?<Spinner/>:error?<p>{error}</p>:value?.length?<div className="pdfMatches">{value.map(v=><button key={v.page} onClick={()=>{setPage(v.page);setQ('')}}><b>p.{v.page}</b><span>{v.snippet}</span></button>)}</div>:<p className="dim">未找到文字。扫描页可查看原始页面。</p>)}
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
  <Main title="证据库" className={compare.count?'hasComparison':''} actions={view==='compare'?<CompareButtons/>:<><Button icon={Link2} onClick={()=>add()}>添加链接</Button>
   <Button icon={Upload} kind="primary" onClick={newFile}>导入资料</Button></>}>
   <div className="sourceNav"><Tabs label="证据分类" options={{files:'已归档 '+doc.sources.length,links:'线索与采集 '+doc.links.length,
     ...(compare.count?{compare:'补充参考 '+compare.count}:{})}} value={view} onChange={switchView}/>
    {view==='files'&&<div className="actions"><SearchBox placeholder="按文件名或板号" value={query} onChange={v=>{setQ(v);setPage(1);setSel('')}}/>
     <Select label={null} aria-label="文件格式" value={filter} onChange={v=>{byType(v);setPage(1);setSel('')}} options={{all:'全部',...formatLabels}}/></div>}</div>
   {view==='compare'?<CompareSources compare={compare}/>:view==='links'?<Links add={add} take={take}/>:<>
   <section className={'sourceDisplay '+(drag?'dragging':'')+(s?.board?' boardFile':'')} onDragEnter={()=>over(true)} onDragOver={e=>{e.preventDefault();over(true)}} onDragLeave={()=>over(false)} onDrop={e=>{
    e.preventDefault();over(false);const incoming=[...e.dataTransfer.files];if(incoming.length)show({name:'intake',initialFiles:incoming,initialMode:incoming[0].type.startsWith('video/')?'video':'local'})
   }}>
    <SourceDisplay key={s?.id||'empty'} s={s} page={currentPage} setPage={changePage} selectText={selectText} openImport={newFile}/>
    {!!quote&&!s?.quarantine&&<button className="captureText" onClick={()=>show({name:'fact'})}><Plus size={14}/>用选中原文建候选</button>}
   </section>
   {available.length>0&&<div className="sourceStrip"><IconBtn icon={ChevronLeft} label="上一份" disabled={i<=0} onClick={()=>next(i-1)}/>
    <div className="queue" ref={strip}>{available.map((v,idx)=><button key={v.id} title={v.label} aria-pressed={v.id===s?.id} onClick={()=>next(idx)}><Thumb s={v}/><small>{v.quarantine?'隔离':v.view&&v.view!=='other'?policy.views[v.view]:policy.roles[v.role]}</small></button>)}</div>
    <IconBtn icon={ChevronRight} label="下一份" disabled={i>=available.length-1} onClick={()=>next(i+1)}/></div>}
   </>}
  </Main>
  {view==='compare'?<CompareInspector compare={compare}/>:view==='links'?<Inspector title="采集规则" footer={<Next/>}>
   <Section title="检索策略"><p className="dim">优先官方规格、手册及对应修订的工程文件。媒体拆解和测量只作为有范围的补充。</p><Ext url={searchURL(doc)}>按型号查找资料</Ext></Section>
   <Section title="取得与清洗"><p className="dim">一次处理一份，按原件指纹去重。失败项单独保留，已有文件不会被覆盖。网页内的图纸和候选图片可另存为线索。</p>
    <Note>此处不保存账号、密码或站点登录状态。需要站点权限时可在浏览器中正常取得原件，之后再导入。</Note></Section>
   <Section title="资料检查"><Issues max={4}/></Section>
  </Inspector>:s?<Inspector title="资料信息" tag={<IconBtn label="编辑来源" icon={PenLine} onClick={()=>show({name:'edit'})}/>} footer={
   <div className="stack tight">
    {s.board?<Button kind="primary" block icon={CircuitBoard} onClick={()=>go('board',s.id)}>打开点位图</Button>:photo?
     <Button kind="primary" block icon={Crosshair} onClick={()=>go('align',s.id)}>标定此图</Button>:
     m?<Button kind="primary" block icon={FileImage} onClick={async()=>{const r=await run('page',{source:s.id,page:currentPage});if(r)take(r.target)}} disabled={!!busy||s.quarantine}>另存第 {currentPage} 页为参考图</Button>:
     <Button kind="primary" icon={ScanSearch} onClick={()=>go('facts',roleFile[0]?.id||'')} block>核对规格 {roleFile.length||''}</Button>}
    {!s.board&&!s.quarantine&&<div className="dualActions"><Button icon={Plus} onClick={()=>show({name:'fact'})}>摘录</Button>
     {s.format!=='report'?<Button icon={Sparkles} onClick={()=>show({name:'ai'})}>AI 提取</Button>:<Button icon={Database} onClick={()=>run('scan',{source:s.id})}>本机解析</Button>}</div>}
   </div>}>
   <Section title={s.label}>
    <div className="actions wrap"><Pill>{policy.roles[s.role]}</Pill><Pill>{policy.owners[s.owner]}</Pill>{s.quarantine&&<Pill type="red">已隔离</Pill>}</div>
    {s.quarantine&&<Note type="warn">{s.quarantine} 隔离期间不可采纳或发送给模型。</Note>}
    {m&&<PdfSearch key={s.id} s={s} setPage={changePage}/>}
    <KeyVal k="取得说明">{s.origin}</KeyVal>
    {s.container&&<><KeyVal k={s.container.type+' 中的文件'}>{s.container.member}</KeyVal>
     <details className="details"><summary>压缩包 SHA-256</summary><p className="mono hash dim" style={{overflowWrap:'anywhere'}}>{s.container.hash}</p></details>
     {s.container.matched&&<Note type="ok">与登记的压缩包指纹一致，板号与修订仍需另核。</Note>}</>}
    {s.url&&<Ext url={s.url}>打开来源</Ext>}
    <KeyVal k="归档时间">{when(s.added)}</KeyVal>
    <KeyVal k="格式">{formatLabels[s.format]} · {byteLabel(s.bytes)}</KeyVal>
    {photo&&<><KeyVal k="视角">{policy.views[s.view]}</KeyVal><KeyVal k="原始像素" mono>{s.originalWidth} × {s.originalHeight}</KeyVal></>}
    {s.frame&&<KeyVal k="取帧时间">{s.frame.seconds} s</KeyVal>}
    {s.parent&&<button className="link" onClick={()=>{take(s.parent.source);setPage(s.parent.page)}}>回到原文件第 {s.parent.page} 页 <ArrowRight size={13}/></button>}
    {s.batch&&<KeyVal k="样本批次">{s.batch}</KeyVal>}
    <KeyVal k="使用范围">{s.terms}</KeyVal>
    {s.note&&<p className="dim">{s.note}</p>}
    <details className="details"><summary>SHA-256 指纹</summary><code>{s.originalHash||s.hash}</code>{s.frame&&<><p>原片</p><code>{s.frame.hash}</code></>}</details>
   </Section>
   {!!roleFile.length&&<Section title={roleFile.length+' 条规格记录'}><button className="link" onClick={()=>go('facts',roleFile[0].id)}>回查规格与原句 <ArrowRight size={14}/></button></Section>}
   {s.extracted&&!s.quarantine&&<button className="link" onClick={()=>run('scan',{source:s.id})}><RefreshCcw size={14}/>重新运行本机规则</button>}
   {!!s.links?.length&&<Section title="页面内的文件链接">
    <details className="details"><summary>查看 {s.links.length} 条候选</summary>
    <div className="linksSlim">{s.links.map((l,i)=><div key={i}><Ext url={l.url}>{l.title||'图片 '+(i+1)}</Ext>
     <IconBtn label="添加链接" icon={Plus} onClick={()=>add({...l,owner:s.owner})}/></div>)}</div></details>
   </Section>}
   <Section><DownloadBtn url={url} name={s.id+(m?'.pdf':s.format==='image'?'.'+s.kind:s.board?'.txt':s.format==='report'?'.json':'.txt')}>{s.format==='report'?'导出清洗报告':'下载私有原件'}</DownloadBtn></Section>
  </Inspector>:<Inspector title="资料检查" footer={<Next/>}><Section title="待补资料"><Issues max={8}/></Section></Inspector>}
  {modal?.name==='intake'&&<Intake {...modal} done={take} close={close}/>}
  {modal?.name==='edit'&&s&&<Adjust s={s} close={close}/>}
  {modal?.name==='ai'&&s&&<Brain s={s} page={currentPage} close={close}/>}
  {modal?.name==='fact'&&s&&<AddFact initial={{source:s.id,page:currentPage,level:['fixture','measurement','maker'].includes(s.owner)?'verified':'observed',quote,batch:s.batch||''}} close={close} after={v=>go('facts',v)}/>}
 </>
}
