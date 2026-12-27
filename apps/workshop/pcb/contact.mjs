// One factory instance per board. No project shares geometry, material atlases or stock placements.
import {writeFileSync} from 'node:fs'
import {placementChecks} from '../engine/assembly.mjs'
import {policy} from '../rules/contract.mjs'
export function solidReview(solids,dimensions){
 // Broad phase uses BOM boxes. Narrow phase examines actual emitted triangle surfaces in millimetres.
 // Each drawing primitive is its own solid. A hollow socket does not count as a solid block.
 // Decals have zero volume. Interference between different BOM components is checked before explosion.
 const {Part,unitMap,sub,dot,cross,add,mul}=solids
 const {holes,L,T,zShift}=dimensions
 const tol=.008,cut=1e-7,inf=Infinity
 function newbox(){return {lo:[inf,inf,inf],hi:[-inf,-inf,-inf]}}
 function grow(q,p,i=0){for(let k=0;k<3;k++){const n=p[i+k];if(n<q.lo[k])q.lo[k]=n;if(n>q.hi[k])q.hi[k]=n}}
 function touch(a,b,t=tol){
  for(let k=0;k<3;k++)if(a.hi[k]-b.lo[k]<t||b.hi[k]-a.lo[k]<t)return false
  return true
 }
 function tree(items){
  const q=newbox()
  for(const a of items){grow(q,a.lo);grow(q,a.hi)}
  if(items.length<=6){q.items=items;return q}
  const d=sub(q.hi,q.lo),i=d.indexOf(Math.max(...d)),n=items.length>>1
  items.sort((a,b)=>a.lo[i]+a.hi[i]-b.lo[i]-b.hi[i])
  q.a=tree(items.slice(0,n));q.b=tree(items.slice(n));return q
 }
 function scan(a,b,t,fn){
  if(!touch(a,b,t))return
  if(a.a){return scan(a.a,b,t,fn)||scan(a.b,b,t,fn)}
  if(b.a){return scan(a,b.a,t,fn)||scan(a,b.b,t,fn)}
  for(const x of a.items)for(const y of b.items)if(touch(x,y,t)&&fn(x,y))return true
 }
 function record(p){
  if(!p.drawn)p.drawn=[]
  const list=p.drawn
  return list
 }
 function listen(){
  if(Part.prototype.observed)return
  Part.prototype.observed=true
  for(const cmd of ['box','plate','turn','tube','graphic','stock']){
   const orig=Part.prototype[cmd]
   Part.prototype[cmd]=function(...args){
    const start=new Map(Array.from(this.faces.values()).map(f=>[f,f.idx.length]))
    const value=orig.apply(this,args)
    if(cmd==='graphic')return value
    const b=newbox(),span=[]
    for(const f of this.faces.values()){
     const first=start.get(f)||0,last=f.idx.length
     if(first===last)continue
     span.push({f,first,last})
     for(let j=first;j<last;j++)grow(b,f.pos,3*f.idx[j])
    }
    if(!span.length)return value
    record(this).push({...b,cmd,span,m:args[0],n:this.drawn.length})
    return value
   }
  }
 }
 function triangles(s){
  if(s.tris)return s.tris
  const out=[]
  for(const {f,first,last}of s.span){
   for(let j=first;j<last;j+=3){
    const p=[0,1,2].map(k=>{const i=f.idx[j+k]*3;return [f.pos[i],f.pos[i+1],f.pos[i+2]]})
    const box=newbox();p.forEach(v=>grow(box,v))
    const u=sub(p[1],p[0]),v=sub(p[2],p[0]),n=cross(u,v)
    if(dot(n,n)>1e-17)out.push({...box,p,u,v,n})
   }
  }
  s.tris=out
  return out
 }
 function ray(orig,dir,b){
  const N=dot(dir,b.n)
  if(Math.abs(N)<1e-11)return
  const r=sub(orig,b.p[0]),d=-dot(r,b.n)/N
  if(d<cut)return
  const c=cross(r,dir),u=-dot(c,b.v)/N,v=dot(c,b.u)/N
  if(u<-cut||v<-cut||u+v>1+cut)return
  return {d,u,v}
 }
 function edges(a,b){
  for(let j=0;j<3;j++){
   const p=a.p[j],q=a.p[(j+1)%3],dir=sub(q,p)
   const hit=ray(p,dir,b)
   if(hit&&hit.d<1-cut&&hit.u>cut&&hit.v>cut&&hit.u+hit.v<1-cut)return add(p,mul(dir,hit.d))
  }
 }
 function within(p,s){
  for(let i=0;i<3;i++)if(p[i]<s.lo[i]+tol||p[i]>s.hi[i]-tol)return false
  const dir=[.31917,.533241,.719707],hits=[]
  for(const tri of triangles(s)){
   const r=ray(p,dir,tri)
   if(r&&!hits.some(n=>Math.abs(n-r.d)<cut))hits.push(r.d)
  }
  return hits.length%2===1
 }
 function pointIn(a,b){
  // Representative surface vertices catch nested bodies which do not cross at their skins.
  const list=triangles(a)
  for(let j=0;j<list.length;j+=Math.max(1,Math.floor(list.length/21))){
   const p=list[j].p[0]
   if(within(p,b))return p
  }
 }
 function collision(a,b){
  for(let i=0;i<3;i++)if(Math.min(a.hi[i],b.hi[i])-Math.max(a.lo[i],b.lo[i])<tol)return
  if(!a.tree)a.tree=tree(triangles(a))
  if(!b.tree)b.tree=tree(triangles(b))
  let found
  scan(a.tree,b.tree,-cut,(x,y)=>found=edges(x,y)||edges(y,x))
  return found||pointIn(a,b)||pointIn(b,a)
 }
 function rep(a){return a.cmd+'('+a.m+')#'+a.n}
 function key(a,b){return [a,b].sort().join('/')}
 function solidTree(p){return p.tree||(p.tree=tree(record(p)))}
 function pair(p,q,limit=8){
  const hits=[]
  scan(solidTree(p),solidTree(q),tol,(a,b)=>{
   const pt=collision(a,b)
   if(!pt)return
   hits.push([rep(a),rep(b),pt.map(n=>+n.toFixed(3)),+Math.min(...a.lo.map((v,i)=>Math.min(a.hi[i],b.hi[i])-Math.max(v,b.lo[i]))).toFixed(3)])
   return hits.length>=limit
  })
  return hits
 }
 function holeTouches(p,[x,y],r=2.24){
  // Conservative XY test against triangles, including the projection of triangles straddling the bore.
  const inside=(X,Y)=>(X-x)**2+(Y-y)**2<r*r
  const report=[]
  for(const s of record(p)){
   if(s.lo[0]>x+r||s.hi[0]<x-r||s.lo[1]>y+r||s.hi[1]<y-r||s.lo[2]>5.3||s.hi[2]<-6.7)continue
   for(const t of triangles(s)){
    if(t.lo[2]>5.3||t.hi[2]<-6.7)continue
    let pos=0,neg=0,hit=false
    for(let i=0;i<3;i++){
     const [X,Y]=t.p[i],[U,V]=t.p[(i+1)%3],dx=U-X,dy=V-Y
     const h=dx*(y-Y)-dy*(x-X)
     if(h>cut)pos++;else if(h<-cut)neg++
     const u=Math.min(1,Math.max(0,((x-X)*dx+(y-Y)*dy)/(dx*dx+dy*dy||1)))
     if(inside(X+u*dx,Y+u*dy))hit=true
    }
    if(hit||pos===3||neg===3){report.push(rep(s));break}
   }
  }
  return report
 }
 function inspect(doc){
  const broad=placementChecks(doc,undefined,20000).errors
  if(broad.length===20000)throw Error('Unfinished broad phase review')
  const pairs=[],bore=[],others=[]
  for(const e of broad){
   const [a,b]=e.ids,p=unitMap.get(a)
   if(e.code==='collision'){
    const q=unitMap.get(b)
    pairs.push({key:key(a,b),a,b,hits:pair(p,q)})
   }else if(e.code==='keepout'&&b?.startsWith('ATX-')){
    const index=+b.split('-')[1]-1
    bore.push({a,b,index,hits:holeTouches(p,holes[index])})
   }else others.push(e)
  }
  const report={units:unitMap.size,primitives:Array.from(unitMap.values()).reduce((s,p)=>s+record(p).length,0),broadMM:policy.maxCollisionMM,narrowMM:tol,others,pairs,bore}
  writeFileSync('checks/contact.json',JSON.stringify(report,null,1))
  console.log('Mesh contact check',report.primitives,'solids,',pairs.length,'broad,',pairs.filter(v=>v.hits.length).length,'crossings,',bore.filter(v=>v.hits.length).length,'holes')
  return report
 }
 // Additional review within a multi-device BOM item. Include every real
 // passive and its solder fillets. Only the item's own joint is intentional.
 function reviewStock(){
  const conflicts=[]
  let count=0
  for(const p of unitMap.values()){
   const solids=record(p),all=solids.filter(a=>a.cmd==='stock'&&/^kicad\.[rc]-/.test(a.m))
   if(!all.length)continue
   count+=all.length
   for(const a of all)for(const b of solids){
    if(a===b||b.padFor===a.n||b.cmd==='stock'&&a.n>b.n||!touch(a,b))continue
    const pt=collision(a,b)
    if(pt)conflicts.push({owner:p.id,source:rep(a),target:rep(b),at:pt.map(x=>+x.toFixed(3))})
   }
  }
  const report={count,conflicts}
  writeFileSync('checks/stock-clearance.json',JSON.stringify(report,null,1))
  console.log('Intra-group fit:',count,'stock passives,',conflicts.length,'conflicts')
  return report
 }
 // Refit the moving triangle primitives at a sampled assembly pose. Keep
 // the immutable BVHs of the static parts and the original closed pose.
 function sweep(poses,moves,mapPoint){
  const tests=[]
  const moving=new Set(moves)
  const others=[...unitMap.values()].filter(p=>!moving.has(p.id)&&record(p).length)
  function pose(id,t){
   const drawn=record(unitMap.get(id)).map(src=>{
    const b=newbox(),span=[]
    for(const {f,first,last}of src.span){
     const pos=[],idx=[]
     for(let j=first;j<last;j++){
      const point=mapPoint(id,t,f.pos.slice(f.idx[j]*3,f.idx[j]*3+3))
      grow(b,point)
      idx.push(pos.length/3);pos.push(...point)
     }
     span.push({first:0,last:idx.length,f:{idx,pos}})
    }
    return {...b,cmd:src.cmd,span,m:src.m,n:src.n}
   })
   return {id,drawn}
  }
  for(const t of poses){
   const act=moves.map(id=>pose(id,t))
   for(const [j,p] of act.entries()){
    for(const q of [...others,...act.slice(0,j)]){
     if(!touch(solidTree(p),solidTree(q)))continue
     tests.push({t,p:p.id,q:q.id,hits:pair(p,q,2)})
    }
   }
  }
  return {samples:poses.length,checks:tests.length,collisions:tests.filter(r=>r.hits.length)}
 }
 return {listen,inspect,reviewStock,sweep}
}
