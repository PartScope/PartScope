// Proof for curved seams and undercuts which cannot be separated by a
// single family of parallel columns. A convex SAT test must separate EVERY
// cross-part triangle pair. In addition, each connected patch must have a
// path to the exterior of the other body. Disjoint surfaces alone would
// also accept a small component completely buried inside a larger one.
import {Vector3} from 'three'
import {outsideColumn} from './projection.mjs'
const eps=.00002
function gap(a,b){
 return a.X+eps<b.x||b.X+eps<a.x||a.Y+eps<b.y||b.Y+eps<a.y||a.Z+eps<b.z||b.Z+eps<a.z
}
function union(tris){
 let x=Infinity,y=x,z=x,X=-x,Y=X,Z=X
 for(const f of tris){
  x=Math.min(x,f.x);y=Math.min(y,f.y);z=Math.min(z,f.z)
  X=Math.max(X,f.X);Y=Math.max(Y,f.Y);Z=Math.max(Z,f.Z)
 }
 return {x,y,z,X,Y,Z}
}
function tree(tris){
 const node=union(tris)
 node.n=tris.length
 if(node.n<=9){node.faces=tris;return node}
 const w=node.X-node.x,h=node.Y-node.y,d=node.Z-node.z,axis=w>h&&w>d?'x':h>d?'y':'z',cap=axis.toUpperCase()
 const pivot=(node[axis]+node[cap])/2,lo=[],hi=[]
 for(const t of tris)(t[axis]+t[cap]<pivot*2?lo:hi).push(t)
 if(lo.length<node.n*.04||hi.length<node.n*.04){
  const n=node.n>>1
  tris.sort((a,b)=>a[axis]+a[cap]-b[axis]-b[cap])
  node.left=tree(tris.slice(0,n));node.right=tree(tris.slice(n))
 }else{
  node.left=tree(lo);node.right=tree(hi)
 }
 return node
}
const sub=(a,b)=>new Vector3().subVectors(a,b),cross=(a,b)=>new Vector3().crossVectors(a,b)
function shell(shape){
 if(shape.hierarchy)return shape.hierarchy
 const {position:p,index}=shape.primitive
 const verts=[],pool=new Map(),roots=[]
 function root(i){
  while(i!==roots[i])i=roots[i]=roots[roots[i]]
  return i
 }
 for(let i=shape.a;i<shape.b;i++){
  const v=new Vector3().fromArray(p,i*3).multiplyScalar(1e3)
  const key=v.x+'/'+v.y+'/'+v.z
  if(!pool.has(key))pool.set(key,verts.length)
  roots.push(pool.get(key));verts.push(v)
 }
 const faces=[]
 for(let i=shape.left;i<shape.right;i+=3){
  const v=index[i]-shape.a,w=index[i+1]-shape.a,u=index[i+2]-shape.a
  roots[root(v)]=root(u);roots[root(w)]=root(u)
  const a=verts[v],b=verts[w],c=verts[u],edges=[sub(a,b),sub(b,c),sub(c,a)]
  faces.push({a,b,c,edges,n:cross(edges[0],edges[1]),
   x:Math.min(a.x,b.x,c.x),X:Math.max(a.x,b.x,c.x),
   y:Math.min(a.y,b.y,c.y),Y:Math.max(a.y,b.y,c.y),
   z:Math.min(a.z,b.z,c.z),Z:Math.max(a.z,b.z,c.z)})
 }
 const patches=new Map()
 for(const j of pool.values()){
  const i=root(j)
  if(!patches.has(i))patches.set(i,[])
  patches.get(i).push(verts[j])
 }
 return shape.hierarchy={tree:tree(faces),groups:[...patches.values()]}
}
const axis=new Vector3()
function sat(u,v){
 function sep(n){
  const A=n.dot(u.a),B=n.dot(u.b),C=n.dot(u.c)
  const D=n.dot(v.a),E=n.dot(v.b),F=n.dot(v.c)
  const l=n.length()
  if(l<1e-13)return false
  return Math.max(A,B,C)+l*eps<Math.min(D,E,F)||Math.max(D,E,F)+l*eps<Math.min(A,B,C)
 }
 if(sep(u.n)||sep(v.n))return true
 for(const e of u.edges){
  if(sep(axis.crossVectors(u.n,e)))return true
  for(const f of v.edges)if(sep(axis.crossVectors(e,f)))return true
 }
 for(const f of v.edges)if(sep(axis.crossVectors(v.n,f)))return true
 return false
}
let witness=null
function apart(a,b){
 if(gap(a,b))return true
 if(a.faces&&b.faces){
  for(const u of a.faces)for(const v of b.faces)if(!gap(u,v)&&!sat(u,v)){
   if(process.env.PS_FIT_TRACE)witness=['faces',u,v].map(r=>r.x!=null?[r.x,r.y,r.z,r.X,r.Y,r.Z].map(n=>+n.toFixed(3)):r)
   return false
  }
  return true
 }
 return a.n>=b.n?apart(a.left,b)&&apart(a.right,b):apart(a,b.left)&&apart(a,b.right)
}
function exterior(group,b){
 if(group.some(p=>p.x<b.x-eps||p.x>b.X+eps||p.y<b.y-eps||p.y>b.Y+eps||p.z<b.z-eps||p.z>b.Z+eps))return true
 // Failed samples leave a review item. One proven clear ray from a
 // connected patch, combined with SAT above, certifies the whole patch.
 for(let i=0;i<group.length;i+=Math.ceil(group.length/18)){
  if(outsideColumn(b,group[i].toArray(),eps))return true
 }
 return false
}
export function surfacesApart(a,b){
 const x=shell(a),y=shell(b)
 witness=null
 const pass=apart(x.tree,y.tree)&&x.groups.every(q=>exterior(q,b))&&y.groups.every(q=>exterior(q,a))
 if(!pass&&process.env.PS_FIT_TRACE)console.log(a.tag,'<>',b.tag,JSON.stringify(witness||['buried']))
 return pass
}
