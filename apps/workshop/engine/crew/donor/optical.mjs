// The operator supplies approximate native pixels; local subpixel edge
// searches re-find the drilled circles, latch seats and notch. No auto-
// detection result is copied into the input for another order or photo.
import sharp from 'sharp'
import {need,round} from '../../util.mjs'
import {dist} from '../../../lib/spatial.js'
const avg=a=>a.reduce((s,n)=>s+n,0)/a.length
const range=(n,start=0,delta=1)=>Array.from({length:n},(_,i)=>start+i*delta)
const roundPx=p=>p.map(n=>round(n,3))
const quality=(a,n)=>[...a].sort((x,y)=>x-y)[Math.round((a.length-1)*n)]
function local(a,b){
 const dx=(b[0]-a[0])/129.85,dy=(b[1]-a[1])/129.85
 const scale=Math.hypot(dx,dy)
 return {scale,shift:(p,x,y)=>[p[0]+dx*x+dy*y,p[1]+dy*x-dx*y],
  point:(x,y)=>[a[0]+(x-1.75)*dx+(y-2.25)*dy,a[1]+(x-1.75)*dy-(y-2.25)*dx]}
}
function peak(seed,extent,score){
 seed=seed.map(Math.round)
 let best={score:-Infinity}
 for(let x=-extent;x<=extent;x++)for(let y=-extent;y<=extent;y++){
  const p=[seed[0]+x,seed[1]+y],s=score(p)
  if(s>best.score)best={px:p,score:s}
 }
 const initial=best.px
 for(let x=-4;x<=4;x++)for(let y=-4;y<=4;y++){
  const p=[initial[0]+x/4,initial[1]+y/4],s=score(p)
  if(s>best.score)best={px:p,score:s}
 }
 return {px:roundPx(best.px),contrast:round(best.score,2)}
}
export async function photograph(bytes,record,marks){
 const {width:w,height:h}=record
 const {data,info}=await sharp(bytes,{limitInputPixels:16000000,failOn:'error'}).toColourspace('srgb').removeAlpha().raw().toBuffer({resolveWithObject:true})
 need(info.width===w&&info.height===h&&info.channels===3,'配准图像像素基准已变')
 const Y=new Float32Array(w*h),G=new Float32Array(w*h)
 for(let j=0;j<w*h;j++){
  const r=data[j*3],g=data[j*3+1],b=data[j*3+2]
  Y[j]=(r+2*g+b)*.25
  G[j]=g+(r-b)*.5
 }
 const light=([x,y])=>{
  if(x<0||y<0||x>=w-1||y>=h-1)return 0
  const i=Math.floor(x),j=Math.floor(y),p=i+j*w,u=x-i,v=y-j
  return (1-v)*(Y[p]*(1-u)+Y[p+1]*u)+v*(Y[p+w]*(1-u)+Y[p+w+1]*u)
 }
 const colour=([x,y])=>x<0||y<0||x>=w-1||y>=h-1?0:G[Math.round(y)*w+Math.round(x)]
 const flat=record.role==='edge-only',basis=local(...marks.holes)
 const {scale,shift}=basis
 need(scale>=7&&scale<=20&&marks.holes[1][0]-marks.holes[0][0]>w*.7,'两端圆孔应从原图左到右输入，检查像素原点和显示倍率')
 for(const p of [...marks.upper,...marks.lower,...marks.holes,marks.key])need(p[0]>=0&&p[0]<w&&p[1]>=0&&p[1]<h,'实测点超出原片')
 const directions=range(36).map(v=>[Math.cos(v*Math.PI/18),Math.sin(v*Math.PI/18)])
 const holes=marks.holes.map((hole,j)=>{
  const obs=peak(hole,Math.ceil(.68*scale),p=>{
   const edges=directions.map(([x,y])=>{
    const at=r=>light(shift(p,x*r,y*r))
    return flat?at(.46)-at(.92):at(.798)-.5*at(.4)-.5*at(1.16)
   })
   return avg(edges.map(s=>Math.max(-65,Math.min(s,flat?150:55))))
  })
  need(obs.contrast>(flat?55:10)&&dist(obs.px,hole)<scale*.76,'未在金手指'+(j?'右':'左')+'端找到独立圆孔，请放大确认孔心')
  return obs
 })
 const frame=local(...holes.map(q=>q.px))
 const span=Math.ceil(.8*scale)
 const latch=(seed,j)=>{
  const obs=peak(seed,span,p=>{
   const at=(x,y)=>light(frame.shift(p,x*(j?1:-1),y))
   const terms=[]
   for(const x of [.8,.99,1.2,1.44,1.7])for(const sign of [-1,1]){
    const rim=y=>at(x,y*sign)
    terms.push(flat?rim(1.32)-rim(1.68):rim(1.5)-.5*rim(1.12)-.5*rim(1.9))
   }
   for(const y of [-.8,-.55,-.25,0,.25,.55,.8])
    terms.push(flat?at(.14,y)-at(-.14,y):at(0,y)-.5*at(.37,y)-.5*at(-.37,y))
   return avg(terms)
  })
  need(obs.contrast>(flat?70:10)&&dist(obs.px,seed)<scale*.94,'未核实卡扣让位处的凹槽内沿，请复查坐标 '+seed.join(','))
  return obs
 }
 const upper=marks.upper.map(latch),lower=marks.lower.map(latch)
 const {point}=frame
 // A through key may be dark on either a white or black bench. Locate
 // its two visible rims, not the background, and measure only the
 // horizontal datum here. The vertical crown may lie under the cover.
 const axis=point(0,1.58),next=point(1,1.58)
 const middle=(marks.key[0]-axis[0])/(next[0]-axis[0])
 const rim=x=>avg(range(13,1.17,.068).map(y=>light(point(x,y))))
 const search=range(91,Math.round(middle*50)/50-.9,.02).map(x=>({x,score:Math.min(rim(x-.75),rim(x+.75))-
  avg([rim(x-.35),rim(x),rim(x+.35)])})).sort((a,b)=>b.score-a.score)[0]
 const walls=[-1,1].map(s=>range(31,.60,.01).map(dx=>({x:search.x+dx*s,v:rim(search.x+dx*s)})).sort((a,b)=>b.v-a.v)[0].x)
 const key={px:roundPx(point(avg(walls),1.58)),contrast:round(search.score,2),walls:walls.map(x=>roundPx(point(x,1.58)))}
 need(key.contrast>12&&dist(key.px,marks.key)<scale*1.18,'未见独立的防呆槽两侧光学边缘，请在金手指高度中间量取槽中心')
 const series=range(5129,2.55,.025).map(x=>({x,c:avg(range(11,1.1,.1).map(y=>colour(point(x,y))))}))
 const values=series.map(s=>s.c),threshold=quality(values,.27)
 need(quality(values,.80)-quality(values,.1)>65,'原图触点与绝缘间隔对比度不足')
 const runs=[]
 let current
 for(const {x,c} of series){
  if(c<threshold){current=null;continue}
  if(!current){current={l:x,r:x};runs.push(current)}
  current.r=x
 }
 const pads=runs.filter(v=>v.r-v.l>.25).map(({l,r})=>{
  const x=.5*(l+r)
  let y=1.72
  // Find the leading edge travelling up the centre of each contact.
  // Do not continue into detached metallic covers higher on the module.
  while(y<3.45&&colour(point(x,y))>threshold*.75)y+=.025
  return {x:round(x,5),width:round(r-l+.025,4),px:roundPx(point(x,y-.0125))}
 })
 return {holes,upper,lower,key,pads,threshold:round(threshold,4),scale:round(frame.scale,4)}
}
