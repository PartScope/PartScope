// Conservative separation of concave solids and aperture assemblies.
// Clip their actual indexed triangles against rectangular columns. Within
// each column every point of the solid is between the surface extrema,
// including pairs where one object is entirely inside another. Never infer
// clearance from centre samples, winding order or lack of face crossings.
const dims=['x','y','z'],caps=['X','Y','Z'],margin=1e-7
const a=new Float64Array(36),b=new Float64Array(36)
function clip(p,n,q,axis,lower,sign){
 if(!n)return 0
 let count=0,j=n-3,r=(p[j+axis]-lower)*sign
 for(let i=0;i<n;i+=3){
  const s=(p[i+axis]-lower)*sign
  if(s<0!==r<0){
   const t=r/(r-s)
   q[count++]=p[j]+t*(p[i]-p[j])
   q[count++]=p[j+1]+t*(p[i+1]-p[j+1])
   q[count++]=p[j+2]+t*(p[i+2]-p[j+2])
  }
  if(s>=0){
   q[count++]=p[i];q[count++]=p[i+1];q[count++]=p[i+2]
  }
  r=s;j=i
 }
 return count
}
function extent(v,faces,u,w,h,x,y,X,Y){
 const {position:p,index}=v.primitive
 let low=Infinity,high=-Infinity
 const kept=[]
 const len=faces?faces.length:v.right-v.left
 x-=margin;y-=margin;X+=margin;Y+=margin
 for(let k=0;k<len;k+=faces?1:3){
  const i=faces?faces[k]:v.left+k
  const s=3*index[i],t=3*index[i+1],r=3*index[i+2]
  const x1=1e3*p[s+u],x2=1e3*p[t+u],x3=1e3*p[r+u]
  if(x1<x&&x2<x&&x3<x||x1>X&&x2>X&&x3>X)continue
  const y1=1e3*p[s+w],y2=1e3*p[t+w],y3=1e3*p[r+w]
  if(y1<y&&y2<y&&y3<y||y1>Y&&y2>Y&&y3>Y)continue
  a[0]=x1;a[3]=x2;a[6]=x3;a[1]=y1;a[4]=y2;a[7]=y3
  a[2]=1e3*p[s+h];a[5]=1e3*p[t+h];a[8]=1e3*p[r+h]
  let n=clip(a,9,b,0,x,1)
  n=clip(b,n,a,0,X,-1)
  n=clip(a,n,b,1,y,1)
  n=clip(b,n,a,1,Y,-1)
  if(!n)continue
  kept.push(i)
  for(let v=2;v<n;v+=3){
   low=Math.min(low,a[v]);high=Math.max(high,a[v])
  }
 }
 return {kept,low,high}
}
function axisSeparated(l,r,t,h){
 const u=(h+1)%3,w=(h+2)%3
 const x=Math.max(l[dims[u]],r[dims[u]]),y=Math.max(l[dims[w]],r[dims[w]])
 const X=Math.min(l[caps[u]],r[caps[u]]),Y=Math.min(l[caps[w]],r[caps[w]])
 // Budget limits only leave additional cases for review. There is no
 // tolerance inflation in the projected surface test.
 let cells=0
 function visit(x,y,X,Y,aa,bb,depth){
  if(++cells>6000)return false
  const p=extent(l,aa,u,w,h,x,y,X,Y)
  if(!p.kept.length)return true
  const q=extent(r,bb,u,w,h,x,y,X,Y)
  if(!q.kept.length||p.high<=q.low+t-margin||q.high<=p.low+t-margin)return true
  if(depth>=30||X-x<=.01&&Y-y<=.01)return false
  const m=(x+X)/2,n=(y+Y)/2
  return X-x>=Y-y
   ?visit(x,y,m,Y,p.kept,q.kept,depth+1)&&visit(m,y,X,Y,p.kept,q.kept,depth+1)
   :visit(x,y,X,n,p.kept,q.kept,depth+1)&&visit(x,n,X,Y,p.kept,q.kept,depth+1)
 }
 return visit(x,y,X,Y,null,null,0)
}
export function projectedApart(a,b,t){
 return concentric(a,b)||axisSeparated(a,b,t,2)||axisSeparated(a,b,t,1)||axisSeparated(a,b,t,0)
}

// An annular press fit needs a radial separating axis. A vertices-only
// minimum would overestimate a through bore; also inspect the closest point
// on every edge and guard against the centre being inside a projected face.
function radial(a,x,y){
 const {position:p,index}=a.primitive
 let min=Infinity,max=0
 function edge(u,v,s,t){
  const X=s-u,Y=t-v,w=Math.max(0,Math.min(1,-(X*u+Y*v)/(X*X+Y*Y||1)))
  return (u+X*w)**2+(v+Y*w)**2
 }
 for(let i=a.left;i<a.right;i+=3){
  const u=3*index[i],v=3*index[i+1],w=3*index[i+2]
  const X=p[u]*1e3-x,Y=p[u+1]*1e3-y,A=p[v]*1e3-x,B=p[v+1]*1e3-y,C=p[w]*1e3-x,D=p[w+1]*1e3-y
  max=Math.max(max,X*X+Y*Y,A*A+B*B,C*C+D*D)
  if(min>0){
   const ab=X*B-Y*A,bc=A*D-B*C,ca=C*Y-D*X
   if(ab>0&&bc>0&&ca>0||ab<0&&bc<0&&ca<0)min=0
   else min=Math.min(min,edge(X,Y,A,B),edge(A,B,C,D),edge(C,D,X,Y))
  }
 }
 return [Math.sqrt(min),Math.sqrt(max)]
}
function concentric(a,b){
 if(Math.abs(a.x+a.X-b.x-b.X)>.05||Math.abs(a.y+a.Y-b.y-b.Y)>.05)return false
 const x=(a.x+a.X)*.5,y=(a.y+a.Y)*.5
 const [lo,hi]=radial(a,x,y),[l,h]=radial(b,x,y)
 return lo>h+.00002||l>hi+.00002
}

export function outsideColumn(b,point,eps){
 for(const h of [2,1,0]){
  const u=(h+1)%3,w=(h+2)%3
  const p=point[u],q=point[w]
  const z=extent(b,null,u,w,h,p-eps,q-eps,p+eps,q+eps)
  if(z.low>point[h]+eps||z.high<point[h]-eps)return true
 }
 return false
}
