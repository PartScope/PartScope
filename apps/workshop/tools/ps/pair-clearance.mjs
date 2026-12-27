// Optional release enrichment. Compare a fresh housing with the actual
// current native-size boards. Results expire with either model revision.
import {ModelStore,readInstalled} from '@partscope/store'
import {boardFit} from '../../engine/stock/board-fit.mjs'
import {boardOrigin} from '@partscope/fit/case-fit'
import {boardFrame} from '@partscope/fit/placement'
import {Matrix4,Vector3} from 'three'
import {registeredCase} from '@partscope/fit/riser'
import {fixture,trayReview,scanBoxes,contactRegion} from './fixture.mjs'
import {sideStack,sideSamples} from '@partscope/fit/side-stack'


// The mesh is checked against the fin pack AND the end tanks at each
// supported frame depth. A witness region is the overlapping part bounds,
// not a claim that the whole marked region is solid.
export async function surveySide(h,bytes,components){
 const samples=sideSamples.flatMap(item=>[25,27,30].map(t=>sideStack(h,item,t)).filter(Boolean))
 if(!samples.length)return {}
 const parts=await fixture(bytes),labels=new Map(components.map(c=>[c.id,c.label||c.name||c.id]))
 const out={}
 for(const {key,box,bank} of samples){
  const hits=out[key]=[]
  for(const {name,hits:ids} of scanBoxes(parts,{radiator:box,fan:bank})){
   for(const id of ids){
    if(hits.some(x=>x.id===id))continue
    const part=parts.find(p=>p.id===id)
    const clip=contactRegion(part,name==='radiator'?box:bank)
    const flexible=components.find(q=>q.id===id)?.kind==='cable'
    hits.push({id,name:labels.get(id)||id,clip,flexible})
   }
  }
 }
 return out
}
export async function pairClearance(h,bytes,{store}={},warnings=[]){
 const own=!store
 store??=new ModelStore()
 try{return await assess(h,bytes,store,warnings)}
 finally{if(own)store.close()}
}
async function assess(h,bytes,store,warnings){
 const results={}
 if(!registeredCase(h)||!h.mounts.board.owner)return results
 const items=store.catalog().products
 let tray
 for(const p of items){
  const info=p.rig?.info
  if(p.type!==0||(!p.viewerUrl&&!p.data)||!p.modelUrl||!h.formats.includes(info?.shape))continue
  try{
   const view=p.viewerUrl?JSON.parse(readInstalled(p.viewerUrl,store.root)):p
   const board=info.mount||boardFit(view.data,view.profile,info)
   if(!board)continue
   // The scene origin is the centre of the source drawing, not necessarily
   // the PCB centre. Use the same rotated frame and bearing plane as plan().
   const frame=boardFrame(view,info)
   if(!frame.valid)continue
   const center=new Vector3(...boardOrigin(h,{mount:board})).add(new Vector3(frame.w/2,-frame.h/2,0))
   const offset=new Matrix4().compose(center.add(frame.origin),frame.q,frame.s)
   if(!offset.elements.every(Number.isFinite))continue
   tray??=await fixture(bytes)
   const bodies=await fixture(readInstalled(p.modelUrl,store.root),offset)
   const near=trayReview(h,tray,bodies)
   if(near.length)results[p.id]={source:'partscope:'+p.id+'@'+p._bundle.version,near}
  }catch(e){warnings.push('未能检查托盘与 '+p.name+' 的局部间隙。'+e.message)}
 }
 return results
}
