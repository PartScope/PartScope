// Only fixed modules from the workshop installation are used. None of
// these paths are derived from the worker's files or product metadata.
import {checkCorridors} from '../../../pcb/corridors.mjs'
import {gaugeDimm} from '../../../pcb/dimm-slot.mjs'
import {ice,edition,memories,expansion,M2} from './datum.mjs'
import {readHeader} from '../../glb.mjs'
import {need,hash} from '../../util.mjs'
import {iceWindows,iceRemovals} from './ice-windows.mjs'
import {seatingFor,mounting} from '../../mounted.mjs'
import {detachable,measureCartridge,checkCovers,coverCanLift} from './mate.mjs'

const windows=[],drops={}
for(const [i,[x,y]]of edition.holes.entries()){
 for(const [name,r,low,high]of [['bore',1.741,-12,78],['post',3.077,-12,-edition.thick-.12],['tool',3.294,.131,78]]){
  const remove=name==='post'?['BACKPLATE']:name==='tool'?['IO_COVER','PCH_COVER','M2_COVER']:[]
  windows.push({id:'ATX'+(i+1)+'-'+name,x,y,r,min:[x-r,y-r,low],max:[x+r,y+r,high],remove})
 }
}
function slot(connector,id,min,max,remove=[]){windows.push({connector,id,min,max,remove})}
for(const {id,x,y}of memories)slot(id,id,[x-3.125,y-66.671,10.8],[x+3.125,y+66.671,68])
for(const {id,x,y,len}of expansion){
 slot(id,id,[x-2.2,y-5.999,10.83],[x+len+5.5,y+5.999,72])
 slot(id,id+'-bracket',[.1,y-3.701,14.425],[x+len+6,y+3.701,73])
}
for(const {id,x,y,sizes}of M2){
 const support=id+'_FIX'
 for(const k of sizes)slot(id,id+'-22'+k,[x+3.241,y-11,3.024],[x+k,y+11,45],['M2_COVER','PCH_COVER',support])
 drops[support]=.075
}
// Only upper covers can be removed to install a module. A backplate or
// other backing may never obstruct the threaded body or the standoff.
drops.IO_COVER=.125;drops.M2_COVER=4.09;drops.PCH_COVER=4.09
const fixtures={
 'tachyon-ice':{dimensions:ice,access:iceWindows,minimumNodes:90,limits:iceRemovals,
  slots:ice.dimms.map(([s,y])=>({id:'DDR5_'+s,x:134.49,y}))},
 'edition-20':{dimensions:edition,access:windows,minimumNodes:45,limits:drops,slots:memories}
}
export function panelGaugeVersion(id){
 const {dimensions:{ww,hh,dd,L,T,zShift},slots,limits,access,minimumNodes}=fixtures[id]
 const extra=seatingFor(id)?{fitted:seatingFor(id),detachable,test:'removable-card/1'}:{}
 return hash({method:'panel-physical/1',ww,hh,dd,L,T,zShift,slots,limits,access,minimumNodes,...extra})
}
export function checkStructure(doc,bytes){
 const f=need(fixtures[doc.id],'无此板型的实物回验量规')
 const {ww,hh,dd,L,T,holes}=f.dimensions
 const {identity:d,bom}=doc
 if(seatingFor(doc.id)){
  const fit=mounting(doc.id,bom.parts)
  need(fit?.pose==='mounted',fit?.reason||'默认装配必须提供完整的 DIMM.2 竖插扩展卡')
 }
 need(ww===d.width&&hh===d.height&&dd===d.depth,'实物包络与主库量规基准不符')
 const {desc:g}=readHeader(bytes)
 need(g.scenes?.length===1&&g.scenes[0].nodes.length===g.nodes.length&&new Set(g.scenes[0].nodes).size===g.nodes.length,'板卡验收要求单层静态实体')
 const owners=new Set(bom.parts.filter(p=>p.physical).map(p=>p.id))
 need(owners.size===g.nodes.length&&owners.has('PCB'),'每个可见实体须独立申报并进入检查')
 const nodes=new Set(g.scenes[0].nodes)
 for(const [i,n]of g.nodes.entries()){
  const id=n.extras?.partscopeId||n.name
  need(nodes.has(i)&&owners.delete(id)&&id===n.name&&!['constructor','__proto__','prototype'].includes(id),'节点与登记部件不符 '+id)
  need(!n.children?.length&&!n.matrix&&!n.rotation&&!n.scale&&n.translation?.length===3&&n.translation.every(Number.isFinite),'节点姿态须烘焙至实体坐标 '+id)
  const mesh=g.meshes[n.mesh]
  need(mesh?.primitives?.length,'缺少网格 '+id)
  for(const p of mesh.primitives){
   const a=g.accessors[p.attributes.POSITION],ix=g.accessors[p.indices]
   need(a?.type==='VEC3'&&a.componentType===5126&&a.min?.length===3&&a.max?.length===3&&
    ix?.type==='SCALAR'&&[5123,5125].includes(ix.componentType)&&!g.bufferViews[a.bufferView].byteStride&&!g.bufferViews[ix.bufferView].byteStride,'量规要求标准连续位置及三角索引 '+id)
  }
 }
 for(const [x,y]of holes){
  need(bom.zones.some(z=>z.kind==='bore'&&z.r>=1.74&&Math.hypot(z.x-L-x,z.y-T-y)<.06),'缺失或偏离 ATX 安装孔 '+x+', '+y)
 }
}
export function measurePanel(doc,bytes){
 checkStructure(doc,bytes)
 const {dimensions,slots,access,minimumNodes,limits}=fixtures[doc.id]
 const fitted=!!seatingFor(doc.id)
 const result=checkCorridors(bytes,{dimensions,access,minimumNodes,
  removed:(q,id,tri)=>fitted&&coverCanLift(q,id,tri)||q.remove?.includes(id)&&Object.hasOwn(limits,id)&&tri.every(t=>t[2]>limits[id])})
 const failures=result.report.filter(v=>Object.keys(v.hits).length)
 need(result.pass,'检出实体遮挡 '+failures.slice(0,7).map(q=>q.id+' × '+Object.keys(q.hits).join('/')).join('，'))
 const dimm=gaugeDimm(bytes,{dimensions,slots})
 const extra=fitted?{mount:measureCartridge(doc,bytes),covers:checkCovers(doc,bytes,result.report)}:{}
 return {version:panelGaugeVersion(doc.id),windows:result.report.length,...extra,
  mountingHoles:dimensions.holes.length,parts:result.parts,dimm,
  serviceSteps:result.report.filter(p=>Object.keys(p.removedForInstall).length).length,observation:hash(result.report)}
}
