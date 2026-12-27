import {checkPassages} from './passages.mjs'
import {need} from '../util.mjs'
import {surfacesApart} from './surface.mjs'
import {projectedApart} from './projection.mjs'
import {method} from '../fit-record.mjs'
import {policy} from '../../rules/contract.mjs'

// Split by original instance and draw range, NOT by an inferred visual zone.
// Each source triangle belongs to exactly one sub-box and all coordinates
// are read back from the exported positions; these are conservative bounds.
export function subBounds(group){
 const list=[]
 for(const primitive of group.primitives){
  const {position:p,index,spans}=primitive
  let c=0
  for(const [a,b,left,right,tag] of spans){
   need(left===c&&b>a&&right>left&&right%3===0&&b*3<=p.length,'网格范围不连续')
   let x=Infinity,y=x,z=x,X=-x,Y=X,Z=X
   for(let v=a*3;v<b*3;v+=3){
    const xx=p[v]*1e3,yy=p[v+1]*1e3,zz=p[v+2]*1e3
    x=Math.min(x,xx);X=Math.max(X,xx)
    y=Math.min(y,yy);Y=Math.max(Y,yy)
    z=Math.min(z,zz);Z=Math.max(Z,zz)
   }
   for(;c<right;c++)need(index[c]>=a&&index[c]<b,'三角面跨越了实例边界')
   list.push({x,y,z,X,Y,Z,primitive,a,b,left,right,tag})
  }
  need(c===index.length&&c,'网格分段有缺失')
 }
 return list.sort((a,b)=>a.x-b.x)
}
export function hits(a,b,t){
 const pairs=[]
 for(const u of a)for(const v of b){
  if(v.x>=u.X-t)break
  if(u.x>=v.X-t||u.y>=v.Y-t||v.y>=u.Y-t||u.z>=v.Z-t||v.z>=u.Z-t)continue
  pairs.push([u,v])
 }
 return pairs
}
const bounds=(p,q,t)=>Math.abs(p.x-q.x)<(p.w+q.w)*.5-t&&Math.abs(p.y-q.y)<(p.h+q.h)*.5-t&&Math.abs(p.z-q.z)<(p.d+q.d)*.5-t
export function checkFit(model,bom,{detail}={}){
 const t=policy.maxCollisionMM
 const boxes=new Map(model.places.map(group=>[group.id,subBounds(group)]))
 const separated=[],intersections=[]
 let tests=0,candidates=0,projected=0,surfaces=0,checked=0
 for(let i=0;i<bom.parts.length;++i){
  const p=bom.parts[i]
  need(!p.angle,'已合批模型的旋转应烘焙到顶点')
  for(let j=i+1;j<bom.parts.length;++j){
   const q=bom.parts[j]
   if(!bounds(p,q,t))continue
   candidates++
   const a=boxes.get(p.id),b=boxes.get(q.id),contacts=hits(a,b,t).filter(([a,b])=>{
    checked++
    const apart=projectedApart(a,b,t)
    if(apart)projected++
    if(apart)return false
    if(surfacesApart(a,b)){surfaces++;return false}
    return true
   })
   tests+=a.length*b.length
   if(!contacts.length)separated.push([p.id,q.id])
   else{
    intersections.push([p.id,q.id,contacts.length])
    if(detail)detail(p,q,contacts)
   }
  }
 }
 const passages=checkPassages(model,bom,boxes)
 return {method,tolerance:t,passages,instances:[...boxes.values()].reduce((a,b)=>a+b.length,0),tests,checked,projected,surfaces,candidates,separated,intersections}
}
