import { $t } from '@partscope/i18n'
import {recipeFor} from '../rules/contract.mjs'
import PagedRow from './PagedRow'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {CircuitBoard,Network,ArrowRight,Settings2,Layers3,Focus,FlipHorizontal2,Search,SearchCheck,Check,MousePointerClick,View,Plus,Crosshair,Scan,ChevronRight,ChevronDown,TriangleAlert,X,Copy,FileDown,Locate,MapPin,Maximize,PenLine,Hexagon,Unplug,FileInput,Download,ArrowUpRight,Upload,FolderOpen,Microscope,ScanSearch,Router} from 'lucide-react'
import {Button,Tabs,Main,Inspector,Next,Issues,Section,ShortSource,Select,SourceSelect,IconBtn,Input,Empty,Stat,KeyVal,Pill,Ext,Spinner,useLoad,Note,Toggle,Modal,SearchBox,useDesk,fields} from './common'
import {get,sourceUrl,fmt,nfmt,searchURL,saveFile,searchKey} from './api'
import {Plane,atText} from './Canvas'
import {paintBoard,pick,pinBounds,mechanic,group} from './boardPaint'
import {project} from '../lib/spatial'
import {accessOf} from '../lib/access'
import {traceAnchor} from '../lib/tracing'
const faces={front:'正面',back:'背面',both:'双面'}
const typeNames={mechanical:'机械位置候选',unplaced:'DNP · 未装',bga:'多焊盘封装',chip:'芯片候选',io:'连接器候选',blank:'缺少料号',other:'器件'}
const decisionLabels={bound:'已核对版本',pending:'独立参考',absent:'记录缺口'}
const linkNote=(link)=>link.boardNo||link.revision?[link.boardNo,link.revision&&'Rev '+link.revision].filter(Boolean).join(' · '):''
export function BoardCheck({s,close}){
 const {doc,run,go,busy}=useDesk()
 const initial=doc.board
 const [o,set]=useState({...initial,source:s?.id||'',mode:!s?'absent':initial.source===s?.id?initial.mode:'bound'})
 const bind=fields(o,set),d=doc.identity
 const ok=s?.boardNo&&s?.revision&&searchKey(s.boardNo)===searchKey(d.boardNo)&&searchKey(s.revision)===searchKey(d.revision)
 return <Modal title={$t("点位文件与项目的关系")} onClose={close} narrow>
  <form className="stack" onSubmit={async e=>{e.preventDefault();if(await run('board',o))close()}}>
   <Select label="处理方式" options={s?{pending:'保留独立参考',bound:'绑定为同版点位文件',absent:'没有可靠同版文件'}:{pending:'暂不判定',absent:'没有可靠同版文件'}} {...bind('mode')}/>
   {o.mode==='bound'&&<>
    <div className="comparisonBox"><KeyVal k="项目板号">{$t(d.boardNo||'未填写')} · {$t(d.revision||'未确认')}</KeyVal><KeyVal k="文件板号">{$t(s.boardNo||'未填写')} · {$t(s.revision||'未确认')}</KeyVal></div>
    {!ok&&<Note type="warn">{$t("需要分别核对并填入同一板号和修订。")}<div className="actions"><button type="button" className="link" onClick={()=>go('identity')}>{$t("核对项目")}</button><button type="button" className="link" onClick={()=>go('sources',s.id)}>{$t("核对文件")}</button></div></Note>}
    <SourceSelect label="独立比对资料" required filter={v=>!['board','report'].includes(v.format)} {...bind('proof')}/>
    <p className="dim">{$t("确认 PCB 丝印、板边、关键接口和至少两处定位孔相符。绑定后仍需毫米标定。")}</p>
   </>}
   {o.mode==='absent'&&<Note>{$t("保留原有文件供查阅，可按照片、规格和手册继续。后续不得宣称真实 PCB 走线。")}</Note>}
   <Input label={o.mode==='bound'?'比对记录':o.mode==='pending'?'待查内容':'缺失原因和替代证据'} textarea rows="4" required={o.mode!=='pending'} {...bind('note')}/>
   <Button type="submit" kind="primary" disabled={!!busy||o.mode==='bound'&&!ok}>{$t("保存判断")}</Button>
  </form>
 </Modal>
}
export function BoardLinks({onCollect}){
 const {doc,go,run,base,notify,busy}=useDesk()
 const rank=l=>base.allowedHosts.includes(new URL(l.url).hostname)?0:accessOf(l)?.rank||5
 const links=doc.links.filter(q=>q.role==='board').sort((a,b)=>rank(a)-rank(b))
 return <div className="evidenceLinks">
 {links.map(l=>{
  const exists=doc.sources.find(s=>s.url===l.url)
  const can=base.allowedHosts.includes(new URL(l.url).hostname)
  const access=accessOf(l)
  return <article key={l.id}>
   <div className="actions wrap"><Ext url={l.page||l.url}>{$t(l.url==='https://t.me/schematicslaptop/18022'?'Telegram · 原帖 18022':l.title)}</Ext>
    <Pill type={exists||can?'ok':'sand'}>{$t(exists?'有本机原件':can?'可直接获取':access?.label||'仅线索')}</Pill></div>
   <small className="mono">{$t(new URL(l.url).hostname.replace(/^www\./,''))}{$t(linkNote(l)&&' · '+linkNote(l))}</small>
   {(access||l.note)&&<p>{$t(access?.info||l.note)}</p>}
   {access?.sha&&<details className="details"><summary>{$t("查看站点公布的压缩包指纹")}</summary><p className="mono dim" style={{overflowWrap:'anywhere'}}>{$t(access.sha)}</p></details>}
   {exists?<Button icon={CircuitBoard} onClick={()=>go('board',exists.id)}>{$t("查看本机文件")}</Button>:can?
    <Button kind="primary" disabled={!!busy} icon={Download} onClick={async()=>{
     const r=await run('fetch',{link:l.id})
     if(r){onCollect?.(r.target);go('board',r.target)}
    }}>{$t("取得并解析")}</Button>:<div className="actions wrap">
    <Button kind="small" icon={FileInput} onClick={()=>go('sources','archive:'+l.id)}>{$t("导入已取得的文件")}</Button>
    {access?.ref&&<Ext url={access.ref}>{$t(access.caption)}</Ext>}</div>}
  </article>
 })}
 <Ext url={searchURL(doc)}>{$t("按型号与板号检索")}</Ext></div>
}
function Unbound({choose}){
 const {go,doc,base}=useDesk()
 return <><Main title={$t("点位图")} subtitle="读取坐标、脚位与网络" className="noBoard">
  <div className="introPaper"><div className="introDrawing"><CircuitBoard strokeWidth={.9} size={118}/><i/><i/><i/></div>
  <div><small>BOARDVIEW　/　{$t(doc.identity.manufacturer)}</small>
  <h2>{$t(doc.links.some(l=>l.role==='board')?'待取得同版点位图':'还没有工程文件')}</h2>
  <p>{$t("支持明文 GenCAD、KiCad PCB 和点位 CSV。已取得的单文件压缩包可以直接导入。论坛和客户端由你登录，工坊不保存账号或口令。")}</p>
  <div className="actions wrap"><Button kind="primary" icon={Upload} onClick={()=>go('sources','add-board')}>{$t("导入点位图")}</Button><a className="btn" href="/api/sample/board.csv" download>{$t("下载表格模板")}</a></div></div></div>
  <div className="pageContent"><Section title={$t("已经找到的线索")}><BoardLinks/></Section></div>
 </Main><Inspector title={$t("版次核对")} footer={<Next/>}>
  <Section title={$t(doc.identity.name)}><p className="dim">{$t(recipeFor(doc.category,base.recipes).inspect)}</p>
  <KeyVal k="板号">{$t(doc.identity.boardNo)}</KeyVal><KeyVal k="硬件修订">{$t(doc.identity.revision)}</KeyVal>
  <Button block onClick={choose} icon={PenLine}>{$t(doc.board.mode==='absent'?'修改缺口记录':'记录暂无同版文件')}</Button>
  {doc.board.note&&<Note>{$t(doc.board.note)}</Note>}</Section>
  <Section title={$t("本步检查")}><Issues/></Section>
 </Inspector></>
}
export function Points(){
 const {doc,target}=useDesk()
 const boards=doc.sources.filter(s=>s.format==='board')
 const [id,set]=useState(boards.some(s=>s.id===target)?target:doc.board.source)
 useEffect(()=>{if(boards.some(s=>s.id===target))set(target)},[target])
 const s=boards.find(s=>s.id===id)||boards[0]
 const [dialog,open]=useState(false)
 return <>{s?<LoadMap key={s.id+s.data} {...{boards,s,set,choose:()=>open(true)}}/>:<Unbound choose={()=>open(true)}/>}
 {dialog&&<BoardCheck s={s} close={()=>open(false)}/>}</>
}
function LoadMap(props){
 const {doc}=useDesk(),{s}=props
 const {pending,value,error}=useLoad(signal=>get('projects/'+doc.id+'/source/'+s.id+'/board',signal),[s.id])
 if(pending||error)return <Main>{error?<Empty title={$t("原件未加载")} desc={error}/>:<Spinner>{$t("正在索引元件和焊盘")}</Spinner>}</Main>
 return <MapView {...props} b={value}/>
}
function MapView({b,s,boards,set,choose}){
 const {doc,snap,policy,go,target,setDrawer,notify,run}=useDesk()
 const bound=doc.board.source===s.id&&doc.board.mode==='bound'
 const calibrated=bound&&doc.align[s.id]&&!snap.audit.issues.some(i=>['align','board'].includes(i.stage)&&(i.target===s.id||i.stage==='board'))
 const anchor=calibrated&&traceAnchor(doc,snap.audit)
 const [side,setSide]=useState('front'),[flipped,flip]=useState(true)
 const [q,setQ]=useState(''),[filter,filterBy]=useState('all'),[net,selectNet]=useState(''),[selected,setSel]=useState(''),[pin,pickPin]=useState('')
 const [layers,showLayers]=useState(false),[labels,showLabels]=useState(true),[pads,showPads]=useState(true),[traces,showTraces]=useState(true),[layer,showLayer]=useState('all')
 const [full,setFull]=useState(false),[toolbox,setTool]=useState(false),[advanced,setAdvanced]=useState(false)
 const pl=useRef(),hover=useRef(),tip=useRef(),readout=useRef(),boxRef=useRef(),search=useRef()
 const index=useMemo(()=>new Map(b.parts.map(p=>[p.ref,p])),[b])
 const p=index.get(selected)
 const groupName=p&&typeNames[group(p)]
 const a=doc.align[s.id],unit=b.unit==='mm'?'mm':'原始单位'
 const count=b.counts,sample=s.boardNo==='CG14745BS'&&index.has('G1_T')
 const query=searchKey(q)
 const sets=useMemo(()=>{
  const z=new Map()
  for(const part of b.parts)for(const pad of part.pins)if(pad.net){
   let n=z.get(pad.net)
   if(!n){n=[];z.set(pad.net,n)}
   n.push({p:part,a:pad})
  }
  return z
 },[b])
 const tracesList=useMemo(()=>[...new Set(b.routes.map(r=>r.layer).filter(Boolean))],[b])
 const parts=useMemo(()=>b.parts.filter(p=>side==='both'||p.side===side),[side,b])
 const matches=useMemo(()=>{
  if(!query)return []
  const refs=b.parts.filter(p=>searchKey([p.ref,p.value,p.footprint].join(' ')).includes(query)).map(p=>({key:p.ref,description:p.value,kind:'part'}))
  const nets=b.nets.filter(n=>searchKey(n.name).includes(query)).map(n=>({key:n.name,description:n.pins+' 个焊盘',kind:'net'}))
  const rank=p=>searchKey(p.key)===query?0:searchKey(p.key).startsWith(query)?1:2
  return [...nets,...refs].sort((m,n)=>rank(m)-rank(n)||m.key.localeCompare(n.key,undefined,{numeric:true})).slice(0,70)
 },[query,b])
 const end=sets.get(net)||[],segments=net?b.routes.filter(x=>x.net===net):[]
 const marked=useMemo(()=>{
  if(filter==='all')return null
  return new Set(b.parts.filter(p=>filter==='gddr'?/GDDR[567]/i.test(p.value):filter==='mechanic'?mechanic(p):filter==='unknown'?!p.value:filter==='chip'?['bga','chip'].includes(group(p)):false).map(p=>p.ref))
 },[filter,b])
 const draw=(c,v)=>paintBoard(c,v,b,{parts,selection:selected,net,subset:marked,labels,pins:pads,showRoutes:traces,layer,hovered:hover.current})
 function fit(list,larger=.045){
  const floor=Math.max(b.bounds.w,b.bounds.h)*larger
  pl.current.fit(pinBounds(list,floor),54)
 }
 function selectPart(part,zoom=true,keep=false,newPin=''){
  if(!part)return
  setSel(part.ref);setQ('');setFull(false);pickPin(newPin)
  if(!keep){selectNet('');filterBy('all')}
  if(part.side!=='unknown'&&part.side!==side&&side!=='both')setSide(part.side)
  if(part.side==='unknown')setSide('both')
  if(zoom)fit([part],.023)
 }
 function setNetwork(n,ref='',padNo='',zoom=true){
  const ends=sets.get(n)||[]
  if(!ends.length)return
  selectNet(n);setQ('');filterBy('all');pickPin(padNo)
  const target=ends.find(e=>e.p.ref===ref)||ends[0]
  setSel(target.p.ref)
  const sides=new Set(ends.map(e=>e.p.side))
  if(sides.size>1||sides.has('unknown'))setSide('both')
  else setSide(target.p.side)
  if(zoom)fit(ends.map(e=>e.a),.052)
 }
 function match(m){if(m)m.kind==='net'?setNetwork(m.key):selectPart(index.get(m.key))}
 function reset(){
  selectNet('');setSel('');setQ('');pickPin('');filterBy('all')
  setFull(false);pl.current.fit()
 }
 useEffect(()=>{
  if(target&&index.has(target))selectPart(index.get(target))
  else if(target&&sets.has(target))setNetwork(target)
 },[target])
 function onTap(p,s){
  const result=pick(parts,p,s,selected)
  if(!result){setSel('');selectNet('');pickPin('');return}
  if(result.pin?.net)setNetwork(result.pin.net,result.p.ref,result.pin.num,false)
  else selectPart(result.p,false,!!marked)
  if(window.innerWidth<=1010)setDrawer('right')
 }
 function onHover(pt,s,xy){
  const a=tip.current
  if(!a)return
  const hit=pt&&pick(parts,pt,s,selected)
  hover.current=hit
  if(pt)readout.current.textContent=fmt(pt[0])+' , '+fmt(pt[1])+'  '+unit
  a.hidden=!hit
  if(hit){
   const part=hit.p
   const tag=hit.nearest?('  /  '+hit.nearest.num+'   '+(hit.nearest.net||'无网名')):''
   a.textContent=part.ref+tag
   a.style.left=Math.max(8,Math.min(xy[0]+13,boxRef.current.offsetWidth-a.offsetWidth-14))+'px'
   a.style.top=(xy[1]<60?xy[1]+19:xy[1]-38)+'px'
  }
 }
 function showGroup(kind){
  filterBy(kind===filter?'all':kind)
  selectNet('');pickPin('');setSel('');setFull(false);pl.current.fit()
  if(kind==='gddr')setSide('front')
 }
 const groups=[...(sample?[['gddr','显存']]:[]),['chip','芯片'],['mechanic','固定点'],['unknown','缺少料号']]
 return <><Main className="boardWork">
  <header className="mapBar">
   <div className="findPart" ref={search}>
    <SearchBox value={q} onChange={v=>{setQ(v);showLayers(false)}} placeholder={$t("位号、料号或网名")} onKeyDown={e=>{if(e.key==='Enter')match(matches[0]);if(e.key==='Escape')setQ('')}}/>
    {query&&<div className="finder">{matches.length?matches.map(m=><button key={m.kind+m.key} onClick={()=>match(m)}>{m.kind==='part'?<CircuitBoard size={16}/>:<Network size={16}/>}<b>{$t(m.key)}</b><span>{$t(m.description||'缺少料号')}</span></button>):<p>{$t("没有匹配的记录")}</p>}</div>}
   </div>
   <Tabs options={faces} value={side} onChange={k=>{setSide(k);setSel('');pickPin('')}}/>
   <div className="layerTools"><IconBtn icon={Settings2} label="显示设置" active={layers} onClick={()=>{showLayers(!layers);setQ('')}}/>
    {layers&&<div className="pop stack"><Toggle checked={labels} onChange={showLabels}>{$t("显示位号")}</Toggle>
    <Toggle checked={pads} onChange={showPads}>{$t("焊盘")}</Toggle><Toggle checked={flipped} onChange={flip}>{$t("背面镜像查看")}</Toggle>
    {!!b.routes.length&&<><Toggle checked={traces} onChange={showTraces}>{$t("文件内的线段与过孔")}</Toggle>
    <Select value={layer} onChange={showLayer} options={[[ 'all','所有铜层'],...tracesList.map(n=>[n,n])]}/></>}
    <Button onClick={()=>showLayers(false)}>{$t("完成")}</Button></div>}
   </div>
  </header>
  <div className="mapSurface" ref={boxRef}>
   <Plane ref={pl} draw={draw} rect={b.bounds} pad={36} resetKey={s.id} onHover={onHover} onTap={onTap} mirror={side==='back'&&flipped} label="交互点位图">
    <div className="mapRibbon">
     <div><small>{$t(b.format)}</small><b>{$t(s.boardNo||s.label)}{s.revision&&<em>REV {$t(s.revision)}</em>}</b></div>
     <div className="mapScale">{$t(side==='both'?'正视叠加':side==='back'&&flipped?'背视镜像':faces[side])} <i/> {$t(b.unit==='raw'&&!calibrated?'未标定':calibrated?'已标定':'文件单位 mm')}</div>
    </div>
    <div className="tip" ref={tip} hidden/>
    <div className="coords" ref={readout}>X , Y　{$t(unit)}</div>
    {(net||p||marked)&&<button className="cancelFocus" onClick={reset}><X size={13}/>{$t(net||selected||('已选 '+marked.size+' 条'))}</button>}
   </Plane>
  </div>
  <div className="pointsFoot">
   <PagedRow name="点位分类" className="chipRow" current={filter}>{groups.map(([k,t])=><button key={k} onClick={()=>showGroup(k)} className={k===filter?'on':''}><i className={k}/>{$t(t)}</button>)}
    {sample&&<button className="traceLink" onClick={()=>setNetwork('FBA_D_33')}><Network size={14}/>{$t("追踪 FBA_D_33")}</button>}</PagedRow>
   <span className="subtle hoverHint">{$t("单击选中器件，再点焊盘查同网　·　滚轮缩放")}</span>
  </div>
 </Main>
 <Inspector title={$t(net?'网络追踪':p?'元件检查':marked?'筛选结果':'点位文件')} tag={
  p||net||marked?<IconBtn icon={X} label="清除选中" onClick={reset}/>:<Pill type={bound?'ok':'sand'}>{$t(bound?'已绑定':'独立参考')}</Pill>}
  footer={<div className="stack tight">
   {p&&anchor&&(net||doc.bom.parts.some(q=>q.physical&&q.ref===p.ref))&&<Button kind="primary" block icon={Scan} onClick={()=>go('model',net?'net:'+net:doc.bom.parts.find(q=>q.ref===p.ref&&q.physical).id)}>{$t(net?'在三维模型上核对':'查看三维特写')}</Button>}
   {p&&<Button kind={anchor?'':'primary'} onClick={()=>calibrated?go('bom','ref:'+p.ref):bound?go('align',s.id):choose()} block icon={calibrated?Plus:Crosshair}>
    {$t(calibrated?(doc.bom.parts.some(q=>q.physical&&q.ref===p.ref)?'在零件清单中定位':mechanic(p)?'在此建立禁放区':'按此位号添加零件'):bound?'先标定坐标':'核对文件版本')}</Button>}
   {!p&&<Button kind="primary" icon={bound?Crosshair:SearchCheck} block onClick={bound?()=>go('align',s.id):choose}>{$t(bound?'查看标定':'核对文件版本')}</Button>}
   <Button block kind="plain" onClick={()=>go('facts')}>{$t("继续核对规格")} <ArrowRight size={14}/></Button></div>}>
  {!!net&&<Section title={$t(net)} className="networkPane" action={<IconBtn icon={Scan} label="定位全部端点" onClick={()=>fit(end.map(t=>t.a),.052)}/>}>
   <div className="lineLegend"><i/> {$t(nfmt(end.length))} {$t("个焊盘 ·")} {$t(segments.length?segments.length+' 段文件走线':'只显示同网关系')}</div>
   <div className="netList">{end.slice(0,full?end.length:16).map(({a,p:row},i)=><button className={selected===row.ref&&(!pin||pin===a.num)?'on':''} key={i}
    onClick={()=>selectPart(row,true,true,a.num)}><span>{$t(row.ref)}</span><b>{$t(a.num||'—')}</b><small>{$t(faces[row.side]||'面别未知')}</small><ChevronRight size={13}/></button>)}</div>
   {end.length>16&&!full&&<button className="link" onClick={()=>setFull(true)}>{$t("查看全部")} {$t(nfmt(end.length))} {$t("个端点")}</button>}
   <button className="link" onClick={()=>{selectNet('');pickPin('')}}>{$t("退出网络追踪")}</button>
  </Section>}
  {p&&<PartSummary key={p.ref} {...{p,index,fit,a,calibrated,bound,unit,s,groupName,pin,net,setNetwork,selectPart,notify}}/>}
  {!p&&marked&&<Section title={$t(groups.find(([k])=>k===filter)?.[1]+' · '+nfmt(marked.size))}>
   {filter==='mechanic'&&<Note>{$t("保留正反面的原始位号。外包框不能证明实际钻孔直径。")}</Note>}
   <div className="netList">{[...marked].slice(0,full?marked.size:32).map(ref=><button key={ref} onClick={()=>selectPart(index.get(ref),true,true)}>
    <span>{$t(ref)}</span><small>{$t(faces[index.get(ref).side]||'未知')}</small><ChevronRight size={13}/></button>)}</div>
    {marked.size>32&&!full&&<button className="link" onClick={()=>setFull(true)}>{$t("展开全部结果")}</button>}
  </Section>}
  {!p&&!net&&!marked&&<>
   <Section title={$t(s.boardNo||b.format)} action={<button className="link" onClick={()=>go('sources',s.id)}>{$t("来源")} <ArrowUpRight size={13}/></button>}>
    {boards.length>1?<Select value={s.id} onChange={set} options={boards.map(q=>[q.id,q.label])}/>:<p className="dim filename">{$t(s.label)}</p>}
    <div className="statGrid"><Stat label="位号">{$t(nfmt(count.references))}</Stat><Stat label="焊盘">{$t(nfmt(count.pads))}</Stat><Stat label="具名网络">{$t(nfmt(count.nets))}</Stat><Stat label="铜线段">{$t(nfmt(count.segments))}</Stat></div>
    <div className="splitLegend"><span>{$t("正面")} {$t(nfmt(count.front))}</span><span>{$t("背面")} {$t(nfmt(count.back))}</span></div>
    <div className="splitLine"><span style={{width:count.front/count.references*100+'%'}}/></div>
    {!!count.unknown&&<p>{$t(count.unknown)} {$t("个位号面别未知")}</p>}
   </Section>
   <Section title={$t("证据范围")}>
    <div className="proofLine"><Check size={15}/> {$t(policy.lanes[b.level])}</div>
    {!count.segments?<Note type="warn">{$t("无实际铜线记录。选网时只高亮同网焊盘，不推测布线。")}</Note>:
    <Note>{$t("仅绘出文件记录的线段和过孔，不补画未取得的层或覆铜。")}</Note>}
    <KeyVal k="文件单位">{$t(b.unit==='mm'?'毫米':'未声明')}</KeyVal>
    <KeyVal k="待核对料号">{$t(nfmt(count.unlabelled))}</KeyVal>
    <KeyVal k="未具名焊盘">{$t(nfmt(count.pads-count.connectedPads))}</KeyVal>
    <button className="link" onClick={()=>setAdvanced(!advanced)}>{$t(advanced?'收起':'查看解析记录')}<ChevronDown size={14}/></button>
    {advanced&&<div className="resolution">{b.warnings.map((w,i)=><p key={i}>{$t(w)}</p>)}<p>{$t(b.sourceNote)}</p><code>{s.hash}</code>
     <p>{b.version} {$t("· 重新解析导致点位变化时需要重新配准")}</p><Button onClick={()=>run('reparse',{source:s.id})}>{$t("用原件重新解析")}</Button></div>}
   </Section>
   {sample&&<Section title={$t("与旧草稿的差异")}>
    <p className="dim">{$t("八处显存焊盘分布在核心三侧，呈 2 ＋ 4 ＋ 2。旧草稿为四侧各两处。OC 适用范围仍待确认。")}</p>
    <button className="link" onClick={()=>showGroup('gddr')}>{$t("查看八处位置")} <ArrowRight size={14}/></button>
   </Section>}
   <Section title={$t("项目关系")}>
    <KeyVal k="项目板号">{$t(doc.identity.boardNo||'未确认')}</KeyVal>
    <KeyVal k="修订">{$t(doc.identity.revision||'未确认')}</KeyVal>
    {doc.board.note&&<p className="dim">{$t(doc.board.note)}</p>}
    <div className="actions wrap"><button className="link" onClick={choose}>{$t("变更匹配状态")}</button><button className="link" onClick={()=>go('sources','add-board')}>{$t("导入其他点位")}</button></div>
   </Section></>}
 </Inspector></>
}
function PartSummary({p,index,fit,a,calibrated,bound,unit,s,groupName,pin,net,setNetwork,selectPart,notify}){
 const {doc,go,run}=useDesk()
 const [q,setQ]=useState(''),[more,expand]=useState(false)
 const anchor=a&&calibrated?project(a.H,[p.x,p.y]):null
 const mate=/_[TB]$/.test(p.ref)&&index.get(p.ref.slice(0,-1)+(p.ref.endsWith('_T')?'B':'T'))
 const same=mate&&Math.hypot(p.x-mate.x,p.y-mate.y)<.002
 const pads=q?p.pins.filter(a=>searchKey(a.net+' '+a.num).includes(searchKey(q))):p.pins
 const add=async()=>{
  const r=await run('fact',{fact:{field:'位号 '+p.ref,value:p.value,source:s.id,ref:p.ref,quote:p.ref,level:'observed'}})
  if(r)go('facts',r.target)
 }
 return <><Section title={$t(p.ref)} action={<IconBtn icon={Focus} label="定位器件" onClick={()=>fit([p],.024)}/>}>
  <div className="actions wrap"><Pill>{$t(faces[p.side]||'面别未知')}</Pill><Pill>{$t(groupName)}</Pill></div>
  {p.value?<p className="partValue">{$t(p.value)}</p>:<Note>{$t("这个位号没有明示料号。需要对照丝印与实装照片。")}</Note>}
  {same&&mechanic(p)&&<Note>{$t("与")} <button className="link" onClick={()=>selectPart(mate)}>{$t(mate.ref)}</button> {$t("同坐标，请核对同一处固定点。")}</Note>}
  <KeyVal k="封装记录" mono>{$t(p.footprint)}</KeyVal>
  <KeyVal k="焊盘数">{$t(p.pins.length+' 个')}</KeyVal>
  <KeyVal k="原始中心" mono>{$t(fmt(p.x))} , {$t(fmt(p.y))}</KeyVal>
  <KeyVal k="焊盘外包" mono>{$t(fmt(p.w))} × {$t(fmt(p.h))}</KeyVal>
  <KeyVal k="单位">{$t(unit)}</KeyVal>
  {anchor&&<KeyVal k="项目中心" mono>{$t(fmt(anchor[0]))} , {$t(fmt(anchor[1]))} mm</KeyVal>}
  {p.value&&<button className="link" onClick={add}>{$t("加入待核对规格")} <Plus size={14}/></button>}
 </Section>
 <Section title={$t('引脚与网络 · '+p.pins.length)}>
  {p.pins.length>10&&<SearchBox value={q} onChange={setQ} placeholder={$t("筛选针号、网名")}/>}
  <div className="pinList">{pads.slice(0,more?pads.length:40).map((a,i)=>
   <button disabled={!a.net} className={a.net===net&&a.net&&(!pin||pin===a.num)?'on':''} key={i}
    onClick={()=>setNetwork(a.net,p.ref,a.num)}><b>{$t(a.num||'—')}</b><span>{$t(a.net||'未具名')}</span>{a.net&&<Network size={13}/>}</button>)}
  </div>
  {!pads.length&&<p className="dim">{$t("没有匹配的焊盘")}</p>}
  {!more&&pads.length>40&&<button className="link" onClick={()=>expand(true)}>{$t("展开全部")} {$t(nfmt(pads.length))} {$t("个焊盘")}</button>}
 </Section>
 </>}
