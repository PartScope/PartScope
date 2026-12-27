// The host computes the entire receipt after static replay. Neither a
// worker-side receipt nor a posted "pass" flag participates in this check.
import {need,sha,hash} from '../../util.mjs'
import {readHeader,assessModel,inspectModel} from '../../glb.mjs'
import {placementChecks} from '../../assembly.mjs'
import {verifyStock,stockProblems} from '../../stock/bindings.mjs'
import {profileIssue} from '../../profile.mjs'
import {requireCoverage} from '../coverage.mjs'
import {verifyStorage} from '../../library.mjs'
// Distribution checks stay independent of the two board workspaces.
// These pinned hashes also prevent an accidental fixture update from
// silently revalidating a previous receipt.
const versions={
 'edition-20':'4d505e525534f900fdf4e9f23334bd4d4eca87da577ff924c483485cd70a1ba5',
 'tachyon-ice':'b1d470cd08d0cb8d92dedfba7e788e21bd9466c1d8f7b6428faf400922d5f943'
}
const panelGaugeVersion=id=>need(Object.hasOwn(versions,id)&&versions[id],'未登记的主板量规')
const format='PartScope/panel-audit/1'
function basis(doc){
 return {id:doc.id,category:doc.category,variant:hash(doc.identity),source:hash(doc.sources),proof:doc.model.proof,
  facts:hash(doc.facts),position:hash(doc.align),board:hash(doc.board),parts:hash(doc.bom),
  omissions:hash([doc.exceptions,doc.dispositions||[],doc.zoneNote]),profile:hash(doc.profile),
  model:doc.model.hash,mesh:doc.model.data,summary:hash(doc.model.summary),
  stock:hash(doc.stock),witness:hash(doc.model.stock),method:panelGaugeVersion(doc.id)}
}
export function panelSeal(doc,measured,provenance){
 const payload={format,basis:basis(doc),provenance,measured}
 return {...payload,digest:hash(payload)}
}
function verify(lib,doc){
 const {digest,...payload}=need(doc.model?.panel,'没有板卡车间回验记录')
 need(payload.format===format&&hash(payload)===digest,'板卡回验记录不完整或版本不符')
 need(doc.category==='board'&&!doc.sandbox&&!doc.factory&&!doc.model.cell&&!doc.model.geometry,'板卡工单类型不一致')
 need(hash(basis(doc))===hash(payload.basis),'规格、配准、禁放范围、网格、姿态、库件或交互关联变化，须复验')
 need(payload.measured.version===panelGaugeVersion(doc.id)&&payload.provenance.proof===doc.model.proof&&doc.model.stock?.digest===doc.stock.digest&&doc.model.stock.instances===doc.stock.count&&doc.stock.count>0,'板卡版本或装配清单不匹配')
 need(payload.measured.parts===doc.bom.parts.filter(p=>p.physical).length&&payload.measured.mountingHoles===9&&payload.measured.windows>0&&payload.measured.dimm.every(r=>r.contacts===288),'板卡实物回验记录不完整')
 for(const h of [doc.model.hash,doc.model.data,doc.stock.placements,doc.profile.blob])need(lib.present(h),'已验静态文件缺失')
 return payload
}
export function panelDistributionIssues(lib,doc){
 try{verify(lib,doc);return []}catch(e){return [String(e.message||'板卡回验失效').slice(0,500)]}
}
export async function verifyPanelReceipt(lib,doc){
 try{
  const witness=verify(lib,doc),model=lib.get(doc.model.hash)
  need(sha(model)===doc.model.hash&&!verifyStorage(lib,doc).length,'原件或装配指纹变化')
  const issues=stockProblems(lib,doc)
  need(!issues.length,issues[0])
  const profile=profileIssue(lib,doc)
  need(!profile,profile)
  const board=doc.board.mode==='bound'?lib.board(doc.sources.find(p=>p.id===doc.board.source)):null
  const positions=placementChecks(doc,board)
  need(!positions.errors.length,positions.errors[0]?.message)
  readHeader(model)
  const actual=await inspectModel(model)
  requireCoverage(doc,actual)
  need(hash(lib.data(doc.model.data))===hash(actual),'网格复算与检入结果不符')
  const match=assessModel(doc,actual)
  need(!match.errors.length,match.errors[0]?.message)
  const stock=await verifyStock(lib,doc,model)
  need(hash(stock)===hash(doc.model.stock),'公共件几何样本或姿态不一致')
  const {measurePanel}=await import('./gauges.mjs')
  const measured=measurePanel(doc,model)
  if(measured.mount){
   const {checkMatingProfile}=await import('./mate.mjs')
   checkMatingProfile(doc.id,lib.data(doc.profile.blob))
  }
  // Check the actual inner skin against hardware on both faces. The
  // ordinary connector windows describe a different load case.
  const {requireShieldFit}=await import('./shield-fit.mjs')
  const shield=requireShieldFit(model,doc.bom,doc.identity)
  need(hash(measured)===hash(witness.measured),'装配与实物量规复算不一致')
  return {ok:true,issues:[],metrics:{...measured,...(shield?{shield}:{}),stock:stock.instances,triangles:actual.triangles,profile:doc.profile.blob,apertureChecks:positions.checks}}
 }catch(e){return {ok:false,issues:[String(e.message||'板卡实物回验失败').slice(0,650)],metrics:{}}}
}
