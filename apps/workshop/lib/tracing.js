import {project} from './spatial.js'
export function traceAnchor(doc,audit){
 if(!doc?.model||doc.board.mode!=='bound')return null
 const s=doc.sources.find(q=>q.id===doc.board.source)
 if(!s?.board||s.quarantine||!doc.align[s.id])return null
 const bases=doc.bom.parts.filter(p=>p.physical&&p.kind==='base'&&Object.hasOwn(audit.mapped||{},p.id))
 if(bases.length!==1||audit.issues.some(e=>e.stage==='model'||e.stage==='board'||e.stage==='identity'||e.stage==='align'&&e.target===s.id||e.stage==='bom'&&e.ids?.includes(bases[0].id)))return null
 return {s,base:bases[0],H:doc.align[s.id].H}
}
export function surface(layer){
 if(/^(?:front|top|f\.cu)$/i.test(layer||''))return 'front'
 if(/^(?:back|bottom|bot|b\.cu)$/i.test(layer||''))return 'back'
 return 'projected'
}
export function buildTrace(b,anchor,name,doc){
 if(!b||!anchor||!name)return null
 const {base,H}=anchor,pads=[],lines=[],vias=[],levels=new Set()
 const components=new Map(doc.bom.parts.filter(p=>p.ref&&p.physical).map(p=>[p.ref,p.id]))
 const xy=(x,y,side)=>[...project(H,[x,y]),base.z+base.d*.5*(side==='back'?-1:1)]
 for(const p of b.parts){
  for(const pad of p.pins){
   if(!pad.net||pad.net!==name)continue
   const side=p.side==='front'||p.side==='back'?p.side:'projected'
   pads.push({ref:p.ref,num:pad.num,at:xy(pad.x,pad.y,side),side,fitted:components.get(p.ref),dnp:p.dnp})
  }
 }
 for(const r of b.routes){
  if(r.net!==name)continue
  const side=surface(r.layer)
  levels.add(r.layer||'未知层')
  // Only the X,Y polyline comes from the board. Z is drawn on a board face.
  lines.push({side,level:r.layer||'未知层',points:r.points.map(([x,y])=>xy(x,y,side))})
 }
 for(const v of b.vias)if(v.net===name)vias.push({front:xy(v.x,v.y,'front'),back:xy(v.x,v.y,'back')})
 if(!pads.length&&!lines.length)return null
 return {name,base:base.id,pads,lines,vias,layers:[...levels],refs:new Set(pads.map(x=>x.ref)).size,projection:lines.length>0}
}
