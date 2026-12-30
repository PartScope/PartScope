import { $t, getLocale } from '@partscope/i18n'
import './plate-picker.css'
import {specSheet} from '@partscope/fit/catalog-fields'
import {CaseEditionSelect,CaseProfilePicker} from './CaseProfile.jsx'
import {buildPath} from './case-profile.js'
import {encode} from '@partscope/fit/selection'
import {withFans} from '@partscope/fit/fan-bank'
import {BayPicker} from './BayPicker.jsx'
import { demoForProduct } from '@partscope/fit/demos'
import {microscope,chipName,lensSummary} from '@partscope/renderer/microscopy'
import React from 'react'
import {Fan,PcCase,Share2,ChevronRight,ExternalLink,Info,LocateFixed,Layers3,Database,Cpu,PanelTop,Network,Microchip,Search} from 'lucide-react'
import {IconBtn} from './Stage.jsx'
import {MaterialInsights} from './MaterialInsights.jsx'
import {PartEye} from './PartVisibility.jsx'
import {Vendor} from '../../branding/Vendor.jsx'
import brandSources from '../../../brand-sources.md?url&no-inline'
import './review-scope.css'
import './chassis.css'

function ReviewScope({p}){
 const check=p.modelReview
 if(!check)return null
 const {observed=0,verified=0,inferred=0}=check.grades
 return <details className="reviewScope" key={p.id}>
  <summary><span><Layers3 size={15}/>{$t("复核范围")}</span><strong>{check.parts.toLocaleString(getLocale())} {$t("个分件")}</strong><ChevronRight size={15}/></summary>
  <div><p>{$t(check.highlight)}</p><p>{$t(check.limit)}</p>
   <dl>{[['规格核实',verified],['实物可见',observed],['结构推定',inferred]].map(([k,n])=><div key={k}><dt>{$t(k)}</dt><dd>{n}</dd></div>)}</dl>
  </div>
 </details>
}
function EvidenceCard({p}){
 const a=microscope(p)
 const gaps=a.receipt?.deviations||[]
 const [showAll,expand]=React.useState(false)
 const preview=lensSummary(a.dies),list=showAll?a.dies:preview
 const noun=a.dies.every(d=>d.kind==='architecture')?'架构图':'显微图'
 return <section className="evidenceCard">
  {list.map(d=><a className="microEntry" key={d.id} href={'#'+p.id+'/die/'+d.id}>
   <Microchip size={22}/><span><small>{$t(d.kind==='package'?(d.architecture===false?'封装微距':'封装微距与架构'):d.relationship==='comparison'?'同代参考图':d.kind==='architecture'?'架构分区':'裸片显微图')}</small><strong>{$t(chipName(p,d))}</strong><em>{$t(d.subtitle)}</em></span><ChevronRight size={18}/></a>)}
  {a.dies.length>preview.length&&<button type="button" className="lensListToggle" aria-expanded={showAll} onClick={()=>expand(!showAll)}>{$t(showAll?'收起'+noun:'展开其余 '+(a.dies.length-preview.length)+' 个'+noun+'入口')}<ChevronRight size={15}/></button>}
  {import.meta.env.MODE==='studio'&&p.assembly&&!p.scene&&!p.scripted&&<a className="proofEntry" href={'#workshop/'+p.id+'/model/proof'}><LocateFixed size={15}/>{$t("对照实物点位与装配记录")}<ChevronRight size={15}/></a>}
  {gaps.length>0&&<p className="proofWarning">{$t(gaps[0].note)}<strong> {$t("偏差")} {$t(gaps[0].overlap)} mm</strong></p>}
 </section>
}
export function ProductInfo({caseLayout,chooseProfile,chooseEdition,shellLayout,visibility,finish,products=[],bayPicker,plate,choosePlate,p,selected,setSelected,tab,setTab,partQuery,setPartQuery,share,review,def,standalone=false,variants,select,children}){
 const needle=partQuery.trim().toLowerCase()
 const layout=caseLayout||shellLayout
 const matches=tab===1?p.parts.flatMap((row,i)=>layout?.blocked(i)?[]:!needle||row.some(v=>typeof v==='string'&&(v.toLowerCase().includes(needle)||$t(v).toLowerCase().includes(needle)))?[i]:[]):[]
 const chassis=caseLayout?.spec||p.chassis
 const sourceSpecs=layout?p.specs.map(([title,rows])=>[title,rows.filter(([,,part])=>!layout.blocked(part))]).filter(([,rows])=>rows.length):p.specs
 const sheet=specSheet(p,caseLayout?.spec||p.rig?.info||p.chassis,sourceSpecs)
 const specs=sheet.entries.length?[["标准规格",sheet.entries],...sheet.rest]:sourceSpecs
 const demo=React.useMemo(()=>!standalone && !p.draft && !p.trial && demoForProduct(products,p.id),[standalone,products,p.id,p.draft,p.trial])
 return (   <section className="inspector" aria-label={$t("配件详情")}>
    <div className="headInfo">
     <div className="brandRow">
      <Vendor p={p}/>
      {p.draft&&<strong className="reviewFlag">{$t("试装中 · 未验收")}</strong>}
      <IconBtn title={$t("复制分享链接")} onClick={share}><Share2/></IconBtn>
     </div>
     <h1>{$t(p.name).split(" ").map((word,i)=><React.Fragment key={i}><span>{word}</span>{" "}</React.Fragment>)}</h1>
     <div className="tags">{p.tags.map(t=><span key={t}>{$t(t)}</span>)}</div>
    </div>
    <div className="tabs">{['规格参数','部件分区','数据来源'].map((t,i)=><button key={i} aria-pressed={tab===i} onClick={()=>{setTab(i);document.querySelector('.tabbody').scrollTop=0}}>{$t(t)}</button>)}</div>
    <div className="tabbody">
    {tab===0&&<>
     {caseLayout?.edition&&<CaseEditionSelect profile={caseLayout} choose={chooseEdition}/>}
     {caseLayout&&<CaseProfilePicker profile={caseLayout} choose={chooseProfile}/>}
     {shellLayout&&<div className="shellInfo" aria-live="polite">
       <div><strong>{$t(shellLayout.bare?'拆壳后卡尾深度':'原装卡尾深度')}</strong><b>{shellLayout.currentLength.toFixed(2)} mm</b></div>
       <p>{$t(shellLayout.bare?'原装':'拆壳后')} {(shellLayout.bare?shellLayout.stockLength:shellLayout.length).toFixed(2)} mm · {$t(shellLayout.note||'拆壳后需另配散热和支架。')}</p>
     </div>}
     {bayPicker&&<BayPicker picker={bayPicker}/>}
     {p.rig?.info?.brackets&&choosePlate&&<div className="platePicker">
       <div className="plateTitle"><strong>{$t("PCIe 挡片")}</strong><span>{$t("图鉴试装")}</span></div>
       <div role="group" aria-label={$t("挡片高度")}>{(p.rig.info.brackets[p.rig.info.profile]?['original','low','full']:['low','full']).map(choice=>{
         const key=choice==='original'?p.rig.info.profile:choice
         const b=choice==='original'?null:p.rig.info.brackets[key]
         if(!b&&p.rig.info.profile!==key)return null
         return <button key={choice} aria-pressed={plate===choice} onClick={()=>choosePlate(choice)}>
          <svg viewBox="0 0 22 32" width="19" height="29" fill="none" stroke="currentColor" strokeWidth="1.45" aria-hidden="true">
           <path d={key==='low'?'M5 11h12v16h-2v3H7v-3H5z M3 11v-2h16v2':'M5 5h12v22h-2v3H7v-3H5z M3 5V3h16v2 M8 9h6v3H8z'}/>
           <path d="M8 15h6v3H8z M8 21h6v3H8z"/>
          </svg>
          <span>{$t(key==='low'?'半高':'全高')}<small>{$t(b?.evidenceKind==='design'?'设计方案':b?'替换件':'原配')}</small></span>
         </button>
       })}</div>
       <p>{$t(p.rig.info.brackets[plate]?.detail||'装机台会按机箱后窗高度选择挡片。')}</p>
     </div>}
     {demo&&<a className="caseEntry caseDemo" href={'#build/demo/'+demo.demo}>
      <PcCase size={23}/><span><strong>{$t(demo.name)} {$t("· 整机演示")}</strong><small>{$t(demo.label)}</small></span><ChevronRight size={16}/>
     </a>}
     {p.chassis&&!p.draft&&!p.trial&&<a className="caseEntry" href={buildPath('case',p.id,finish,caseLayout)}>
      <PcCase size={23}/><span><strong>{$t("试装一套整机")}</strong><small>{$t(chassis.layout==='bkb'?'显卡背面直插':chassis.layout==='direct'?'显卡直插':'显卡转接')} {$t("· 检查侧板与风扇净空")}</small></span><ChevronRight size={16}/>
     </a>}
     {!standalone&&!p.draft&&!p.trial&&p.rig?.info?.fanKits?.filter(kit=>kit.items.every(o=>products.some(x=>x.id===o.id&&!x.draft&&!x.trial))).map(kit=>
       <a className="caseEntry" key={kit.id} href={encode(withFans({chassis:p.id,...(caseLayout?{caseProfile:caseLayout.active.id,caseEdition:caseLayout.edition?.id}:{}),...(finish&&finish!==p.rig.finishes.default?{finishes:{chassis:finish}}:{})},kit.items))}>
        <Fan size={23}/><span><strong>{$t(kit.label)}</strong><small>{$t("在装机台预览随箱")} {kit.items.length} {$t("把风扇，可逐位更换")}</small></span><ChevronRight size={16}/>
       </a>)}
     <ReviewScope p={p}/>
     {((p.assembly&&!p.scene&&(!p.scripted||p.assembly.dies.length>0))||p.optics)&&<EvidenceCard key={p.id} p={p}/>}
     {p.scopeNote&&<div className="note"><Info/><p>{$t(p.scopeNote)}</p></div>}
     {!p.assembly&&<MaterialInsights {...{p,selected,setSelected,variants,select}}/>}
     {!!sheet.entries.length&&<div className="specLegend"><span className="requiredDot"/>{$t('必填规格')}<span>—</span>{$t('该型号未提供')}</div>}
     {specs.map(([title,rows],i)=><section className="specs" data-standard={i===0&&!!sheet.entries.length} key={i+title}>
       <h2>{[<Cpu/>,<Network/>,<PanelTop/>][i]}{shellLayout?.bare&&i===0?$t('原装规格')+' · ':''}{$t(title)}</h2>
       {rows.map(([field,value,part])=>{
        const required=i===0&&sheet.fields.find(f=>f.label===field)?.required
        const inside=<><span>{required&&<i className="requiredDot" title={$t('必填规格')} aria-label={$t('必填规格')}/>}{$t(field)}</span><strong>{$t(value)}</strong></>
        return Number.isInteger(part)&&p.parts?.[part]?.[0]?<button key={field+value} title={$t('定位'+p.parts[part][0])} className={'row '+(selected===part?'on':'')} onClick={()=>{setSelected(selected===part?-1:part);if(innerWidth<881)document.querySelector('.workspace').scrollTo(0,0)}}>{$t(inside)}</button>:<div className="row" key={field+value}>{$t(inside)}</div>
       })}
     </section>)}
     <div className="note"><Info/><p>{$t(p.note)}</p></div>
    </>}
    {tab===1&&<section className="partlist">
     <div className="parthead">
      <h2><LocateFixed/>{$t("定位部件")} <small>{layout?.count??p.parts.length}</small></h2>
      {(def||p.parts.length>10)&&<div className="input"><Search/><input type="search" aria-label={$t("搜索部件或引脚")} value={partQuery} placeholder={$t("搜索部件或引脚")} onChange={e=>setPartQuery(e.target.value)}/></div>}
     </div>
     {!matches.length&&<p className="note">{$t("没有匹配项，试试 USB 或风扇。")}</p>}
     {matches.map(i=>{
       const [name,title,desc]=p.parts[i],hidden=visibility?.isHidden(i)
       const alias=(def||p.targets)&&title&&title!==name&&!name.includes(title)&&$t(title)!==$t(name)
       return <div className="partRow" data-hidden={hidden} key={i}>
        <button className={'partLocate'+(i===selected?' on':'')} aria-pressed={i===selected} title={hidden?$t('显示并定位'):undefined} onClick={()=>{
          if(hidden)visibility.toggle(i)
          setSelected(i===selected?-1:i)
          if(innerWidth<881)document.querySelector('.workspace')?.scrollTo(0,0)
        }}>
         <span><LocateFixed/><span className="partRowName">{$t(name)}{alias&&<small className="alias">{$t(title)}</small>}</span><ChevronRight/></span>
         {selected===i&&<p>{$t(desc)}</p>}
        </button>
        <PartEye visibility={visibility} index={i}/>
       </div>
     })}
     <small>{$t("接口方向请对照对应型号的官方手册。几何结构为外观重建。")}</small>
    </section>}
    {tab===2&&<section className="sources">
      <h2><Database/>{$t("规格依据")}</h2>
      {p.release?.type==='photo-catalogue'&&<div className="atlas-proof"><strong>{$t("照片重建 · r")}{$t(p.release.revision)}</strong><p>{$t("独立对照")} {$t(p.release.references)} {$t("张参照图与")} {$t(p.release.screens)} {$t("个实机视图，使用")} {$t(p.release.models)} {$t("种公共模型。")}</p><p>{$t(p.scopeNote)}</p><p>{$t("外形和拆解用于结构说明。装配尺寸与公差请以制造商资料为准。")}</p></div>}
      <a href={p.url} target="_blank" rel="noopener noreferrer">{$t(p.sourceLabel||p.brand+' 官方规格')}<ExternalLink/></a>
      {!standalone&&p._bundle?.source&&<a href={p._bundle.source} download={p.id+'-sources.json'}>{$t("下载本版本的资料来源")}</a>}
      {!standalone&&<a href={brandSources} download="PartScope-品牌标识来源.md">{$t("下载品牌标识来源")}</a>}
      <a href={standalone?"./THIRD_PARTY.txt":window.PS_ASSETS?.notice||'./NOTICE.txt'} download="PartScope-NOTICE.txt">{$t("影棚环境与开源许可")}</a>
      {p._bundle?.notice&&<a href={p._bundle.notice} download={p.id+'-NOTICE.txt'}>{$t("器件模型与封装署名")}</a>}
      {def?.references.map(([s,url])=><a key={s} href={url} target="_blank" rel="noreferrer">{$t(s)}<ExternalLink/></a>)}<p>{$t(p.note)}</p>
      <h2><Layers3/>{$t("模型与标注")}</h2>
      {p.evidence?.map(([label,href,usage])=><React.Fragment key={href}><a href={href} target="_blank" rel="noreferrer">{$t(label)}<ExternalLink/></a>{usage&&<p>{$t(usage)}</p>}</React.Fragment>)}
      {def?.evidence?.map(([s,url])=><a key={s} href={url} target="_blank" rel="noreferrer">{$t(s)}<ExternalLink/></a>)}
      {(p.type===0||p.id==='gpu')&&<a href={p.id==='gig'?'https://c1.neweggimages.com/ProductImageCompressAll1280/13-145-514-02.jpg':p.url.replace('/us/','/').replace('spec/','')} target="_blank" rel="noreferrer">{$t("产品外观图 ·")} {$t(p.id==='gig'?'Newegg':p.brand)}<ExternalLink/></a>}
      {p.assembly?<><h2>{$t("未核实部分")}</h2>{p.assembly.missing.map(v=><p key={v.name}><strong>{$t(v.name)}</strong>　{$t(v.reason)}</p>)}</>:<p>{$t(p.type===0?'按产品图分区并映射到三维几何体。':'按标称外形尺寸和公开资料分件建模。芯片位置、装配间隙与内部结构为示意，印字不代表实际批次。')}{$t(def?'板载接口参照手册布局与针位图建模，背板和内部结构依据照片估算。通道路径为逻辑示意。':'')}{$t("未经实物测绘，不能用作布线或生产依据。")}</p>}
      {p.assembly?<p>{$t(p.scripted||!p.assembly.hash?'发布版本':'装配指纹')}　{$t((p.assembly.hash||p._bundle.version).slice(0,16))}</p>:review?<><h2><Microchip/>{$t("AI 辅助提取")}</h2><p>{$t(review.retrieved.slice(0,10))} {$t("采集。GPT-6.3-Astra 从官方规格中提取了")} {review.details.length} {$t("条信息，已核对原文。仅用于参数查询，未进行硬件实测。")}</p>
      {review.details.map(d=><details key={d.label}><summary>{$t(d.label)}</summary><p>{$t(d.value)}</p></details>)}
      <p>{$t("快照指纹")}　{$t(review.sourceHash.slice(0,16))}</p></>:<p>{$t("此样本尚未关联实测记录或 AI 提取结果。")}</p>}
    </section>}
    </div>
    {children}
   </section>)
}
