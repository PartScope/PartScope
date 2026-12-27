import {resolve} from 'node:path'
import {existsSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {library,output,readJSON,run} from './common.mjs'
import {uid,need,safeId} from '../../engine/util.mjs'
import {liveBytes,liveSnapshot} from '../../engine/live.mjs'
import {fixedSlots,slotDir} from '../../engine/skill-slots.mjs'
import {projectProduct,localAsset} from './product-view.mjs'
import {bindBrackets} from './brackets.mjs'
import {bindOptions} from './options.mjs'
import {markNotice,productMark} from './mark.mjs'
import {boardFit} from '../../engine/stock/board-fit.mjs'
import {registeredCase} from '@partscope/fit/riser'

export async function saveTrial(lib,{p,dir},snap){
 const {id,model,seq}=snap
 need(model?.skill&&p.id===id,'没有当前脚本模型')
 const base='/api/crew/'+safeId(id)+'/',sheet=uid('ink'),images=[]
 const save=(name,b)=>{
  const i=images.push(lib.put(b))-1
  return base+'ink?sheet='+sheet+'&image='+i
 }
 const coverPath='proof/hero.jpg'
 const cover=existsSync(resolve(dir,coverPath))?save('preview',await sharp(localAsset(dir,coverPath)).resize({width:720,withoutEnlargement:true}).webp({quality:88}).toBuffer()):undefined
 const result=await projectProduct({dir,p,model,modelUrl:'/api/live/'+id+'/frame?hash='+model.hash,cover,save,trial:true,version:seq})
 const mark=await productMark(dir,p,save)
 if(mark)result.brandMark=mark
 if(existsSync(resolve(dir,'rig.json')))result.rig=readJSON(resolve(dir,'rig.json'))
 if(result.rig)bindOptions(dir,result.rig,()=>liveBytes(lib,id,model.hash))
 if(p.category==='aic')bindBrackets(dir,result.rig?.info,result.data,liveBytes(lib,id,model.hash),save)
 if(result.profile&&result.data){
  // Trial boards must expose the same physical datums as a sealed package.
  const info=result.rig?.info
  if(info)info.mount=boardFit(result.data,result.profile,info)
  const {boardContours}=await import('./routing-contours.mjs')
  result.data.routingContours=await boardContours(liveBytes(lib,id,model.hash),result.data)
 }
 if(registeredCase(result.chassis)){
  try{
   const {pairClearance,surveySide}=await import('./pair-clearance.mjs')
   const bytes=liveBytes(lib,id,model.hash)
   result.sideChecks=await surveySide(result.chassis,bytes,p.components)
   result.trayChecks=await pairClearance(result.chassis,bytes)
  }catch(e){console.warn('机箱试装的局部配合检查未完成',e.message)}
 }
 const prefix='skill-trial/'+id+'/'
 lib.tx(()=>{
  const current=lib.cache('render/live/2/'+id)
  need(current?.job===snap.job&&current.seq===seq,'预览已换帧，将使用新帧交互配置')
  if(images.length)lib.cache('ink/'+id+'/'+sheet,{images})
  const rows=lib.db.prepare('SELECT key FROM cached WHERE instr(key,?)=1').all(prefix)
  const active=new Set((current.steps||[]).map(s=>prefix+s.seq))
  for(const {key} of rows)if(!active.has(key))lib.db.prepare('DELETE FROM cached WHERE key=?').run(key)
  lib.cache(prefix+seq,result)
 })
 return {frame:seq,parts:result.parts.length,study:result.optics?.dies?.length||result.assembly?.dies?.length||0,board:!!result.profile,markNotice:await markNotice(result,undefined,!!mark)}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await run(async()=>{
 const lib=library()
 try{
  for(const k of process.argv.slice(2)){
   const row=fixedSlots().find(q=>q.slot===+k)
   need(row,'工位编号无效')
   const dir=slotDir(row),p=readJSON(resolve(dir,'product.json'))
   const snap=liveSnapshot(lib,p.id,null,false)
   need(snap.model?.skill&&p.id===row.id&&snap.model.components.length===p.components.length,'当前工位与预览模型不匹配')
   const frame=lib.cache('render/live/2/'+row.id)
   need(frame.model.hash===snap.model.hash&&liveBytes(lib,row.id,snap.model.hash).equals(readFileSync(resolve(dir,p.model))),'当前模型已改变，请先将新版送到实时预览')
   output(await saveTrial(lib,{p,dir},snap))
  }
 }finally{lib.close()}
})
