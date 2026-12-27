// Pure functions shared by the browser editor, node validators and CLI.
export const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
export const signed=([x,y],[u,v],[s,t])=>(u-x)*(t-y)-(v-y)*(s-x)
export function project(H,p){
 const [x,y]=p,w=H[6]*x+H[7]*y+H[8]
 if(!Number.isFinite(w)||Math.abs(w)<1e-11)throw Error('基准点导致透视变换奇异')
 return [(H[0]*x+H[1]*y+H[2])/w,(H[3]*x+H[4]*y+H[5])/w]
}
export function invert([a,b,c,d,e,f,g,h,i]){
 const A=e*i-f*h,B=f*g-d*i,C=d*h-e*g
 const det=a*A+b*B+c*C
 if(Math.abs(det)<1e-17)throw Error('配准矩阵不可逆')
 return [A,c*h-b*i,b*f-c*e,B,a*i-c*g,c*d-a*f,C,b*g-a*h,a*e-b*d].map(u=>u/det)
}
function multiply(a,b){
 return Array.from({length:9},(_,i)=>{
  const r=3*Math.floor(i/3),c=i%3
  return a[r]*b[c]+a[r+1]*b[c+3]+a[r+2]*b[c+6]
 })
}
function normalize(pts){
 const n=pts.length,x=pts.reduce((s,p)=>s+p[0]/n,0),y=pts.reduce((s,p)=>s+p[1]/n,0)
 const radius=pts.reduce((s,p)=>s+dist(p,[x,y])/n,0)
 if(radius<1e-7)throw Error('基准点重合，请重新取点')
 const a=Math.SQRT2/radius
 return [a,0,-a*x,0,a,-a*y,0,0,1]
}
function solve(rows){
 // Normalized DLT with h33 fixed, partial pivot elimination.
 const q=Array.from({length:8},()=>new Float64Array(9))
 for(const row of rows)for(let i=0;i<8;i++)for(let j=0;j<=8;j++)q[i][j]+=row[i]*row[j]
 for(let i=0;i<8;i++){
  let p=i
  for(let j=i+1;j<8;j++)if(Math.abs(q[j][i])>Math.abs(q[p][i]))p=j
  if(Math.abs(q[p][i])<1e-9)throw Error('基准点共线或过于集中，请在不同角落选点')
  ;[q[i],q[p]]=[q[p],q[i]]
  const scale=q[i][i]
  for(let j=i;j<=8;j++)q[i][j]/=scale
  for(let j=0;j<8;j++)if(j!==i){
   const r=q[j][i]
   for(let k=i;k<=8;k++)q[j][k]-=q[i][k]*r
  }
 }
 return [...q.map(v=>v[8]),1]
}
export function calibrate(points,side='front',width=1,height=1){
 const ref=points.filter(a=>!a.check),checks=points.filter(a=>a.check)
 if(ref.length<4)throw Error('需要至少 4 个基准点')
 if(ref.length>80||checks.length>40)throw Error('请保留不超过 80 个基准点和 40 个检查点')
 for(const [i,p] of points.entries()){
  if(![...p.px,...p.mm].every(Number.isFinite))throw Error('第 '+(i+1)+' 点缺少有效坐标')
  if(points.slice(0,i).some(a=>dist(a.px,p.px)<.00001||dist(a.mm,p.mm)<.001))throw Error('检查点和基准点不能重复取同一个位置')
 }
 const P=normalize(ref.map(p=>p.px)),M=normalize(ref.map(p=>p.mm))
 const rows=[]
 for(const p of ref){
  const [x,y]=project(P,p.px),[u,v]=project(M,p.mm)
  rows.push([x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v])
 }
 const A=multiply(multiply(invert(M),solve(rows)),P)
 const H=A.map(x=>x/A[8])
 const inverse=invert(H)
 const corners=[[0,0],[width,0],[width,height],[0,height]].map(p=>project(inverse,p))
 const signs=corners.map((p,i)=>Math.sign(signed(p,corners[(i+1)%4],corners[(i+2)%4])))
 if(signs.some(n=>!n||n!==signs[0]))throw Error('映射出现翻折，请依次选取基准点')
 const mirrored=signs[0]<0
 const errors=points.map(p=>({mm:dist(project(H,p.px),p.mm),px:dist(project(inverse,p.mm),p.px),check:p.check}))
 if(![...H,...inverse,...errors.map(e=>e.mm)].every(Number.isFinite))throw Error('基准点不能确定平面')
 const rms=Math.sqrt(errors.filter(e=>!e.check).reduce((n,e)=>n+e.mm**2,0)/ref.length)
 const maxCheck=checks.length?Math.max(...errors.filter(e=>e.check).map(e=>e.mm)):null
 const span=['0','1'].map(i=>Math.max(...ref.map(p=>p.mm[i]))-Math.min(...ref.map(p=>p.mm[i])))
 return {H,inverse,corners,errors,rms,maxCheck,mirrored,expected:side==='back',coverage:Math.min(span[0]/width,span[1]/height)}
}
export function rectCorners({x,y,w,h,angle=0}){
 const a=angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
 return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[x+(u*w*c-v*h*s)/2,y+(u*w*s+v*h*c)/2])
}
export function bounds(points){
 let x=Infinity,y=Infinity,u=-Infinity,v=-Infinity
 for(const [a,b] of points){x=Math.min(a,x);u=Math.max(a,u);y=Math.min(b,y);v=Math.max(b,v)}
 return {x,y,w:u-x,h:v-y}
}
export function orientedBox(pts){
 const [a,b,c,d]=pts
 return {x:(a[0]+b[0]+c[0]+d[0])/4,y:(a[1]+b[1]+c[1]+d[1])/4,w:(dist(a,b)+dist(c,d))/2,h:(dist(b,c)+dist(d,a))/2,angle:Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI}
}
export function overlap(a,b,tolerance=0){
 const A=rectCorners(a),B=rectCorners(b)
 for(const box of [A,B])for(let i=0;i<2;i++){
  const u=box[i],v=box[i+1],len=dist(u,v)
  const dot=p=>((p[0]-u[0])*(v[0]-u[0])+(p[1]-u[1])*(v[1]-u[1]))/len
  const a=A.map(dot),b=B.map(dot)
  if(Math.min(Math.max(...a),Math.max(...b))-Math.max(Math.min(...a),Math.min(...b))<=tolerance)return false
 }
 return true
}
export function inCircle(rect,hole,tolerance=0){
 const a=rect.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
 const dx=hole.x-rect.x,dy=hole.y-rect.y
 return Math.hypot(Math.max(0,Math.abs(dx*c+dy*s)-rect.w/2),Math.max(0,Math.abs(-dx*s+dy*c)-rect.h/2))<hole.r-tolerance
}
