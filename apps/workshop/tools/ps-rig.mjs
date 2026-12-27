#!/usr/bin/env node
// Offline, read-only release review. The dimensions and assembly rules are
// imported from the same code as the station; geometric checks use raw meshes.
import {dirname,resolve} from 'node:path'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {ModelStore} from '@partscope/store'
const modelStore=new ModelStore()
const products=modelStore.catalog().products
modelStore.close()
import {inventory,exampleFor} from '@partscope/fit/inventory'
import {sanitize,evaluate} from '@partscope/fit/selection'
import {plan,caseMatrices,powerDatum} from '@partscope/fit/placement'
import {fanSeat,parkedHardware} from '@partscope/fit/case-fit'
import {storageHidden} from '@partscope/fit/storage'
import {replacedFans} from '@partscope/fit/liquid'
import {args,run,readJSON,output,writeJSON} from './ps/common.mjs'
import {fixture,scanBoxes,scanMeshes,trayReview,nearestSurface} from './ps/fixture.mjs'
import {chassisFor} from './ps/chassis.mjs'
import {installedFrame,installedParts} from './ps/cooler-survey.mjs'
import {surveySide} from './ps/pair-clearance.mjs'
import {localAsset} from './ps/product-view.mjs'
const pub=fileURLToPath(new URL('../../web/public/',import.meta.url))
const summary=x=>x.map(({frame,part})=>frame+' / '+part)
run(async()=>{
 const [[file],opt]=args('config out','')
 if(!file||opt.help){console.log('node tools/ps-rig.mjs <product.json> [--config build.json] [--out inspection.json]');return}
 const dir=dirname(resolve(file)),p=readJSON(file)
 if(p.category!=='chassis')throw Error('需要机箱工位的 product.json')
 const {body:h,issues}=chassisFor(dir,p)
 if(!h)throw Error(issues.join('、'))
 const row={type:7,rig:existsSync(resolve(dir,'rig.json'))?readJSON(resolve(dir,'rig.json')):products.find(x=>x.id===p.id)?.rig,chassis:h,id:p.id,name:p.name,brand:p.brand,url:h.manual}
 const index=inventory([...products.filter(q=>q.id!==p.id),row])
 const source=opt.config?readJSON(opt.config):exampleFor(index,p.id)
 const config=sanitize({...source.configuration||source,chassis:p.id})
 const bytes=localAsset(dir,p.model)
 if(config.sideTest)row.sideChecks=await surveySide(h,bytes,p.components)
 const r=evaluate(index,config),bp=r.rows.board?.product,gp=r.rows.gpu?.product
 const assets={}
 if(bp?.viewerUrl)assets.board={p:bp,...JSON.parse(localAsset(pub,bp.viewerUrl))}
 else if(bp?.data)assets.board=bp
 if(r.fit.case.riser&&gp?.modelUrl)assets.gpu={p:gp}
 const supply=r.fit.case.riser&&!r.unplaced.has('psu')&&r.rows.psu?.product
 if(supply?.modelUrl)assets.psu={p:supply,...supply.viewerUrl?JSON.parse(localAsset(pub,supply.viewerUrl)):supply}
 const layout=plan(r,assets,config)
 const fit=r.fit.case
 const removed=[
   ...layout.riserParts,
   ...(fit.riser?[...parkedHardware(h,fit.powerMount,!!fit.psu&&!r.unplaced.has('psu')),
     ...storageHidden(r.fit),...replacedFans(h,r.fit,r.unplaced)]:[]),
   ...(fit.rear||fit.psu&&!r.unplaced.has('psu')?h.groups.looseCable:[]),
   ...(fit.removeSideBracket&&!r.unplaced.has('cooler')?h.groups.sideBracket:[])]
 const housing=installedFrame(await fixture(bytes,[0,0,0],removed),fit.rear,fit.riser?caseMatrices(fit,r.unplaced):undefined)
 const boxes={psu:fit.psu?.box,gpu:r.unplaced.has('gpu')?null:fit.gpu}
 for(const original of h.mounts.fans){
  const seat=fit.rear?.fans.find(s=>s.id===original.id)||original
  if(!removed.includes(seat.owner))boxes[seat.id]=fanSeat(seat,{diameter:seat.size,thickness:25}).box
 }
 for(const seat of fit.fans)boxes['chosen-'+seat.id]=seat.box
 if(fit.stack){
  boxes.sideRadiator=fit.stack.box
  boxes.sideBank=fit.stack.bank
 }
 for(const part of layout.dims.filter(q=>['cpu','cooler'].includes(q.id))){
  const a=part.center.toArray()
  boxes[part.id]={min:a.map((x,k)=>x-part.size[k]/2),max:a.map((x,k)=>x+part.size[k]/2)}
 }
 if(fit.coolerZones?.length&&!r.unplaced.has('cooler')){
  for(const [i,b] of fit.coolerZones.entries())boxes['cooler-'+b.id+'-'+i]={min:b.min,max:b.max}
 }
 const result={id:p.id,config,turnDegrees:90*(r.fit.coolerTurn||0),extension:r.fit.extension,missing:r.missing,unplaced:[...r.unplaced],layout:fit,parts:housing.length,
  cases:Object.keys(boxes).filter(k=>boxes[k]),outside:scanBoxes(housing,boxes),
  warnings:r.issues.filter(i=>['bad','check','warn'].includes(i.level)).map(i=>i.label),hidden:[...removed,...layout.hidden]}
 let board
 if(bp?.modelUrl&&layout.plan.board){
  const mount=layout.plan.board[0]
  if((!fit.riser&&mount.rot.w!==1)||mount.scale.toArray().some(v=>v!==1))throw Error('此版检查器需要原生比例和坐标的主板。')
  board=fit.riser?installedParts(await fixture(localAsset(pub,bp.modelUrl)),mount,null,layout.hidden):
    await fixture(localAsset(pub,bp.modelUrl),mount.center.toArray(),[...layout.hidden])
  result.board={id:bp.id,release:bp.modelUrl,bodies:board.length,
   frameContacts:scanMeshes(housing,board),trayClearances:trayReview(h,housing,board),envelopes:scanBoxes(board,boxes)}
 }else result.warnings.push('没有可落位的同版主板 GLB，尚未做板体相交检查')
 const card=layout.plan.gpu?.[0]
 if(fit.riser&&card&&gp?.modelUrl){
  // Use exactly the same tip and quaternion as the builder. Detached
  // radiators and their display hoses do not follow the GPU edge connector.
  const loop=fit.gpuLoop&&r.v.gpu.radiator
  const omit=[...loop?.parts||[],...loop?.hoses?.map(h=>h.mesh||h.id)||[]]
  const bodies=installedParts(await fixture(localAsset(pub,gp.modelUrl),[0,0,0],omit),card,card.datum.toArray())
  const other={...boxes}
  delete other.gpu
  const panels=new Set([...h.groups.open,...h.groups.back])
  let closest
  for(const panel of housing.filter(q=>panels.has(q.id)))for(const part of bodies){
   const witness=nearestSurface(panel,part,closest?.gap??30)
   if(witness&&(!closest||witness.gap<closest.gap))closest=witness
  }
  result.gpu={id:gp.id,release:gp.modelUrl,bodies:bodies.length,datum:card.datum.toArray(),
    at:card.center.toArray(),quaternion:card.rot.toArray(),panelWithin30mm:closest,
    frameContacts:scanMeshes(housing,bodies),boardContacts:board&&scanMeshes(board,bodies),envelopes:scanBoxes(bodies,other)}
  const loc=layout.plan.psu?.[0],center=loc&&powerDatum(r.v.psu,assets.psu.data)
  if(center){
   const psu=installedParts(await fixture(localAsset(pub,supply.modelUrl)),loc,center)
   result.gpu.supply={id:supply.id,release:supply.modelUrl,bodies:psu.length,contacts:scanMeshes(psu,bodies)}
  }
 }else if(fit.riser&&config.gpu)result.warnings.push('没有可落位的同版显卡 GLB，尚未做显卡实体相交检查')
 result.scope=(result.gpu?'机箱、主板及转接显卡使用原始三角面，侧板按 30 mm 内的最近表面检查。':'机箱及主板为发布或待复核原始三角面。')+
   (result.gpu?.supply?'显卡与电源另核对原始三角面。':'')+'其余为外廓测试。风扇位逐个测试，未选位不同时安装。接触及包络结果需区分装配接触、空腔和实际穿插。'
 if(opt.out)writeJSON(opt.out,result)
 output({id:p.id,config,unplaced:result.unplaced,case:result.outside,board:result.board&&{contacts:summary(result.board.frameContacts),boxes:result.board.envelopes},
  gpu:result.gpu&&{contacts:summary(result.gpu.frameContacts),board:summary(result.gpu.boardContacts||[]),
    psu:result.gpu.supply&&summary(result.gpu.supply.contacts),panel:result.gpu.panelWithin30mm},notes:result.warnings})
})
