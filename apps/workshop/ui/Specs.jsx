import { $t, msgText } from '@partscope/i18n'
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
 return <><Main title={msgText('workshop.productIdentityAndScale')} subtitle="按实际 SKU 和修订建档。未知尺寸可以留空，先保存草稿。"
  actions={<Button kind="primary" icon={Save} disabled={!!busy||!changed} onClick={save}>{msgText('workshop.saveModelNumber')}</Button>}>
  <div className="pageContent">
   <div className="productPlate"><div><small>{$t(recipe.label)}　/　{$t(u.manufacturer||'待定厂商')}</small>
    <h2>{$t(u.name||'待填写型号')}</h2><p>{$t(u.variant||'版本待定')}</p>
    <div className="actions">{doc.sandbox&&<Pill type="sand">{msgText('workshop.drill')}</Pill>}<Pill>{(picture?msgText('workshop.references2'):(cover?msgText('workshop.modelPackCover'):msgText('workshop.pendingMaterials')))}</Pill><span>{doc.sources.length} {msgText('workshop.setOfMaterials')}</span></div>
   </div>
    {(picture||cover)?<img src={picture?docImage(doc.id,picture):cover} alt={msgText('workshop.productPreview')}/>:<Box size={92} strokeWidth={1}/>}
   </div>
   <Section title={msgText('workshop.projectScope')}>
    <div className="fields">
     <Input label="厂商" required {...bind('manufacturer')}/><Input label="完整型号" required {...bind('name')}/>
     <Input label="SKU / 订货号" required {...bind('sku')}/><Input label="版本范围" placeholder={msgText('workshop.capacityOcOrCoolerVersion')} required {...bind('variant')}/>
     <Input label="PCB 板号" placeholder={msgText('workshop.fillExactlyAsPerSilkScreenMarking')} {...bind('boardNo')}/><Input label="硬件修订" placeholder={msgText('workshop.forExample102x')} {...bind('revision')}/>
     <Input label="批次代号" placeholder={msgText('workshop.mayBeLeftBlankToAvoidUsing')} {...bind('batch')}/>
     <Input label="版次未明或不适用的说明" placeholder={msgText('workshop.listItemsStillRequiringConfirmation')} {...bind('scopeNote')}/>
    </div>
   </Section>
   <Section title={msgText('workshop.productEnvelopeMm')}>
    <div className="fields triple">{[['width','正视宽 X'],['height','正视高 Y'],['depth','厚度 Z']].map(([k,label])=>
     <Numeric key={k} label={label} min="0" max="5000" placeholder={msgText('workshop.pendingTest')} value={u[k]||''} onChange={bind(k).onChange}/>)}</div>
    <p className="dim">{msgText('workshop.originIsAtTheTopLeftCorner')}</p>
    <SourceSelect label="尺寸依据" {...bind('basis')}/>
    <Input label="图纸页码、取点与测量记录" textarea rows="2" {...bind('dimensionNote')}/>
    {!!dimFacts.length&&<div className="suggestions">{dimFacts.map(f=><button key={f.id} className="link" onClick={()=>go('facts',f.id)}>{(f.status==='candidate'?msgText('workshop.candidates2'):msgText('workshop.checked2'))} · {$t(f.value)} <ArrowUpRight size={13}/></button>)}</div>}
    <Button disabled={!!busy||!changed} icon={Save} onClick={save}>{msgText('workshop.saveProjectScopeAndScale')}</Button>
   </Section>
  </div>
 </Main>
 <Inspector title={msgText('workshop.modelCheck')} tag={changed?<Pill type="sand">{msgText('workshop.yesModified')}</Pill>:<Pill>r{$t(snap.rev)}</Pill>}
  footer={<Button block kind="primary" disabled={!!busy} onClick={async()=>{if(!changed||await save())go('sources')}}>{(changed?msgText('workshop.saveAndContinue'):msgText('workshop.continueGatheringInformation'))} <ArrowRight size={15}/></Button>}>
   <Section title={msgText('workshop.reviewNotes', recipe.label)}><p className="dim">{$t(recipe.inspect)}</p></Section>
   <Section title={msgText('workshop.gap')}><Issues/></Section>
   <Section title={msgText('workshop.positionReference')}>{doc.sources.filter(s=>s.board).length?doc.sources.filter(s=>s.board).map(s=><ShortSource key={s.id} s={s} action={()=>go('board',s.id)}/>):<button className="link" onClick={()=>go('board')}>{msgText('workshop.searchForSameVersionPositionMap')} <ArrowRight size={14}/></button>}</Section>
   <Section title={msgText('workshop.pendingVerificationSpecifications')}><div className="tagCloud">{recipe.facts.map(f=><button key={f} onClick={()=>go('facts',f)}>{$t(f)}</button>)}</div></Section>
   {doc.approval&&<Note type="warn">{msgText('workshop.changesInScopeOrDimensionsMayInvalidate')}</Note>}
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
  <svg viewBox={[-span/2-pad,-high/2-pad,span+2*pad,high+2*pad].join(' ')} width="100%" style={{maxHeight:130,display:'block',background:'#e5ecef',borderRadius:5}} role="img" aria-label={msgText('workshop.originalReadingLocalArea')}>
   <image x={-x-w/2} y={-y-h/2} width={s.width} height={s.height} transform={'rotate('+Number(q.angle||0)+')'} href={docImage(doc.id,s)} />
  </svg>
  <KeyVal k="首次读数">{$t(q.first)}</KeyVal><KeyVal k="独立复读">{$t(q.second)}</KeyVal>
  <Note>{(q.kind==='label'?msgText('workshop.usedToVerifyImagePartNumbersInternal'):msgText('workshop.forAssemblyDimensionVerificationOnlyTheOverall'))}</Note>
  {src&&<Button block kind="plain" onClick={()=>go('sources',src.id+'~'+q.page)}>{msgText('atlas.view')}{(src.format==='pdf'?msgText('workshop.drawingPage', q.page):msgText('workshop.originalPhoto'))}<ArrowUpRight size={15}/></Button>}
 </div>
}
function QuotePreview({f,s}){
 const {doc,go}=useDesk()
 const {value,error,pending}=useLoad(signal=>s?.extracted?get('projects/'+doc.id+'/source/'+s.id+'/page/'+f.page,signal):null,[f.id])
 if(!s)return <Note type="warn">{msgText('workshop.theDataHasBeenRemovedPleaseRestore')}</Note>
 if(s.format==='image')return <div className="factImage"><img src={docImage(doc.id,s)} alt={$t(s.label)}/>{f.box&&<span style={{left:f.box[0]/s.width*100+'%',top:f.box[1]/s.height*100+'%',width:f.box[2]/s.width*100+'%',height:f.box[3]/s.height*100+'%'}}/>}</div>
 if(s.board)return <button className="link" onClick={()=>go('board',f.ref)}>{msgText('workshop.viewInLocationMap')} {$t(f.ref)} <ArrowUpRight size={13}/></button>
 if(pending)return <Spinner/>
 if(error)return <Note type="warn">{$t(error)}</Note>
 const txt=value?.text||'',idx=txt.indexOf(f.quote)
 return <p className="rawQuote">{$t(idx>0&&'…'+txt.slice(Math.max(0,idx-100),idx))}<mark>{$t(f.quote)}</mark>{$t(idx>=0&&txt.slice(idx+f.quote.length,idx+f.quote.length+120))}{idx>=0&&txt.length>idx+f.quote.length+120&&'…'}</p>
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
 return <Modal title={msgText('workshop.addCandidateSpecifications')} onClose={close}>
  <form className="stack" onSubmit={async e=>{
   e.preventDefault()
   const r=await run('fact',{fact:v})
   if(r){close();after?.(r.target)}
  }}>
   <div className="fields"><SourceSelect required wide label="依据" filter={s=>!s.board} value={v.source} onChange={updateSource}/>
    <Input required label="字段名" list="fieldNames" placeholder={msgText('workshop.forExampleCpuSocket')} {...bind('field')}/>
    <datalist id="fieldNames">{recipe.facts.map(t=><option value={t} key={t}/>)}</datalist>
    <Input required label="值和单位" {...bind('value')}/>
    <Select label="证据等级" {...bind('level')} options={policy.levels}/>
    <Input label="仅适用的批次" {...bind('batch')} disabled={s?.format==='report'}/>
   </div>
   {s?.pages>1&&<Numeric label={'页码 / '+s.pages} min="1" max={s.pages} step="1" {...bind('page')}/>}
   {data?.text&&<div className="extractBox"><p onMouseUp={()=>{const q=window.getSelection().toString().trim();if(q&&data.text.includes(q))bind('quote').onChange(q)}}>{$t(data.text)}</p></div>}
   <Input label={s?.extracted?'原文片段':'原图位置或可见标记'} hint={s?.extracted?'可以在上面选中一段原文。系统会检查引文能否回查。':'描述证据所在的区域，避免凭外形推测精确型号。'} required textarea rows="3" {...bind('quote')}/>
   <Button type="submit" kind="primary" disabled={!!busy}>{msgText('workshop.submitForReview')}</Button>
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
 return <Inspector title={msgText('workshop.reviewEvidence2')} tag={<Pill>{$t(how[f.method])}</Pill>} footer={
  decline?<div className="actions"><Button onClick={()=>reject(false)}>{msgText('workshop.cancel')}</Button><Button kind="danger" onClick={()=>act('rejected')} disabled={!!busy||!reason.trim()}>{msgText('workshop.confirmRemoval3')}</Button></div>:
  f.status==='candidate'?<div className="dualActions"><Button onClick={()=>reject(true)}>{msgText('workshop.remove2')}</Button>
   <Button icon={Check} kind="primary" disabled={!!busy||s?.quarantine||level==='unknown'} onClick={()=>act('accepted')}>{msgText('workshop.acceptAndContinue')}</Button></div>:
  <Button icon={RotateCcw} block onClick={()=>act('candidate')}>{msgText('workshop.returnToReview')}</Button>}>
  <Section title={$t(caption(f))}>
   <h2 className="break">{$t(f.value)}</h2>
   <ShortSource s={s} action={()=>go('sources',s.id+'~'+f.page)}/>
   <KeyVal k="页码或位号">{$t(f.ref||('第 '+(reading?.page||f.page)+' 页'))}</KeyVal>
   <KeyVal k="适用批次">{$t(f.batch||(reading?.kind==='mechanical'?'通用机械图':reading?'单次拍摄':/受测|QVL/.test(f.field)?'兼容表受测样本':'型号范围'))}</KeyVal>
   {s?.quarantine&&<Note type="warn">{$t(s.quarantine)}</Note>}
   {f.agent&&<small className="dim">{$t(f.agent.model)}　·　{$t(f.agent.ver)}</small>}
  </Section>
  <Section title={(reading?msgText('workshop.areaIntersectionVerification'):msgText('workshop.originalContext'))}>{reading&&s?<Reading f={f} s={s} meta={reading}/>:<><QuotePreview f={f} s={s}/>{!s?.extracted&&<p className="dim">{$t(f.quote)}</p>}</>}</Section>
  {!!conflicts.length&&<Section title={msgText('workshop.otherValuesInTheSameRange')}><Note type="warn">{msgText('workshop.valueExistsInDisputePleaseRetainThe')}</Note>{conflicts.map(q=><button className="link" key={q.id} onClick={()=>select(q.id)}>{$t(q.value)} · {$t(statusLabel[q.status])}</button>)}</Section>}
  <Section title={msgText('workshop.verifyConclusion')}>
   <Select options={policy.levels} disabled={f.status!=='candidate'} label="证据等级" value={level} onChange={setLevel}/>
   {(f.status==='candidate'||reason)&&<Input label={decline?'撤下依据':'取舍说明'} required={decline||level==='inferred'} placeholder={(decline?msgText('workshop.explanationForWhyThisValueIsNot'):msgText('workshop.inferredItemsRequireExplanationOfTheInference'))} value={reason} onChange={setReason} textarea rows="3" disabled={f.status!=='candidate'}/>}
   {s?.format==='report'&&<Note>{msgText('workshop.onlyAcceptedForThisSampleDesignationPlease')}</Note>}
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
  <Main title={msgText('workshop.verifySpecifications')} subtitle={snap.audit.metrics.accepted+' 条已采纳，'+f.filter(r=>r.status==='candidate').length+' 条待核对'}
   actions={<Button kind="primary" icon={Plus} onClick={()=>setNew({})}>{msgText('workshop.supplementalSpecifications')}</Button>}>
   <div className="pageContent factsContent">
    {!!required.length&&<div className="missingList"><span>{msgText('fit.check2')}</span>{required.map(k=>{
     const existing=f.find(q=>q.field===k&&q.status==='candidate')
     return <button key={k} onClick={()=>{if(existing){setQ('');setStatus('all');select(existing.id)}else setNew({field:k})}}>{$t(k)}{existing?<ScanSearch size={12}/>:<Plus size={12}/>}</button>
    })}</div>}
    <div className="paper factsBoard">
     <div className="factsHead">
      <Tabs options={{all:'全部',...statusLabel}} value={status} onChange={setStatus}/>
      <SearchBox value={q} onChange={setQ} placeholder={msgText('workshop.searchFieldBatch')}/>
     </div>
     {!list.length?<Empty icon={Table2} title={(f.length?msgText('builder.noResultsWithTheseFilters'):msgText('workshop.noCandidateValues'))} desc={f.length?'调整关键词或切换状态':'可以导入手册、规格或白名单报告，使用本机规则或选页提取。'}><Button onClick={()=>go('sources')}>{msgText('workshop.returnToMaterials')}</Button></Empty>:
     <div className="factsTable">
      <div><span>{msgText('workshop.fields')}</span><span>{msgText('workshop.originalValue')}</span><span>{msgText('workshop.source')}</span><span>{msgText('workshop.status')}</span></div>
      {list.slice(0,all?list.length:150).map(r=><button type="button" key={r.id} className={item?.id===r.id?'selected':''} onClick={()=>select(r.id)}>
       <b>{$t(caption(r))}{r.batch&&<small>{$t(r.batch)}</small>}</b>
       <span>{$t(r.value)}{!!conflict(r).length&&r.status!=='rejected'&&<small className="warnText">{msgText('workshop.otherValuesAvailable')}</small>}</span>
       <small>{$t(bySource.get(r.source)?.label)}<em>{$t(r.ref||'P.'+(readingEntry(r)?.page||r.page)+'　·　'+(readingEntry(r)?'独立复读':how[r.method]))}</em></small>
       <Pill type={r.status==='accepted'?'ok':r.status==='candidate'?'sand':''}>{$t(statusLabel[r.status])}</Pill>
      </button>)}
      {list.length>150&&!all&&<button onClick={()=>setAll(true)}>{msgText('workshop.expandAll')}</button>}
     </div>}
    </div>
    <Section title={msgText('workshop.thisStepCheck')}><Issues onFix={m=>{
     const hit=f.find(q=>q.id===m.target||q.field===m.target&&q.status==='candidate')
     if(hit){setQ('');setStatus('all');select(hit.id)}else setNew({field:m.target})
    }}/></Section>
   </div>
  </Main>
  {item?<Decide key={item.id+item.status} f={item} conflicts={conflict(item)} select={v=>{setQ('');setStatus('all');choose(v)}} next={next}/>:<Inspector title={msgText('workshop.evidenceLevel')} footer={<Next/>}>
   <Section>{Object.entries(policy.levels).map(([k,v])=><KeyVal key={k} k={v}>{$t(({verified:'厂商或实测依据',observed:'目视可见',corroborated:'两个独立来源',inferred:'保留推断理由',unknown:'保留待查'})[k])}</KeyVal>)}</Section>
   <Section><Note>{msgText('workshop.aiGeneratedCandidatesMustBeVerifiedIndividually')}</Note></Section>
  </Inspector>}
  {create&&<AddFact initial={create} close={()=>setNew(null)} after={key=>{setQ('');setStatus('all');select(key)}}/>}
 </>
}
