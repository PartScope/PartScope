import { $t, msgText } from '@partscope/i18n'
import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {ChevronLeft,ChevronRight,Columns2,FileImage,LocateFixed,ArrowLeftRight,X,PanelBottomClose,PanelBottomOpen,Link2} from 'lucide-react'
import {IconBtn,Button,Spinner} from './common'
import {Plane,useBitmap} from './Canvas'
import {docImage} from './api'
import {donorPhoto,faceName,focusBox,nearest,paintAnnotations} from './AnnotationMap'
import css from './AnnotationsGallery.css?inline'

export const GalleryStyle=()=> <style>{css}</style>
const categories={all:'全部',front:'正面',back:'背面',teardown:'拆解',detail:'局部',photo:'实拍',other:'其他',related:'有关联'}
export const basisName=mode=>({native:'原始标注',projection:'配准投影',measurement:'独立量测',reference:'仅供参考'})[mode]||'仅供参考'
export const viewName=s=>({front:'正面',back:'背面',side:'侧面',angle:'斜视',bare:'拆解',detail:'局部',drawing:'图纸',other:'其他'})[s?.view]||faceName(s?.side)
const imageURL=(doc,data,s,thumb=false)=>data.kind==='donor'?donorPhoto(data,s):
 docImage(doc.id,s)+(s.display?'?hash='+encodeURIComponent(s.display)+'&original='+encodeURIComponent(s.hash):'?v='+s.hash)+(thumb&&s.thumb?'&thumb=1':'')
const counter=n=>String(n).padStart(2,'0')
const progress=s=>s.photoLabel||({registered:'已配准',projection:'同片复投',measured:'已测',review:'待复核',recheck:'待重审',pending:'待测',deferred:'缺证待补'})[s.photoState]
const photoTitle=(s,mode)=>[s.label,basisName(mode),progress(s),s.recheckCount&&s.recheckCount+' 条待重审',s.viewNote].filter(Boolean).join(' · ')

export function compareCandidate(images,photo,active){
 const rest=images.filter(s=>s.id!==photo?.id)
 const score=s=>(active&&s.index.has(active.key)?100:0)+(s.index.size?15:0)+
  (s.side===photo?.side?8:0)+(s.mode==='measurement'?5:0)+(s.tags.includes('detail')?2:0)
 return rest.sort((a,b)=>score(b)-score(a))[0]
}
export function PhotoDeck({doc,data,images,photo,other,active,pick,compare}){
 const [filter,setFilter]=useState('all'),[capacity,items]=useState(4)
 const [showing,show]=useState(null),[collapsed,collapse]=useState(false)
 const [phase,setPhase]=useState('')
 const track=useRef(null)
 const key=active?.key
 const {options,pages,status}=useMemo(()=>{
  const status=new Map()
  for(const s of images)if(progress(s)){
   if(!status.has(s.photoState))status.set(s.photoState,{name:progress(s),items:[]})
   status.get(s.photoState).items.push(s)
  }
  const pictures=status.get(phase)?.items||images
  const pages={all:pictures}
  for(const group of Object.keys(categories)){
   if(group==='all')continue
   const set=pictures.filter(s=>group==='related'?key&&s.index.has(key):s.tags.includes(group))
   if(set.length)pages[group]=set
  }
  const options=Object.entries(pages).map(([k,a])=>({k,n:a.length}))
  return {options,pages,status}
 },[images,key,phase])
 const tag=pages[filter]?filter:'all'
 const set=pages[tag],index=set.indexOf(photo)
 const groupSize=Math.min(capacity,Math.max(1,set.length))
 const count=Math.ceil(set.length/groupSize),current=index<0?0:Math.floor(index/groupSize)
 const page=showing==null?current:Math.max(0,Math.min(showing,count-1))
 const slice=set.slice(page*groupSize,(page+1)*groupSize)
 useLayoutEffect(()=>{
  const el=track.current
  if(!el)return
  const size=()=>items(Math.max(2,Math.min(9,Math.floor((el.clientWidth+8)/(el.clientWidth<400?90:110)))))
  size()
  const ro=new ResizeObserver(size);ro.observe(el)
  return ()=>ro.disconnect()
 },[collapsed])
 useEffect(()=>{show(null)},[photo?.id,capacity])
 useEffect(()=>{
  if(index<0){setFilter('all');show(null)}
  if(phase&&photo?.photoState!==phase)setPhase('')
 },[photo?.id,photo?.photoState])
 function statusFilter(state){
  setPhase(state);show(null);setFilter('all')
  const list=status.get(state)?.items||images
  if(!list.includes(photo))pick(list.find(s=>key&&s.index.has(key))||list[0])
 }
 useEffect(()=>{if(!pages[filter])setFilter('all')},[pages,filter])
 function apply(k){
  setFilter(k);show(null)
  const list=pages[k]
  if(!list.includes(photo))pick(list.find(s=>key&&s.index.has(key))||list[0])
 }
 function step(dir){
  if(!set.length)return
  const next=(index+(index<0&&dir<0?1:0)+dir+set.length)%set.length
  pick(set[next]);show(null)
 }
 return <section className={'annDeck'+(collapsed?' shut':'')} aria-label={msgText('workshop.photoBrowsing')}>
  <header>
   <div className="annTags" role="group" aria-label={msgText('workshop.filterPhotos')}>
    {options.map(({k,n})=><button type="button" key={k} aria-pressed={k===tag} onClick={()=>apply(k)}>
     {k==='related'&&<Link2 size={12}/>}{$t(categories[k])} <span>{n}</span>
    </button>)}
   </div>
   <div className="annFilmSteps">
    {!!status.size&&<select className="annProgress" aria-label={msgText('workshop.filterByWorkshopProgress')} title={msgText('workshop.filterByWorkshopProgress')} value={phase} onChange={e=>statusFilter(e.target.value)}>
     <option value="">{msgText('workshop.allProgress')} {images.length}</option>
     {[...status].map(([k,{name,items}])=><option key={k} value={k}>{$t(name)} · {items.length}</option>)}
    </select>}
    <IconBtn label="上一张照片" icon={ChevronLeft} disabled={set.length<2} onClick={()=>step(-1)}/>
    <span aria-live="polite">{$t(counter(index+1))} / {$t(counter(set.length))}</span>
    <IconBtn label="下一张照片" icon={ChevronRight} disabled={set.length<2} onClick={()=>step(1)}/>
    <IconBtn label={collapsed?'展开缩略图':'收起缩略图'} icon={collapsed?PanelBottomOpen:PanelBottomClose} onClick={()=>collapse(v=>!v)}/>
   </div>
  </header>
  {!collapsed&&<div className="annFilm">
   {count>1&&<IconBtn label="上一组照片" icon={ChevronLeft} disabled={page===0} onClick={()=>show(page-1)}/>}
   <div ref={track} className="annTrack" style={{'--per':capacity}} role="group" aria-label={msgText('workshop.photoThumbnail')}>
    {slice.map(s=>{
     const selected=s===photo,comparison=s===other,hit=key&&s.index.has(key)
     const mode=(hit&&s.index.get(key)?.mode)||s.mode
     return <div key={s.id} className="annTile" data-sel={selected?'main':comparison?'compare':undefined}>
      <button type="button" className="annChoose" title={$t(photoTitle(s,mode))} data-progress={s.photoState}
       aria-label={msgText('workshop.viewPhoto2', s.label)} data-photo={s.id} aria-pressed={selected}
       onClick={()=>{pick(s);show(null)}}>
       <img loading="lazy" decoding="async" alt="" draggable="false" src={imageURL(doc,data,s,true)}/>
       <span><b>{$t(viewName(s))}</b>{s.index.size?<em>{$t(s.index.size)} {msgText('workshop.point')}</em>:<em>{$t(progress(s)||'参考')}</em>}</span>
       {(selected||comparison)&&<small>{selected?'A':'B'}</small>}
       {hit&&<i title={msgText('workshop.thereIsCurrentPartRecord')}><LocateFixed size={13}/></i>}
      </button>
      {!selected&&<IconBtn icon={comparison?X:Columns2} label={(comparison?'移除对照 ':'设为对照 ')+s.label}
       className="annPin" onClick={()=>compare(comparison?null:s)}/>}
     </div>
    })}
   </div>
   {count>1&&<IconBtn label="下一组照片" icon={ChevronRight} disabled={page===count-1} onClick={()=>show(page+1)}/>}
  </div>}
 </section>
}

export function PhotoStage({doc,data,photo,secondary=false,paired,rows,selection,pick,inspect,focus,hidden,other,swap,back,plane}){
 const url=imageURL(doc,data,photo)
 const {img,pending,error}=useBitmap(url)
 const mark=selection&&rows.find(r=>r.key===selection.key)
 const mode=mark?.mode||photo.mode
 const isRef=mode==='reference'
 const position=secondary?'B':'A'
 const currentSide=faceName(photo.side),pane=useRef()
 const hasImage=!!img&&img.naturalWidth===photo.width&&img.naturalHeight===photo.height
 useEffect(()=>{
  if(!hasImage||!mark||!focus||focus.id!==mark.key)return
  let token
  const frame=()=>{
   cancelAnimationFrame(token)
   token=requestAnimationFrame(()=>plane.current?.fit(focusBox(photo,mark),paired?16:24))
  }
  const ro=new ResizeObserver(frame)
  ro.observe(pane.current);frame()
  return ()=>{ro.disconnect();cancelAnimationFrame(token)}
 },[hasImage,img,focus,mark?.key,photo.id,paired,mark?.px[0],mark?.px[1]])
 return <div ref={pane} className={'annPane'+(paired?' annPaired':'')} data-pane={position} data-evidence={mode}>
  <Plane ref={plane} resetKey={photo.id} label={(paired?position+' ':'')+currentSide+' · '+basisName(mode)+'，滚轮缩放，拖动平移'}
   rect={{x:0,y:0,w:photo.width,h:photo.height}} pad={paired?26:38} mode="move"
   onTap={(point,scale,e)=>{if(hasImage&&!hidden&&!isRef)pick(nearest(rows,point,scale,e.pointerType==='touch'?18:10),{here:true})}}
   draw={(c,v)=>paintAnnotations(c,v,hasImage&&img,rows,mark,hidden||isRef)}>
   {pending&&<div className="annOverlay"><Spinner>{msgText('workshop.readOriginalPhoto')}</Spinner></div>}
   {(error||img&&!hasImage)&&<div className="annOverlay"><Button onClick={()=>inspect(photo)}>{msgText('workshop.verifyOriginalPhotoWithResolution')}</Button></div>}
   {hasImage&&<div className="annRibbon">
    <button type="button" onClick={()=>inspect(photo)} title={$t(photoTitle(photo,mode))}>
     {paired?<b>{$t(position)}</b>:<FileImage size={14}/>}<span>{$t(photo.label)}</span>
     <small>{$t(basisName(mode))}{$t(isRef&&progress(photo)?' · '+progress(photo):'')}</small>
    </button>
    {$t(secondary?<IconBtn icon={ArrowLeftRight} label="交换主图与对照图" onClick={swap}/>:other)}
   </div>}
   {hasImage&&!!mark&&!hidden&&<button className="annLocator" onClick={()=>pick(mark,{here:true})} title={msgText('workshop.positionSelectMarked')}><LocateFixed size={14}/>{mark.id}</button>}
   {hasImage&&!!selection&&!mark&&!hidden&&secondary&&<span className="annReturn annNoLocation">{msgText('workshop.referenceImageDoesNotLocateThisItem')}</span>}
   {hasImage&&!!selection&&!mark&&!hidden&&!secondary&&<button type="button" className="annReturn" onClick={back} title={msgText('workshop.returnTheOriginalImageWithThisItem')}>
    <LocateFixed size={14}/><span>{msgText('workshop.noCorrespondingPointInThisImage')}</span>{msgText('workshop.returnOriginalAnnotation')}</button>}
  </Plane>
 </div>
}
