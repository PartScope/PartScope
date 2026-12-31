import { $t, msgText, getLocale } from '@partscope/i18n'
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
  <summary><span><Layers3 size={15}/>{msgText('atlas.reviewScope')}</span><strong>{check.parts.toLocaleString(getLocale())} {msgText('atlas.parts')}</strong><ChevronRight size={15}/></summary>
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
   <Microchip size={22}/><span><small>{(d.kind==='package'?((d.architecture===false?msgText('atlas.packageCloseUp'):msgText('atlas.packageAndArchitecture'))):(d.relationship==='comparison'?msgText('atlas.sameGenerationReference'):(d.kind==='architecture'?msgText('atlas.architectureRegions'):msgText('atlas.dieMicrograph'))))}</small><strong>{$t(chipName(p,d))}</strong><em>{$t(d.subtitle)}</em></span><ChevronRight size={18}/></a>)}
  {a.dies.length>preview.length&&<button type="button" className="lensListToggle" aria-expanded={showAll} onClick={()=>expand(!showAll)}>{(showAll?msgText('phrases.collapse', noun):msgText('phrases.showMoreLinks', (a.dies.length-preview.length), noun))}<ChevronRight size={15}/></button>}
  {import.meta.env.MODE==='studio'&&p.assembly&&!p.scene&&!p.scripted&&<a className="proofEntry" href={'#workshop/'+p.id+'/model/proof'}><LocateFixed size={15}/>{msgText('atlas.comparePhysicalLocationsAndAssemblyRecords')}<ChevronRight size={15}/></a>}
  {gaps.length>0&&<p className="proofWarning">{$t(gaps[0].note)}<strong> {msgText('atlas.deviation')} {$t(gaps[0].overlap)} mm</strong></p>}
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
 return (   <section className="inspector" aria-label={msgText('atlas.componentDetails')}>
    <div className="headInfo">
     <div className="brandRow">
      <Vendor p={p}/>
      {p.draft&&<strong className="reviewFlag">{msgText('atlas.trialFitAwaitingReview')}</strong>}
      <IconBtn title={msgText('atlas.copyShareLink')} onClick={share}><Share2/></IconBtn>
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
       <div><strong>{(shellLayout.bare?msgText('atlas.lengthWithoutShell'):msgText('atlas.lengthWithShell'))}</strong><b>{shellLayout.currentLength.toFixed(2)} mm</b></div>
       <p>{(shellLayout.bare?msgText('builder.stock'):msgText('atlas.withoutShell'))} {(shellLayout.bare?shellLayout.stockLength:shellLayout.length).toFixed(2)} mm · {$t(shellLayout.note||'拆壳后需另配散热和支架。')}</p>
     </div>}
     {bayPicker&&<BayPicker picker={bayPicker}/>}
     {p.rig?.info?.brackets&&choosePlate&&<div className="platePicker">
       <div className="plateTitle"><strong>{msgText('atlas.pcieBracket')}</strong><span>{msgText('atlas.tryInAtlas')}</span></div>
       <div role="group" aria-label={msgText('atlas.bracketHeight')}>{(p.rig.info.brackets[p.rig.info.profile]?['original','low','full']:['low','full']).map(choice=>{
         const key=choice==='original'?p.rig.info.profile:choice
         const b=choice==='original'?null:p.rig.info.brackets[key]
         if(!b&&p.rig.info.profile!==key)return null
         return <button key={choice} aria-pressed={plate===choice} onClick={()=>choosePlate(choice)}>
          <svg viewBox="0 0 22 32" width="19" height="29" fill="none" stroke="currentColor" strokeWidth="1.45" aria-hidden="true">
           <path d={key==='low'?'M5 11h12v16h-2v3H7v-3H5z M3 11v-2h16v2':'M5 5h12v22h-2v3H7v-3H5z M3 5V3h16v2 M8 9h6v3H8z'}/>
           <path d="M8 15h6v3H8z M8 21h6v3H8z"/>
          </svg>
          <span>{(key==='low'?msgText('atlas.lowProfile'):msgText('atlas.fullHeight'))}<small>{(b?.evidenceKind==='design'?msgText('atlas.design'):(b?msgText('atlas.replacement'):msgText('atlas.stock')))}</small></span>
         </button>
       })}</div>
       <p>{$t(p.rig.info.brackets[plate]?.detail||'装机台会按机箱后窗高度选择挡片。')}</p>
     </div>}
     {demo&&<a className="caseEntry caseDemo" href={'#build/demo/'+demo.demo}>
      <PcCase size={23}/><span><strong>{$t(demo.name)} {msgText('atlas.exampleBuild')}</strong><small>{$t(demo.label)}</small></span><ChevronRight size={16}/>
     </a>}
     {p.chassis&&!p.draft&&!p.trial&&<a className="caseEntry" href={buildPath('case',p.id,finish,caseLayout)}>
      <PcCase size={23}/><span><strong>{msgText('atlas.tryACompleteBuild')}</strong><small>{(chassis.layout==='bkb'?msgText('atlas.directGpuMountOnTheBackOf'):(chassis.layout==='direct'?msgText('builder.directGpuMount'):msgText('atlas.gpuRiser')))} {msgText('atlas.checkSidePanelAndFanClearance')}</small></span><ChevronRight size={16}/>
     </a>}
     {!standalone&&!p.draft&&!p.trial&&p.rig?.info?.fanKits?.filter(kit=>kit.items.every(o=>products.some(x=>x.id===o.id&&!x.draft&&!x.trial))).map(kit=>
       <a className="caseEntry" key={kit.id} href={encode(withFans({chassis:p.id,...(caseLayout?{caseProfile:caseLayout.active.id,caseEdition:caseLayout.edition?.id}:{}),...(finish&&finish!==p.rig.finishes.default?{finishes:{chassis:finish}}:{})},kit.items))}>
        <Fan size={23}/><span><strong>{$t(kit.label)}</strong><small>{msgText('atlas.previewTheIncluded')} {kit.items.length} {msgText('atlas.fansInTheBuilderEachCanBe')}</small></span><ChevronRight size={16}/>
       </a>)}
     <ReviewScope p={p}/>
     {((p.assembly&&!p.scene&&(!p.scripted||p.assembly.dies.length>0))||p.optics)&&<EvidenceCard key={p.id} p={p}/>}
     {p.scopeNote&&<div className="note"><Info/><p>{$t(p.scopeNote)}</p></div>}
     {!p.assembly&&<MaterialInsights {...{p,selected,setSelected,variants,select}}/>}
     {!!sheet.entries.length&&<div className="specLegend"><span className="requiredDot"/>{msgText('phrases.requiredField')}<span>—</span>{msgText('phrases.notProvided')}</div>}
     {specs.map(([title,rows],i)=><section className="specs" data-standard={i===0&&!!sheet.entries.length} key={i+title}>
       <h2>{[<Cpu/>,<Network/>,<PanelTop/>][i]}{shellLayout?.bare&&i===0?msgText('atlas.stockSpecifications')+' · ':''}{$t(title)}</h2>
       {rows.map(([field,value,part])=>{
        const required=i===0&&sheet.fields.find(f=>f.label===field)?.required
        const inside=<><span>{required&&<i className="requiredDot" title={msgText('phrases.requiredField')} aria-label={msgText('phrases.requiredField')}/>}{$t(field)}</span><strong>{$t(value)}</strong></>
        return Number.isInteger(part)&&p.parts?.[part]?.[0]?<button key={field+value} title={msgText('phrases.locate2', p.parts[part][0])} className={'row '+(selected===part?'on':'')} onClick={()=>{setSelected(selected===part?-1:part);if(innerWidth<881)document.querySelector('.workspace').scrollTo(0,0)}}>{$t(inside)}</button>:<div className="row" key={field+value}>{$t(inside)}</div>
       })}
     </section>)}
     <div className="note"><Info/><p>{$t(p.note)}</p></div>
    </>}
    {tab===1&&<section className="partlist">
     <div className="parthead">
      <h2><LocateFixed/>{msgText('atlas.locatePart')} <small>{layout?.count??p.parts.length}</small></h2>
      {(def||p.parts.length>10)&&<div className="input"><Search/><input type="search" aria-label={msgText('atlas.findAPartOrPin')} value={partQuery} placeholder={msgText('atlas.findAPartOrPin')} onChange={e=>setPartQuery(e.target.value)}/></div>}
     </div>
     {!matches.length&&<p className="note">{msgText('atlas.noMatchesTryUsbOrFan')}</p>}
     {matches.map(i=>{
       const [name,title,desc]=p.parts[i],hidden=visibility?.isHidden(i)
       const alias=(def||p.targets)&&title&&title!==name&&!name.includes(title)&&$t(title)!==$t(name)
       return <div className="partRow" data-hidden={hidden} key={i}>
        <button className={'partLocate'+(i===selected?' on':'')} aria-pressed={i===selected} title={hidden?msgText('atlas.showAndFocus'):undefined} onClick={()=>{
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
     <small>{msgText('atlas.checkTheManufacturerSManualForConnector')}</small>
    </section>}
    {tab===2&&<section className="sources">
      <h2><Database/>{msgText('atlas.specificationSource')}</h2>
      {p.release?.type==='photo-catalogue'&&<div className="atlas-proof"><strong>{msgText('atlas.photoReconstructionR')}{$t(p.release.revision)}</strong><p>{msgText('atlas.independentComparison')} {$t(p.release.references)} {msgText('atlas.referenceImagesAnd')} {$t(p.release.screens)} {msgText('atlas.hardwareViewsUsing')} {$t(p.release.models)} {msgText('atlas.sharedModels')}</p><p>{$t(p.scopeNote)}</p><p>{msgText('atlas.theShapeAndExplodedViewIllustrateThe')}</p></div>}
      <a href={p.url} target="_blank" rel="noopener noreferrer">{$t(p.sourceLabel||p.brand+' 官方规格')}<ExternalLink/></a>
      {!standalone&&p._bundle?.source&&<a href={p._bundle.source} download={p.id+'-sources.json'}>{msgText('atlas.downloadSourcesForThisVersion')}</a>}
      {!standalone&&<a href={brandSources} download="PartScope-品牌标识来源.md">{msgText('atlas.downloadBrandCredits')}</a>}
      <a href={standalone?"./THIRD_PARTY.txt":window.PS_ASSETS?.notice||'./NOTICE.txt'} download="PartScope-NOTICE.txt">{msgText('atlas.studioLightingAndOpenSourceLicenses')}</a>
      {p._bundle?.notice&&<a href={p._bundle.notice} download={p.id+'-NOTICE.txt'}>{msgText('atlas.componentAndPackageCredits')}</a>}
      {def?.references.map(([s,url])=><a key={s} href={url} target="_blank" rel="noreferrer">{$t(s)}<ExternalLink/></a>)}<p>{$t(p.note)}</p>
      <h2><Layers3/>{msgText('atlas.modelAndAnnotations')}</h2>
      {p.evidence?.map(([label,href,usage])=><React.Fragment key={href}><a href={href} target="_blank" rel="noreferrer">{$t(label)}<ExternalLink/></a>{usage&&<p>{$t(usage)}</p>}</React.Fragment>)}
      {def?.evidence?.map(([s,url])=><a key={s} href={url} target="_blank" rel="noreferrer">{$t(s)}<ExternalLink/></a>)}
      {(p.type===0||p.id==='gpu')&&<a href={p.id==='gig'?'https://c1.neweggimages.com/ProductImageCompressAll1280/13-145-514-02.jpg':p.url.replace('/us/','/').replace('spec/','')} target="_blank" rel="noreferrer">{msgText('atlas.productImage')} {$t(p.id==='gig'?'Newegg':p.brand)}<ExternalLink/></a>}
      {p.assembly?<><h2>{msgText('atlas.unverifiedDetails')}</h2>{p.assembly.missing.map(v=><p key={v.name}><strong>{$t(v.name)}</strong>　{$t(v.reason)}</p>)}</>:<p>{(p.type===0?msgText('atlas.regionsInProductPhotosAreMappedTo'):msgText('atlas.partsAreBasedOnPublishedDimensionsAnd'))}{(def?msgText('atlas.onboardPortsFollowManualLayoutsAndPinouts'):$t(''))}{msgText('atlas.theHardwareHasNotBeenMeasuredDirectly')}</p>}
      {p.assembly?<p>{(p.scripted||!p.assembly.hash?msgText('atlas.release'):msgText('atlas.assemblyFingerprint'))}　{$t((p.assembly.hash||p._bundle.version).slice(0,16))}</p>:review?<><h2><Microchip/>{msgText('atlas.aiAssistedExtraction')}</h2><p>{$t(review.retrieved.slice(0,10))} {msgText('atlas.collectedGpt63AstraExtracted')} {review.details.length} {msgText('atlas.itemsFromOfficialSpecificationsAndCheckedThem')}</p>
      {review.details.map(d=><details key={d.label}><summary>{$t(d.label)}</summary><p>{$t(d.value)}</p></details>)}
      <p>{msgText('atlas.snapshotFingerprint')}　{$t(review.sourceHash.slice(0,16))}</p></>:<p>{msgText('atlas.thisSampleHasNoLinkedMeasurementsOr')}</p>}
    </section>}
    </div>
    {children}
   </section>)
}
