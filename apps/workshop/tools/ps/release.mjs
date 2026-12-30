// The workbench publishes one immutable model package. No frontend files
// are written, and a preview never changes the active edition.
import {fixedSlots,slotDir} from '../../engine/skill-slots.mjs'
import {visualGate} from './visual-review.mjs'
import {inspectPCB} from './pcb-clearance.mjs'
import {routingGate} from './routing-guide.mjs'
import {resolve,join} from 'node:path'
import {existsSync,readFileSync} from 'node:fs'
import {ModelStore} from '@partscope/store'
import {publishDelivery,nextPatch} from '@partscope/publisher'
import {catalogArt} from '../../engine/stock/catalog-art.mjs'
import {root,safeId,uid,need} from '../../engine/util.mjs'
import {bindBrackets} from './brackets.mjs'
import {bindGpuSeats} from './gpu-seats.mjs'
import {readHeader} from '../../engine/glb.mjs'
import {packagePlates} from '../../engine/package-plates.mjs'
import {boardFit} from '../../engine/stock/board-fit.mjs'
import {projectProduct,missingCatalogFields} from './product-view.mjs'
import {presentation} from './presentation.mjs'
import {verifyLensAssets} from './lens-audit.mjs'
import {bindOptions} from './options.mjs'
import {markNotice,productMark} from './mark.mjs'
const siteRoot=resolve(root,'../web')
const json=x=>JSON.stringify(x)+'\n'
// Studio image bytes stay in the local library under a revision-specific key.
// Only explicitly cleared images and project drawings go into the public SPA.
export function lensStore(id,put,lib,ink){
 const sheet=uid('ink'),images=[]
 const save=(name,b,q)=>{
  if(q?.redistributable===true)return put(name+'.webp',b)
  if(lib||ink){
   const index=images.push(lib?.put(b))-1
   if(ink)ink[sheet+'-'+index]=put('private/ink/'+sheet+'-'+index+'.webp',b)
   return {localRef:{sheet,index}}
  }
 }
 const commit=()=>{if(lib&&images.length)lib.cache('ink/'+safeId(id)+'/'+sheet,{images})}
 return {save,commit}
}
export async function release(data,{site=siteRoot,lib,version,store}={}){
 const review=visualGate(data.dir,data.p,data.bytes,fixedSlots().some(s=>s.visualReview&&slotDir(s)===data.dir))
 if(review.length)throw Error('Visual review · '+review.join(' / '))
 const pcb=await inspectPCB(data.dir,data.p,data.bytes)
 if(pcb&&!pcb.ok)throw Error('PCB 安装孔禁区 · '+pcb.issues.join('、'))
 const own=!store
 store??=new ModelStore()
 try{
  const {p,bytes,result}=data
  need(result?.ok&&bytes?.length&&p?.id===result.id,'缺少本次模型的复核结果')
  const id=safeId(p.id)
  version??=nextPatch(store,id)
  const revision=store.revision
  const current=store.inventory().items.find(row=>row.id===id)
  const previous=current&&store.files(id)
  const guide=routingGate(data.dir,p,{existing:previous?.category==='chassis'})
  if(guide&&!guide.ok)throw Error('机箱走线指南 · '+guide.issues.join(' / '))
  const state=await publishDelivery(store,async out=>createEdition(data,{site,lib,store,version,previous,out}),true,revision)
  const manifest=store.files(id,state.version)
  const url='./models/'+id+'/'+state.version+'/'
  return {url:'http://127.0.0.1:5230/#'+id,version:state.version,previous:previous?.version,
   revision:state.revision,modelUrl:url+manifest.entries.geometry,viewerUrl:url+manifest.entries.viewer,
   package:'http://127.0.0.1:5230/#packages/'+id}
 }finally{if(own)store.close()}
}
async function createEdition({dir,p,bytes,meta,result,sockets},{site,lib,store,version,previous,out}){
 const id=p.id,files=new Map(),ink={}
 const put=(filename,data)=>{
  need(!files.has(filename),'交付包资源重名 '+filename)
  files.set(filename,data)
  return 'pkg:/'+filename
 }
 const read=(file)=>JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
 const delivery=resolve(dir,'distribution.json')
 const scope=existsSync(delivery)?read(delivery).scope:previous?.scope||'public'
 need(['public','local'].includes(scope)&&(!previous||previous.scope===scope),'分发范围无效或与已上架版本不符')
 const {save,commit}=lensStore(id,put,lib,ink)
 const {recipe,renderer,image}=await catalogArt(site,{id,category:p.category,model:bytes,hidden:p.views?.defaultHidden},result.warnings??=[])
 const cover=put('cover.webp',image)
 result.thumbnail={recipe,renderer}
 const modelUrl=put('product.glb',bytes),skill=presentation(p,bytes)
 if(sockets)skill.boardPoses=sockets
 const media=await packagePlates(dir,p,{materials:readHeader(bytes).desc.materials||[],
  include:(q,k)=>['proof','ink','installedInk','side'].includes(k)||q.source?.redistributable===true,
  put:(data,i)=>put('plate-'+i+'.webp',data)})
 if(media.plates.length)skill.packages=media.plates
 const assetId=uid('v')
 const model={id,hash:assetId,assetId,dimensions:p.dimensions,triangles:meta.triangles,components:p.components,skill}
 const full=await projectProduct({dir,p,model,modelUrl,cover,save,version})
 commit()
 const {scene,detail,study,data,power,profile,assembly,...entry}=full
 const old=key=>read(join(store.location(previous),previous.entries[key]))
 const path=resolve(dir,'rig.json')
 // Additional surveys are workstation inputs. The published rig exposes a single
 // working demo. Versioned geometry witnesses travel in product.coolerSurvey.
 const {surveyExamples,...rig}=existsSync(path)?read(path):previous?old('assembly'):{name:entry.name,info:{unavailable:true}}
 bindOptions(dir,rig,bytes)
 const info=rig.info
 if(p.category==='aic')bindBrackets(dir,info,data,bytes,put)
 // Generated shell coordinates use the GLB's centred drawing transform.
 if(p.category==='psu'&&!info.bodyCenter&&Array.isArray(p.centerShift)&&p.centerShift.length===3&&p.centerShift.every(Number.isFinite))info.bodyCenter=p.centerShift
 if(profile){
  const {boardContours}=await import('./routing-contours.mjs')
  data.routingContours=await boardContours(bytes,data)
  entry.boardFit=boardFit(data,profile,info)
  rig.info.mount=entry.boardFit
 }
 if(entry.chassis){
  rig.info={...entry.chassis,...(data.rotors?.length?{rotors:data.rotors}:{})}
  try{
   const {pairClearance,surveySide}=await import('./pair-clearance.mjs')
   entry.sideChecks=await surveySide(entry.chassis,bytes,p.components)
   entry.trayChecks=await pairClearance(entry.chassis,bytes,{store},result.warnings??=[])
   result.chassisPairs=Object.keys(entry.trayChecks)
  }catch(e){(result.warnings??=[]).push('托盘配合检查未运行。'+e.message)}
 }
 const missing=missingCatalogFields(entry,rig.info)
 need(!missing.length,'图鉴必填规格缺失 · '+missing.join('、'))
 const customMark=await productMark(dir,p,put)
 const previousMark=previous&&old('catalog').brandMark
 const notice=await markNotice(entry,site,!!customMark||!!previousMark?.src?.startsWith('pkg:/'))
 if(notice)result.warnings.unshift(notice)
 let fitBytes
 if(['board','ram','gpu','cpu','psu','chassis','cooler','fan','bay','aic','support','ssd'].includes(p.category)){
  try{
   const {buildFitAsset,removableOwners}=await import('../../engine/stock/fit-asset.mjs')
   const {asset,stats}=await buildFitAsset(bytes,p.category,profile||entry.chassis||(['cooler','fan','bay','aic','support','ram'].includes(p.category)?info:null),removableOwners(info),data)
   entry.fitUrl=put('fit.glb.gz',asset)
   fitBytes=asset
   result.fit=stats
  }catch(error){
   ;(result.warnings??=[]).push('装机台将使用原件 · '+error.message)
  }
 }
 if(p.category==='gpu')bindGpuSeats(dir,info,bytes,fitBytes)
 // A fastening kit below the board is separate from the cooler height.
 // Forward only the reviewed mating planes and the passive model, never
 // arbitrary filenames from an assembly instruction.
 const kitJson=resolve(dir,'mount-kit.json'), kitModel=resolve(dir,'mount-kit.glb')
 if(p.category==='cooler' && existsSync(kitJson) && existsSync(kitModel)) {
  const {socket,pitch,contact,board,back,bottom,parts,note}=read(kitJson)
  const bytes=readFileSync(kitModel)
  const ids=new Set(readHeader(bytes).desc.nodes.map(n=>n.extras?.partscopeId||n.name))
  if(!info.sockets.includes(socket)||![pitch,board,back,bottom].every(Number.isFinite)||
    !(pitch>0&&board>back&&back>bottom)||
    !Array.isArray(contact)||contact.length!==3||contact.some((x,i)=>!Number.isFinite(x)||Math.abs(x-info.contact[i])>.01)||
    !Object.keys(parts).length||Object.keys(parts).some(id=>!ids.has(id)))throw Error('装配扣具基准或分件与本体不符')
  entry.kitUrl=put('mount-kit.glb',bytes)
  info.backplate={socket,pitch,board,back,bottom,parts:Object.keys(parts),note}
 }
 if(p.category==='cooler'&&Array.isArray(info.mountTurns)&&rig.example?.board){
  const {coolerSurvey}=await import('./cooler-survey.mjs')
  const checked=await coolerSurvey(store,entry,rig,bytes)
  if(checked) {
   entry.coolerSurvey=checked
   result.coolerPairs=Object.keys(checked.runs)
   // A survey is valid for a specific board revision, orientation and socket plane.
   // Keep other host boards as independent witnesses, including failed assemblies.
   if(surveyExamples!=null){
    if(!Array.isArray(surveyExamples))throw Error('附加装配清单需要数组')
    const variants=[]
    for(const example of surveyExamples){
     if(!example?.board||!example.chassis||example.cooler!==entry.id)throw Error('附加装配清单缺少板、机箱或散热器不匹配')
     const match=await coolerSurvey(store,entry,{...rig,example},bytes)
     if(!match)throw Error('附加装配清单未生成交线数据 '+example.board)
     // Two fan heights on the same board have different contact surfaces.
     // Compare the surveyed pose, not a requested lift below the DIMM stop.
     const poseKey=s=>JSON.stringify(Object.entries(s.runs).map(([turn,r])=>[turn,r.fanLifts]))
     if([checked,...variants].some(s=>s.board===match.board&&s.chassis===match.chassis&&s.caseProfile===match.caseProfile&&poseKey(s)===poseKey(match)))
      throw Error('附加装配清单存在重复板箱及风扇高度组合 '+example.board)
     variants.push(match)
    }
    if(variants.length){
     checked.variants=variants
     result.coolerHosts=[checked,...variants].map(q=>({board:q.board,chassis:q.chassis,...(q.caseProfile?{caseProfile:q.caseProfile}:{}),turns:Object.keys(q.runs)}))
    }
   }
  }else (result.warnings??=[]).push('没有相应版本的板、CPU 或机箱，尚无装向实模交线数据。')
 }
 if(assembly){
  const {areas,...short}=assembly
  entry.assembly={...short,areas:areas.map(a=>({id:a.id,part:a.part}))}
 }
 if(profile)entry.profile={...Object.fromEntries(['id','engine','references','evidence','targets'].map(k=>[k,profile[k]])),parts:profile.parts.map(q=>({id:q.id}))}
 put('viewer.json',json({scene,detail,study,data,power,profile,assembly,chassis:entry.chassis}))
 if(Object.keys(ink).length)put('private/studio.json',json({ink}))
 for(const [name,b] of files)await out.add(name,b)
 if(study?.microscopy?.length){
  result.microscopy=await verifyLensAssets({id,folder:out.root,lib,study,ink})
  for(const item of result.microscopy.issues)(result.warnings??=[]).push('显微图 '+item.source+' · '+item.reason)
 }
 if(previous&&bytes.equals(readFileSync(join(store.location(previous),previous.entries.geometry)))){
  const prior=old('catalog')
  if(prior.modelReview)entry.modelReview=prior.modelReview
 }
 const {cover:_,modelUrl:__,fitUrl,trial,...product}=entry
 if(customMark)product.brandMark=customMark
 else if(previous){
  const mark=previousMark
  if(mark?.src?.startsWith('pkg:/')){
   const file=mark.src.slice(5)
   product.brandMark={...mark,src:await out.copy(file,join(store.location(previous),file))}
  }
 }
 const links=[entry.url,...(entry.evidence||[])].filter(Boolean)
 const sources={workflow:{kind:'station',parts:result.parts,at:new Date().toISOString()},links,notes:entry.note||'',revision:p.revision||p.sku||version,adapter:'workbench',
  review:{parts:result.parts,triangles:meta.triangles,materials:result.materials,grades:result.grades,thumbnail:result.thumbnail}}
 return {product,version,rig,sources,geometry:'product.glb',viewer:'viewer.json',cover:'cover.webp',
  fit:fitUrl?'fit.glb.gz':undefined,scope,order:previous?.order??10000,adapter:'workbench'}
}
