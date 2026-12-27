import {recipeFor} from '../rules/contract.mjs'
import { useWorkCover } from './covers'
import React,{useMemo,useState,useEffect,useRef} from 'react'
import {MousePointer2,ArrowRight,ChevronRight,ChevronLeft,BookOpen,ScanSearch,Box,Table2,Ruler,Tags,Link2,Check,Plus,X,Save,Unplug,Shapes,RotateCcw,Type,FlaskConical,CircuitBoard,ClipboardCheck,ArrowUpRight,Scan,FileText,Microscope,Filter,CheckCheck,ChevronDown} from 'lucide-react'
import {useDesk,Button,IconBtn,Input,Numeric,Select,SourceSelect,Section,Modal,Pill,Main,Inspector,Next,Issues,fields,Tabs,SearchBox,useLoad,Note,Spinner,ShortSource,KeyVal,Toggle,Empty} from './common'
import {fmt,get,docImage,sourceUrl,searchKey,when} from './api'
import {Plane,useBitmap} from './Canvas'
export function Identity(){
 const {doc,base,policy,snap,run,busy,go}=useDesk()
 const [u,set]=useState(doc.identity),bind=fields(u,set)
 const recipe=recipeFor(doc.category,base.recipes)
 const cover=useWorkCover(doc)
 const picture=doc.sources.find(s=>s.format==='image'&&['front','angle','drawing'].includes(s.view))
 const dimFacts=doc.facts.filter(f=>['外形尺寸','封装尺寸','尺寸'].includes(f.field)&&f.status!=='rejected')
 const changed=JSON.stringify(doc.identity)!==JSON.stringify(u)
 const save=async()=>{
  const r=await run('identity',{identity:u})
  if(r)set(r.doc.identity)
  return r
 }
 return <><Main title="产品身份与尺度" subtitle="按实际 SKU 和修订建档。未知尺寸可以留空，先保存草稿。"
  actions={<Button kind="primary" icon={Save} disabled={!!busy||!changed} onClick={save}>保存型号</Button>}>
  <div className="pageContent">
   <div className="productPlate"><div><small>{recipe.label}　/　{u.manufacturer||'待定厂商'}</small>
    <h2>{u.name||'待填写型号'}</h2><p>{u.variant||'版本待定'}</p>
    <div className="actions">{doc.sandbox&&<Pill type="sand">演练</Pill>}<Pill>{picture?'参考资料':cover?'模型包封面':'待补资料'}</Pill><span>{doc.sources.length} 份资料</span></div>
   </div>
    {(picture||cover)?<img src={picture?docImage(doc.id,picture):cover} alt="产品预览"/>:<Box size={92} strokeWidth={1}/>}
   </div>
   <Section title="项目范围">
    <div className="fields">
     <Input label="厂商" required {...bind('manufacturer')}/><Input label="完整型号" required {...bind('name')}/>
     <Input label="SKU / 订货号" required {...bind('sku')}/><Input label="版本范围" placeholder="容量、OC 或散热器版本" required {...bind('variant')}/>
     <Input label="PCB 板号" placeholder="按丝印原样填写" {...bind('boardNo')}/><Input label="硬件修订" placeholder="例如 1.02X" {...bind('revision')}/>
     <Input label="批次代号" placeholder="可留空，避免使用设备序列号" {...bind('batch')}/>
     <Input label="版次未明或不适用的说明" placeholder="写明仍需确认的内容" {...bind('scopeNote')}/>
    </div>
   </Section>
   <Section title="产品包络 · mm">
    <div className="fields triple">{[['width','正视宽 X'],['height','正视高 Y'],['depth','厚度 Z']].map(([k,label])=>
     <Numeric key={k} label={label} min="0" max="5000" placeholder="待测" value={u[k]||''} onChange={bind(k).onChange}/>)}</div>
    <p className="dim">基准为正视左上角。X 向右，Y 向下，Z 从外形中面向观察者为正。背面沿用相同坐标。</p>
    <SourceSelect label="尺寸依据" {...bind('basis')}/>
    <Input label="图纸页码、取点与测量记录" textarea rows="2" {...bind('dimensionNote')}/>
    {!!dimFacts.length&&<div className="suggestions">{dimFacts.map(f=><button key={f.id} className="link" onClick={()=>go('facts',f.id)}>{f.status==='candidate'?'候选':'已核对'} · {f.value} <ArrowUpRight size={13}/></button>)}</div>}
    <Button disabled={!!busy||!changed} icon={Save} onClick={save}>保存项目范围与尺度</Button>
   </Section>
  </div>
 </Main>
 <Inspector title="型号检查" tag={changed?<Pill type="sand">有修改</Pill>:<Pill>r{snap.rev}</Pill>}
  footer={<Button block kind="primary" disabled={!!busy} onClick={async()=>{if(!changed||await save())go('sources')}}>{changed?'保存并继续':'继续收集资料'} <ArrowRight size={15}/></Button>}>
   <Section title={recipe.label+'核对要点'}><p className="dim">{recipe.inspect}</p></Section>
   <Section title="缺口"><Issues/></Section>
   <Section title="点位依据">{doc.sources.filter(s=>s.board).length?doc.sources.filter(s=>s.board).map(s=><ShortSource key={s.id} s={s} action={()=>go('board',s.id)}/>):<button className="link" onClick={()=>go('board')}>查找同版点位图 <ArrowRight size={14}/></button>}</Section>
   <Section title="待核对规格"><div className="tagCloud">{recipe.facts.map(f=><button key={f} onClick={()=>go('facts',f)}>{f}</button>)}</div></Section>
   {doc.approval&&<Note type="warn">范围或尺寸变化会使旧验收失效。不同板号建议另建项目。</Note>}
 </Inspector></>
}
const statusLabel={candidate:'待核对',accepted:'已采纳',rejected:'已撤下'}
const how={manual:'人工摘录',report:'报告清洗',ai:'AI 提取',local:'本机规则'}
function readingEntry(f){
 if(!f?.quote?.startsWith('区域盲读记录/1 '))return null
 try{
  const q=JSON.parse(f.quote.slice('区域盲读记录/1 '.length))
  if(typeof q.first==='string'&&typeof q.second==='string'&&f.box?.length===4&&q.box?.every((x,i)=>x===f.box[i]))return q
 }catch{}
 return null
}
const caption=f=>f.field?.startsWith('实物料号 · s-')?'实物背标料号':f.field
function Reading({f,s,meta:q}){
 const {doc,go}=useDesk()
 const [x,y,w,h]=f.box,sideways=[90,270].includes(q.angle)
 const span=sideways?h:w,high=sideways?w:h
 const pad=Math.max(2,Math.min(8,high*.13))
 const src=doc.sources.find(v=>v.id===q.source)
 return <div className="stack tight">
  <svg viewBox={[-span/2-pad,-high/2-pad,span+2*pad,high+2*pad].join(' ')} width="100%" style={{maxHeight:130,display:'block',background:'#e5ecef',borderRadius:5}} role="img" aria-label="原件读数局部">
   <image x={-x-w/2} y={-y-h/2} width={s.width} height={s.height} transform={'rotate('+Number(q.angle||0)+')'} href={docImage(doc.id,s)} />
  </svg>
  <KeyVal k="首次读数">{q.first}</KeyVal><KeyVal k="独立复读">{q.second}</KeyVal>
  <Note>{q.kind==='label'?'用于核对图片料号。背标没有显示的内部结构仍需取证。':'仅供装配尺寸校验。整条外形和散热片厚度需另行实测。'}</Note>
  {src&&<Button block kind="plain" onClick={()=>go('sources',src.id+'~'+q.page)}>查看{src.format==='pdf'?'图纸第 '+q.page+' 页':'原图'}<ArrowUpRight size={15}/></Button>}
 </div>
}
function QuotePreview({f,s}){
 const {doc,go}=useDesk()
 const {value,error,pending}=useLoad(signal=>s?.extracted?get('projects/'+doc.id+'/source/'+s.id+'/page/'+f.page,signal):null,[f.id])
 if(!s)return <Note type="warn">资料已移除，请恢复上一版项目</Note>
 if(s.format==='image')return <div className="factImage"><img src={docImage(doc.id,s)} alt={s.label}/>{f.box&&<span style={{left:f.box[0]/s.width*100+'%',top:f.box[1]/s.height*100+'%',width:f.box[2]/s.width*100+'%',height:f.box[3]/s.height*100+'%'}}/>}</div>
 if(s.board)return <button className="link" onClick={()=>go('board',f.ref)}>在点位图中查看 {f.ref} <ArrowUpRight size={13}/></button>
 if(pending)return <Spinner/>
 if(error)return <Note type="warn">{error}</Note>
 const txt=value?.text||'',idx=txt.indexOf(f.quote)
 return <p className="rawQuote">{idx>0&&'…'+txt.slice(Math.max(0,idx-100),idx)}<mark>{f.quote}</mark>{idx>=0&&txt.slice(idx+f.quote.length,idx+f.quote.length+120)}{idx>=0&&txt.length>idx+f.quote.length+120&&'…'}</p>
}
export function AddFact({initial={},close,after}){
 const {doc,base,policy,run,busy}=useDesk()
 const [v,set]=useState({field:'',value:'',batch:'',quote:'',source:'',level:'observed',page:1,...initial})
 const bind=fields(v,set)
 const s=doc.sources.find(q=>q.id===v.source)
 const recipe=recipeFor(doc.category,base.recipes)
 const {value:data}=useLoad(signal=>s?.extracted&&+v.page>0&&+v.page<=s.pages?get('projects/'+doc.id+'/source/'+s.id+'/page/'+v.page,signal):null,[s?.id,v.page])
 const updateSource=id=>{
  const s=doc.sources.find(v=>v.id===id)
  set(o=>({...o,source:id,quote:'',page:1,box:undefined,level:['maker','fixture','measurement'].includes(s?.owner)?'verified':'observed',batch:s?.batch||''}))
 }
 return <Modal title="补充候选规格" onClose={close}>
  <form className="stack" onSubmit={async e=>{
   e.preventDefault()
   const r=await run('fact',{fact:v})
   if(r){close();after?.(r.target)}
  }}>
   <div className="fields"><SourceSelect required wide label="依据" filter={s=>!s.board} value={v.source} onChange={updateSource}/>
    <Input required label="字段名" list="fieldNames" placeholder="例如 CPU 插座" {...bind('field')}/>
    <datalist id="fieldNames">{recipe.facts.map(t=><option value={t} key={t}/>)}</datalist>
    <Input required label="值和单位" {...bind('value')}/>
    <Select label="证据等级" {...bind('level')} options={policy.levels}/>
    <Input label="仅适用的批次" {...bind('batch')} disabled={s?.format==='report'}/>
   </div>
   {s?.pages>1&&<Numeric label={'页码 / '+s.pages} min="1" max={s.pages} step="1" {...bind('page')}/>}
   {data?.text&&<div className="extractBox"><p onMouseUp={()=>{const q=window.getSelection().toString().trim();if(q&&data.text.includes(q))bind('quote').onChange(q)}}>{data.text}</p></div>}
   <Input label={s?.extracted?'原文片段':'原图位置或可见标记'} hint={s?.extracted?'可以在上面选中一段原文。系统会检查引文能否回查。':'描述证据所在的区域，避免凭外形推测精确型号。'} required textarea rows="3" {...bind('quote')}/>
   <Button type="submit" kind="primary" disabled={!!busy}>提交待核对</Button>
  </form>
 </Modal>
}
function Decide({f,conflicts,select,next}){
 const {doc,go,run,policy,busy,notify}=useDesk()
 const s=doc.sources.find(s=>s.id===f.source)
 const reading=readingEntry(f)
 const [level,setLevel]=useState(f.level),[reason,setReason]=useState(f.reason||''),[decline,reject]=useState(false)
 async function act(status){
  const r=await run('resolve',{id:f.id,status,reason,level})
  if(!r)return
  if(status!=='candidate')next(f.id)
  reject(false)
 }
 return <Inspector title="回查证据" tag={<Pill>{how[f.method]}</Pill>} footer={
  decline?<div className="actions"><Button onClick={()=>reject(false)}>取消</Button><Button kind="danger" onClick={()=>act('rejected')} disabled={!!busy||!reason.trim()}>确认撤下</Button></div>:
  f.status==='candidate'?<div className="dualActions"><Button onClick={()=>reject(true)}>撤下</Button>
   <Button icon={Check} kind="primary" disabled={!!busy||s?.quarantine||level==='unknown'} onClick={()=>act('accepted')}>采纳并继续</Button></div>:
  <Button icon={RotateCcw} block onClick={()=>act('candidate')}>退回待核对</Button>}>
  <Section title={caption(f)}>
   <h2 className="break">{f.value}</h2>
   <ShortSource s={s} action={()=>go('sources',s.id+'~'+f.page)}/>
   <KeyVal k="页码或位号">{f.ref||('第 '+(reading?.page||f.page)+' 页')}</KeyVal>
   <KeyVal k="适用批次">{f.batch||(reading?.kind==='mechanical'?'通用机械图':reading?'单次拍摄':/受测|QVL/.test(f.field)?'兼容表受测样本':'型号范围')}</KeyVal>
   {s?.quarantine&&<Note type="warn">{s.quarantine}</Note>}
   {f.agent&&<small className="dim">{f.agent.model}　·　{f.agent.ver}</small>}
  </Section>
  <Section title={reading?'区域交叉核对':'原件上下文'}>{reading&&s?<Reading f={f} s={s} meta={reading}/>:<><QuotePreview f={f} s={s}/>{!s?.extracted&&<p className="dim">{f.quote}</p>}</>}</Section>
  {!!conflicts.length&&<Section title="同范围的其他数值"><Note type="warn">取值存在分歧，请保留取舍原因。</Note>{conflicts.map(q=><button className="link" key={q.id} onClick={()=>select(q.id)}>{q.value} · {statusLabel[q.status]}</button>)}</Section>}
  <Section title="核对结论">
   <Select options={policy.levels} disabled={f.status!=='candidate'} label="证据等级" value={level} onChange={setLevel}/>
   {(f.status==='candidate'||reason)&&<Input label={decline?'撤下依据':'取舍说明'} required={decline||level==='inferred'} placeholder={decline?'说明为什么不采用这项数值':'推定项需说明推断过程'} value={reason} onChange={setReason} textarea rows="3" disabled={f.status!=='candidate'}/>}
   {s?.format==='report'&&<Note>只采纳到本次样本代号。请核对设备、批次与版本。</Note>}
  </Section>
 </Inspector>
}
export function Facts(){
 const {doc,go,policy,base,target,snap,setDrawer}=useDesk()
 const [q,setQ]=useState(''),[status,setStatus]=useState('all'),[choice,choose]=useState(''),[create,setNew]=useState()
 const f=doc.facts
 const [all,setAll]=useState(false)
 const bySource=useMemo(()=>new Map(doc.sources.map(s=>[s.id,s])),[doc.sources])
 const need=recipeFor(doc.category,base.recipes).facts
 const required=need.filter(k=>!f.some(a=>searchKey(a.field)===searchKey(k)&&a.status==='accepted'&&(!a.batch||a.batch===doc.identity.batch)))
 const list=f.filter(r=>(status==='all'||status===r.status)&&(!q||searchKey(r.field+' '+r.value+' '+r.quote+' '+r.batch).includes(searchKey(q))))
 const item=list.find(a=>a.id===choice)||list[0]
 const conflict=x=>f.filter(g=>g.id!==x.id&&g.status!=='rejected'&&g.field===x.field&&g.batch===x.batch&&searchKey(x.value)!==searchKey(g.value))
 const select=k=>{choose(k);if(window.innerWidth<=1010)setDrawer('right')}
 useEffect(()=>{
  if(!target)return
  const hit=f.find(q=>q.id===target||q.field===target)
  setStatus('all');setQ('')
  if(hit)choose(hit.id)
  else if(need.includes(target))setNew({field:target})
 },[target])
 function next(id){
  const i=list.findIndex(v=>v.id===id)
  const order=list.slice(i+1).concat(list.slice(0,i))
  const n=order.find(p=>p.status==='candidate')||order[0]
  if(n)choose(n.id)
 }
 return <>
  <Main title="规格核对" subtitle={snap.audit.metrics.accepted+' 条已采纳，'+f.filter(r=>r.status==='candidate').length+' 条待核对'}
   actions={<Button kind="primary" icon={Plus} onClick={()=>setNew({})}>补充规格</Button>}>
   <div className="pageContent factsContent">
    {!!required.length&&<div className="missingList"><span>待核对</span>{required.map(k=>{
     const existing=f.find(q=>q.field===k&&q.status==='candidate')
     return <button key={k} onClick={()=>{if(existing){setQ('');setStatus('all');select(existing.id)}else setNew({field:k})}}>{k}{existing?<ScanSearch size={12}/>:<Plus size={12}/>}</button>
    })}</div>}
    <div className="paper factsBoard">
     <div className="factsHead">
      <Tabs options={{all:'全部',...statusLabel}} value={status} onChange={setStatus}/>
      <SearchBox value={q} onChange={setQ} placeholder="搜索字段、批次"/>
     </div>
     {!list.length?<Empty icon={Table2} title={f.length?'当前筛选没有结果':'还没有候选值'} desc={f.length?'调整关键词或切换状态':'可以导入手册、规格或白名单报告，使用本机规则或选页提取。'}><Button onClick={()=>go('sources')}>回到资料</Button></Empty>:
     <div className="factsTable">
      <div><span>字段</span><span>原始值</span><span>来源</span><span>状态</span></div>
      {list.slice(0,all?list.length:150).map(r=><button type="button" key={r.id} className={item?.id===r.id?'selected':''} onClick={()=>select(r.id)}>
       <b>{caption(r)}{r.batch&&<small>{r.batch}</small>}</b>
       <span>{r.value}{!!conflict(r).length&&r.status!=='rejected'&&<small className="warnText">另有取值</small>}</span>
       <small>{bySource.get(r.source)?.label}<em>{r.ref||'P.'+(readingEntry(r)?.page||r.page)+'　·　'+(readingEntry(r)?'独立复读':how[r.method])}</em></small>
       <Pill type={r.status==='accepted'?'ok':r.status==='candidate'?'sand':''}>{statusLabel[r.status]}</Pill>
      </button>)}
      {list.length>150&&!all&&<button onClick={()=>setAll(true)}>展开全部</button>}
     </div>}
    </div>
    <Section title="本步检查"><Issues onFix={m=>{
     const hit=f.find(q=>q.id===m.target||q.field===m.target&&q.status==='candidate')
     if(hit){setQ('');setStatus('all');select(hit.id)}else setNew({field:m.target})
    }}/></Section>
   </div>
  </Main>
  {item?<Decide key={item.id+item.status} f={item} conflicts={conflict(item)} select={v=>{setQ('');setStatus('all');choose(v)}} next={next}/>:<Inspector title="证据等级" footer={<Next/>}>
   <Section>{Object.entries(policy.levels).map(([k,v])=><KeyVal key={k} k={v}>{({verified:'厂商或实测依据',observed:'目视可见',corroborated:'两个独立来源',inferred:'保留推断理由',unknown:'保留待查'})[k]}</KeyVal>)}</Section>
   <Section><Note>AI 生成的候选须逐条核对。设备报告只对所选批次有效。</Note></Section>
  </Inspector>}
  {create&&<AddFact initial={create} close={()=>setNew(null)} after={key=>{setQ('');setStatus('all');select(key)}}/>}
 </>
}
