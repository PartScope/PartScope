import {readHeader} from '../engine/glb.mjs'
// DDR5 288-contact socket for the production D5 UDIMM fixture.
// Origin on the board surface, long axis local X, +Z away from the PCB.
// The card is inserted along -Z. By default pin 1 is at negative X and
// the key centre is +1.425. 'reverse' rotates the key and both arrays.
// Latches are assigned to physical ends [-X,+X] after this choice.
// Housing and latch heights are visual estimates, not a specified MPN.
import {specification} from '../engine/production/dram/card.mjs'
const pair=[-1,1]
const profile=specification('d5-udimm')
const key=profile.key-profile.W/2,seat=5.1
const grid=Array.from({length:profile.banks[0]+profile.banks[1]},(_,i)=>i<profile.banks[0]?profile.first+i*profile.pitch-profile.W/2:profile.resume+(i-profile.banks[0])*profile.pitch-profile.W/2)
if(grid.length!==144||Math.abs(key-1.425)>1e-6||profile.banks.join('/')!=='75/69'||profile.pitch!==.85)throw Error('Check new DDR5 fixture drawing before manufacture')
// Opposing formed beams with convex wiping contacts. These are solids,
// including radial return edges and two end caps, not two-sided cards.
const path=[[1.677,1.645],[1.462,3.855],[1.146,5.28],[.726,6.171],[.652,6.362],[.635,6.57],[.659,6.742],[.754,6.92],[1.314,7.645],[1.499,8.464]]
function contact(f,x,s){
 const q=(u,v,i,r=0)=>[x+u,v*s+r*s,path[i][1]]
 const width=.149,wall=.073
 for(let j=1;j<path.length;j++){
  const a=j-1,b=j,u=path[a][0],v=path[b][0],h=path[b][1]-path[a][1],d=Math.hypot(v-u,h)
  const normal=[0,-s*h/d,(v-u)/d]
  const P=q(-width,u,a),Q=q(width,u,a),R=q(width,v,b),S=q(-width,v,b)
  const A=q(-width,u,a,wall),B=q(width,u,a,wall),C=q(width,v,b,wall),D=q(-width,v,b,wall)
  f.quad(P,Q,R,S,normal)
  f.quad(A,B,C,D,normal.map(v=>-v))
  f.quad(P,S,D,A,[-1,0,0]);f.quad(Q,R,C,B,[1,0,0])
  if(a===0)f.quad(P,Q,B,A,[0,0,-1])
  if(b===path.length-1)f.quad(S,R,C,D,[0,0,1])
 }
}
export function dimmFixture({rect,frame}){
 const spec=structuredClone(profile)
 function build(p,{reverse=false,latches=[true,true],color='white',steel=true}={}){
  if(!Array.isArray(latches)||latches.length!==2||latches.some(q=>typeof q!=='boolean'))throw Error('DDR5 latch pair')
  if(!['white','black'].includes(color))throw Error('DDR5 polymer colour')
  const body=color==='white'?'white':'nylon',trim=color==='white'?'ivory':'carbon'
  const sign=reverse?-1:1,length=spec.W+.92
  const contactFace=p.mesh('gold2')
  p.box(body,0,0,.107,length,6.21,3.12,.16)
  p.box('shadow',0,0,3.21,length-.34,3.78,.22)
  p.box('hard',0,0,3.425,length-.36,1.596,seat-3.425,.065)
  for(const s of pair){
   p.box(body,0,s*2.32,3.075,length,1.68,8.32,.095)
   if(steel){
    p.box('steel',0,s*3.152,.216,length,.244,10.43,.06)
    p.box('mirror',0,s*2.78,10.52,length,.98,.96,.098)
   }
   p.box(trim,0,s*1.77,9.807,length,.498,1.77,.069)
   for(const [i,a] of grid.entries()){
    const x=sign*a
    contact(contactFace,x,s)
    p.box('tin',x,s*3.176,.109,.443,.91,.237,.065)
    p.box('nickel',x,s*1.796,7.46,.281,.43,2.786,.056)
    p.box(body,x+sign*.424,s*1.22,5.232,.112,.93,6.234,.035)
    if(steel&&i%5===0)p.box('nickel',x,s*3.305,1.21,.436,.177,5.85,.049)
   }
  }
  p.box(body,sign*key,0,seat-.241,1.16,4.14,3.26,.134)
  for(const [i,s]of pair.entries()){
   const x=s*69.36,moving=latches[i]
   p.box(body,x,0,.094,4.778,6.64,11.423,.314)
   for(const t of pair)p.box(body,s*68.669,t*2.817,6.376,6.442,1.227,8.347,.193)
   if(moving)p.at(frame([x,3.644,7.913],[1,0,0],[0,0,1],[0,-1,0]),()=>p.cyl('nickel',0,0,0,.811,7.288,18,.074))
   p.plate(body,rect(s*69.521,0,5.341,5.242,.689,4),10.537,moving?5.41:5.661,.255)
   if(moving){
    p.plate(trim,rect(s*70.117,0,6.435,6.247,.492,4),15.731,1.21,.163)
    for(let j=0;j<5;j++)p.box(body,s*(67.561+j*1.195),0,16.916,.532,5.798,.351,.134)
   }
   // Tip sits in the lower side window, 8–11 mm above the seated edge.
   p.box(body,s*66.216,0,seat+8.619,2.487,2.548,1.711,.159)
  }
  return {count:grid.length*2,key:sign*key,seat,grid:grid.map(x=>sign*x),latches}
 }
 return {spec,key,grid:[...grid],seat,build}
}
export default dimmFixture

// Independent post-export gauge. Read actual indexed geometry in board
// coordinates, count each gold spring, and clip triangle faces against the
// DIMM seating volume. Nominal dimensions are transcribed independently
// from Advantech AQD-D5V32GN56-HB p.3 and Kingston KF584CU40RSK2-48 p.2.
export function gaugeDimm(bytes,{dimensions,slots}){
 const {ww,hh,zShift,L,T}=dimensions
 const {desc:g,bin}=readHeader(bytes)
 if(!Array.isArray(slots)||!slots.length)throw Error('Missing DDR5 fixture')
 function read(i){
  const a=g.accessors[i],v=g.bufferViews[a.bufferView]
  const type=({5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[a.componentType]
  if(!type||v.byteStride)throw Error('DDR5 fixture requires packed buffer')
  return new type(bytes.buffer,bytes.byteOffset+bin+(v.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1))
 }
 const clip=(poly,i,d,s)=>{
  const ps=[]
  for(let j=0;j<poly.length;j++){
   const a=poly[j],b=poly[(j+1)%poly.length],h=(a[i]-d)*s,H=(b[i]-d)*s
   if(h>=0)ps.push(a)
   if(h*H<0)ps.push(a.map((v,k)=>v+(b[k]-v)*h/(h-H)))
  }
  return ps
 }
 return slots.map(({id,x,y,z=0,angle=0,reverse=false})=>{
  const node=g.nodes.find(n=>(n.extras?.partscopeId||n.name)===id)
  if(!node||node.mesh===undefined||node.rotation||node.scale||node.matrix)throw Error('Missing DDR5 mesh '+id)
  const [tx,ty,tz]=node.translation,ca=Math.cos(angle),sa=Math.sin(angle)
  const point=(u,v,w)=>{
   const a=(tx+u)*1e3+ww/2-L-x,b=hh/2-T-(ty+v)*1e3-y
   return [a*ca+b*sa,b*ca-a*sa,(tz+w)*1e3-zShift-z]
  }
  const sign=reverse?-1:1,defect=t=>{throw Error(id+' · '+t)}
  const gold=new Map(),keyPoints=[]
  let count=0
  for(const prim of g.meshes[node.mesh].primitives){
   const raw=read(prim.attributes.POSITION),idx=read(prim.indices),mat=g.materials[prim.material].name
   const P=Array.from({length:raw.length/3},(_,i)=>point(raw[i*3],raw[i*3+1],raw[i*3+2]))
   for(let t=0;t<idx.length;t+=3){
    const tri=[P[idx[t]],P[idx[t+1]],P[idx[t+2]]]
    count++
    if(mat==='gold2'){
     const u=tri.reduce((n,p)=>n+p[0]*sign,0)/3,s=tri[0][1]>0?1:-1
     const n=u<2.55?Math.round((u+63.325)/.85):75+Math.round((u-5.525)/.85)
     const k=n+(s>0?144:0)
     if(n<0||n>=144||tri.some(p=>p[1]*s<.63))defect('触针越界')
     const x0=n<75?-63.325+n*.85:5.525+(n-75)*.85
     const body=gold.get(k)||{min:Infinity,max:-Infinity,inner:Infinity,tip:Infinity,tris:0}
     for(const [x,v,h]of tri){
      const d=x*sign-x0
      if(Math.abs(d)>.169)defect('第 '+(k+1)+' 触针偏移')
      body.min=Math.min(body.min,d);body.max=Math.max(body.max,d)
      if(Math.abs(v)<body.inner){body.inner=Math.abs(v);body.tip=h}
     }
     body.tris++
     gold.set(k,body)
    }
    if(tri.every(p=>p[2]<=5.11)||tri.every(p=>p[1]>.626)||tri.every(p=>p[1]<-.626))continue
    let q=clip(clip(clip(clip(clip(tri,2,5.113,1),1,.626,-1),1,-.626,1),0,66.657,-1),0,-66.657,1)
    if(!q.length)continue
    const K=1.425*sign
    if(q.every(p=>Math.abs(p[0]-K)<.73&&p[2]<8.25)){
     for(const p of q)keyPoints.push(p)
    }else if(!q.every(p=>Math.abs(p[0])>64.63&&p[2]>13.12&&p[2]<16.08))defect('座内干涉 '+mat+' '+q[0].map(v=>v.toFixed(3)).join(' / '))
   }
  }
  if(gold.size!==288)defect('触针总数 '+gold.size)
  for(const [k,v]of gold)if(v.tris<40||v.min>-.13||v.max<.13||Math.abs(v.inner-.635)>.004||v.tip<5.92||v.tip>7.63)defect('第 '+(k+1)+' 触针未触及金手指')
  if(!keyPoints.length)defect('缺防呆键')
  const a=Math.min(...keyPoints.map(p=>p[0])),b=Math.max(...keyPoints.map(p=>p[0]))
  if(Math.abs((a+b)/2-1.425*sign)>.019||b-a<1.07||b-a>1.31||Math.max(...keyPoints.map(p=>p[2]))<8)defect('防呆键位置')
  return {id,contacts:gold.size,pitch:.85,banks:reverse?[69,75]:[75,69],key:+((a+b)/2).toFixed(3),keyWidth:+(b-a).toFixed(3),touchMM:1.27,triangles:count}
 })
}
