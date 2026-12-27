import { $t } from '@partscope/i18n'
import React,{useState,useEffect} from 'react'
import {ChevronRight,ChevronDown,ShieldCheck,PackageCheck,Package,ArrowUpRight,Check,History,FileCheck2,CircleDashed,Files,BookOpen} from 'lucide-react'
import {Main,Inspector,Section,Note,Pill,Button,Input,Toggle,DownloadBtn,KeyVal,Modal,Ext,useDesk} from './common'
import {get,projectUrl,when} from './api'
function nextVersion(v){
 if(!v)return '1.0.0'
 const [x,y,z]=v.split('.').map(Number)
 return [x,y,z+1].join('.')
}
function Handoff({onSign}){
 const {policy,snap,go,setModal}=useDesk()
 const blocked=snap.audit.stages.filter(s=>s.id!=='release'&&s.count)
 return <Section title={$t("交付前检查")} action={<button type="button" className="link" onClick={()=>setModal('checks')}>{$t("全部检查")} <ChevronRight size={14}/></button>}>
  {blocked.length?<div className="handoff">
   {blocked.map(s=>{
    const issue=snap.audit.issues.find(i=>i.stage===s.id)
    return <button key={s.id} type="button" onClick={()=>go(s.id,issue.target)}>
     <CircleDashed size={16}/><b>{$t(s.label)}</b><span>{$t(s.first)}</span><Pill type="warn">{$t(s.count)} {$t("项")}</Pill><ChevronRight size={16}/>
    </button>
   })}
  </div>:<Note type="ok">{$t("从型号到逐视角验收，前八步已通过程序检查。请人工核对以下内容。")}</Note>}
  {blocked.length>0&&<p className="dim">{$t("点击一项返回相应工序。当前资料缺口只影响这个项目，其他项目仍可继续。")}</p>}
 </Section>
}
function Approval(){
 const {doc,policy,snap,run,busy}=useDesk()
 const a=snap.audit,prev=doc.approval
 const [by,setBy]=useState(''),[note,setNote]=useState(''),[checks,setChecks]=useState({})
 const valid=by.trim()&&note.trim()&&Object.keys(policy.reviews).every(k=>checks[k])
 if(a.ready&&prev)return <Section title={$t("当前修订已签核")} action={<Pill type="ok">r{$t(snap.rev)}</Pill>}>
  <div className="signLine"><ShieldCheck size={22}/><strong>{$t(prev.by)}</strong><span className="dim">{$t(when(prev.at))}</span></div>
  <p className="releaseMemo">{$t(prev.note)}</p>
  <small className="dim">{$t("资料、实物清单、交付规则或验收结论发生变化时，工坊会重新检查本次签核是否有效。")}</small>
 </Section>
 return <Section title={$t("人工签核")} action={<Pill>{Object.values(checks).filter(Boolean).length} / {Object.keys(policy.reviews).length}</Pill>}>
  {prev&&<Note type="warn">{$t("上次签核已过期。请以本次核对结果为准。")}</Note>}
  <div className="releaseChecks">{Object.entries(policy.reviews).map(([key,label])=>
   <Toggle key={key} checked={checks[key]} onChange={v=>setChecks(c=>({...c,[key]:v}))}>{$t(label)}</Toggle>)}</div>
  <Input label="签核人" value={by} onChange={setBy} required placeholder={$t("姓名或代号")} maxLength={90}/>
  <Input label="验收说明" value={note} onChange={setNote} required textarea rows={3} placeholder={$t("记录本版核对范围、仍需注明的差异与发布条件")} maxLength={800}/>
  <div className="actions wrap"><Button kind="primary" icon={ShieldCheck} disabled={!valid||!!busy} onClick={()=>run('sign',{by,note,digest:a.stamp,checklist:checks})}>{$t(doc.sandbox?'签核演练结果':'确认并签核')}</Button><small className="dim">{$t("记录到本机资料库")}</small></div>
 </Section>
}
function CreatePackage(){
 const {doc,snap,run,busy}=useDesk()
 const versions=snap.releases.versions
 const [v,setV]=useState(()=>nextVersion(versions[0]?.version))
 const exists=versions.some(x=>x.version===v)
 const valid=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(v)
 return <Section title={$t(doc.sandbox?'生成演练包':'生成独立展示包')}>
  <p className="dim">{$t("生成包含查看器、模型、规格和文件校验清单的静态站点。只在本地打包，已有版本将保留。")}</p>
  <div className="packForm">
   <Input label="版本号" value={v} onChange={setV} placeholder="1.0.0" maxLength={20} required/>
   <Button kind="primary" icon={Package} disabled={!!busy||exists||!valid} onClick={async()=>{const result=await run('publish',{version:v});if(result)setV(nextVersion(v))}}>{$t("生成版本")}</Button>
  </div>
  {exists?<Note type="warn">{$t("版本已存在，请使用新的版本号。")}</Note>:!valid?<small>{$t("输入三段数字，如 1.0.1。")}</small>:null}
 </Section>
}
function Versions(){
 const {doc,snap,notify,busy,run}=useDesk()
 const {versions,active,log}=snap.releases
 const [confirm,setConfirm]=useState(null),[checks,set]=useState({})
 async function verify(v){
  set(c=>({...c,[v]:'校验中…'}))
  try{const result=await get('projects/'+doc.id+'/verify/'+v)
   set(c=>({...c,[v]:result.count+' 份文件一致'}))
  }catch(e){notify(e.message,'error');set(c=>({...c,[v]:'校验失败'}))}
 }
 return <Section title={$t("本地版本")} action={active&&<Ext url={'/preview/'+doc.id+'/active/'}>{$t("打开活动版本")}</Ext>}>
  {!versions.length?<p className="dim">{$t("还未生成版本。生成后可在这里预览、校验和下载。")}</p>:versions.map(v=>{
   const on=active?.version===v.version
   return <div key={v.version} className="releaseRow">
    <header><PackageCheck size={18}/><b>v{v.version}</b>{on?<Pill type="ok">{$t("当前活动")}</Pill>:doc.sandbox?<Pill type="sand">{$t("演练")}</Pill>:null}<span className="dim">r{$t(v.rev)} · {$t(when(v.at))}</span></header>
    <span className="mono dim hash" title={v.digest}>SHA-256 · {v.digest}</span>
    <div className="actions wrap">
     <Ext className="btn small" url={'/preview/'+doc.id+'/'+v.version+'/'}>{$t("预览")}</Ext>
     <DownloadBtn kind="small" url={projectUrl(doc.id,'zip/'+v.version)} name={doc.id+'-'+v.version+(doc.sandbox?'-sample':'')+'.zip'}>{$t("下载 ZIP")}</DownloadBtn>
     <Button kind="plain small" icon={FileCheck2} onClick={()=>verify(v.version)}>{$t(checks[v.version]||'校验')}</Button>
     {!doc.sandbox&&!on&&<Button kind="plain small" onClick={()=>setConfirm(v.version)}>{$t(active?'切换至此版本':'启用版本')}</Button>}
    </div>
   </div>
  })}
  {log.length>0&&<details className="releaseLog"><summary>{$t("操作记录")}</summary>{log.map((x,i)=><KeyVal k={x.action+' · '+x.target} key={i}>{$t(when(x.at))}</KeyVal>)}</details>}
  {confirm&&<Modal narrow title={$t("切换活动版本")} onClose={()=>setConfirm(null)} footer={<>
   <Button onClick={()=>setConfirm(null)}>{$t("取消")}</Button>
   <Button kind="primary" disabled={!!busy} onClick={async()=>{if(await run('activate',{version:confirm,expected:active?.version||''}))setConfirm(null)}}>{$t("确认启用 v")}{$t(confirm)}</Button>
  </>}><p>{$t("本机固定预览地址将指向 v")}{$t(confirm)}。{$t(active&&'仍可切回 v'+active.version+'。')}{$t("外部托管的文件不会变化。")}</p></Modal>}
 </Section>
}
export function Release(){
 const {doc,snap,policy,setModal,go}=useDesk()
 const a=snap.audit
 const previewFacts=doc.facts.filter(x=>x.status==='accepted'&&(!x.batch||x.batch===doc.identity.batch))
 return <><Main title={$t("交付")} subtitle={doc.identity.name} actions={<Button kind="small" icon={History} onClick={()=>setModal('history')}>{$t("修订记录")}</Button>}>
  <div className="pageContent releaseContent">
   {doc.sandbox&&<Note>{$t("演练项目只生成有标识的测试包，不能设为商品的活动版本。")}</Note>}
   {!a.ready&&<Handoff/>}
   {a.warnings.some(w=>w.stage!=='release')&&<Section title={$t("须人工留意")}>{a.warnings.filter(w=>w.stage!=='release').slice(0,16).map((w,i)=><button type="button" key={i} className="releaseWarn" onClick={()=>go(w.stage,w.target)}>{$t(w.message)}<ChevronRight size={14}/></button>)}</Section>}
   {a.canSign&&<Approval key={a.stamp}/>}
   {a.ready&&<CreatePackage/>}
   <Versions/>
  </div>
 </Main><Inspector title={$t("交付范围")} tag={<Pill type={a.ready?'ok':'warn'}>{$t(a.ready?'可以打包':a.canSign?'待签核':'待处理')}</Pill>}>
  <Section title={$t("随包展示")}>
   <KeyVal k="展示规格">{$t(previewFacts.length+' 条采纳记录')}</KeyVal>
   <KeyVal k="模型实体">{$t(a.metrics.parts+' 个')}</KeyVal>
   <KeyVal k="可选部件">{$t(doc.bom.parts.filter(p=>p.physical&&p.hotspot).length+' 个')}</KeyVal>
   <p className="dim">{$t("包含产品名、SKU、硬件版次、尺寸、通过核对的规格、部件说明和三维资产。请检查文字及模型贴图能否公开。")}</p>
  </Section>
  <Section title={$t("留在本机")}>
   <p className="dim">{$t("原件、原始点位和网络、报告、AI 提取记录、批次编号、对照截图及核对人信息不列入展示数据。")}</p>
   <Button icon={Files} kind="small" onClick={()=>setModal('tools')}>{$t("备份本机资料库")}</Button>
  </Section>
  <Section title={$t("核对依据")}>
   <KeyVal k="规则">{policy.version}</KeyVal>
   <KeyVal k="签核摘要" mono>{$t(a.stamp.slice(0,14))}</KeyVal>
   <button type="button" className="link" onClick={()=>setModal('guide')}><BookOpen size={15}/>{$t("交付规范")}</button>
  </Section>
 </Inspector></>
}
