// Measurements are computed directly from oriented source pixels. No
// model dimensions, expected fit or homography are available to this code.
// The same routine serves both control points and independent check points.
import {z} from 'zod'
import sharp from 'sharp'
import {need,round} from '../../util.mjs'
export const feature=z.strictObject({
 kind:z.enum(['hole','tl','tr','bl','br','left','right','top','bottom']),
 box:z.array(z.number().int().min(0).max(60000)).length(4),
 surface:z.enum(['auto','alpha','dark','light']).optional(),
 radius:z.number().min(2).max(490).optional()
})
const median=a=>{
 const q=[...a].sort((a,b)=>a-b)
 return q[Math.floor(q.length/2)]
}
const avg=a=>a.reduce((s,n)=>s+n,0)/a.length
const rounded=q=>q.map(n=>round(n,4))
function raster(data,w,h,p){
 let transparency=false,opaque=false
 for(let i=3;i<data.length;i+=4){
  if(data[i]<45)transparency=true
  if(data[i]>202)opaque=true
 }
 const alpha=p.surface==='alpha'||((!p.surface||p.surface==='auto')&&transparency&&opaque)
 const values=new Float32Array(w*h)
 for(let i=0,k=0;k<values.length;++k,i+=4)values[k]=alpha?data[i+3]:
  ((data[i]*.2126+data[i+1]*.7152+data[i+2]*.0722)*data[i+3]/255)+255-data[i+3]
 function sample(x,y){
  x=Math.max(0,Math.min(w-1.00001,x-.5));y=Math.max(0,Math.min(h-1.00001,y-.5))
  const ix=Math.floor(x),iy=Math.floor(y),ixy=iy*w+ix
  const dx=x-ix,dy=y-iy
  return (1-dy)*(values[ixy]*(1-dx)+values[ixy+1]*dx)+dy*(values[ixy+w]*(1-dx)+values[ixy+w+1]*dx)
 }
 const dir=alpha||p.surface==='light'?1:p.surface==='dark'?-1:0
 // Subpixel peak location by a quadratic fit around a central difference.
 function peak(f,start,end,center,scale,sign){
  const grad=t=>{
   const v=f(t+.74)-f(t-.74)
   return dir?dir*sign*v:Math.abs(v)
  }
  let top=0,at=0
  for(let t=start;t<=end;t+=.5){
   const val=grad(t)/(1+1.48*((t-center)/scale)**2)
   if(val>top){at=t;top=val}
  }
  if(top<11)return null
  const A=grad(at-.5),B=grad(at),C=grad(at+.5),d=(A+C-2*B)
  return at+Math.min(.45,Math.max(-.45,Math.abs(d)<1e-5?0:.25*(A-C)/d))
 }
 return {sample,peak,signal:alpha?'alpha':'luminance'}
}
// Robust fit discards local silkscreen, highlights and trace clutter. A
// short arc or short line by itself is never a valid feature.
function robust(raw,solve,minimum,threshold){
 let rows=raw,fit
 for(let i=0;i<5;i++){
  need(rows.length>=minimum,'有效实测边缘不足，请裁紧真实特征或改选区域')
  fit=solve(rows)
  const deviations=rows.map(fit.distance)
  const limit=Math.max(.34,Math.min(i===4?threshold:Infinity,median(deviations)*2.8))
  if(deviations.every(e=>e<=limit))break
  rows=rows.filter((_,k)=>deviations[k]<=limit)
 }
 need(rows.length>=minimum,'实测点不足，拒绝外推')
 fit=solve(rows)
 const deviations=rows.map(fit.distance)
 const rms=Math.sqrt(avg(deviations.map(e=>e*e)))
 need(Number.isFinite(rms)&&rms<threshold,'局部曲线残差偏大，请检查是否选中真实特征')
 return {...fit,rms:round(rms),count:rows.length,maxPx:round(Math.max(...deviations)),rows}
}
function circleSolver(points){
 const x=avg(points.map(q=>q[0])),y=avg(points.map(q=>q[1]))
 let A=0,B=0,C=0,D=0,E=0
 for(const [u,v]of points){
  const a=u-x,b=v-y,r2=a*a+b*b
  A+=a*a;B+=a*b;C+=b*b;D+=a*r2;E+=b*r2
 }
 const den=2*(A*C-B*B)
 need(den>1e-7,'孔边缘共线')
 const cx=x+(C*D-B*E)/den,cy=y+(A*E-B*D)/den
 const length=([u,v])=>Math.hypot(u-cx,v-cy)
 const radius=avg(points.map(length))
 return {cx,cy,radius,distance:q=>Math.abs(length(q)-radius)}
}
function hole(p,w,h,optic){
 const {sample,peak}=optic
 let cx=w/2,cy=h/2,r=p.radius||Math.min(w,h)*.27,fit
 need(r<Math.min(w,h)*.49,'估计孔径超出框，radius 是图像像素半径')
 for(let pass=0;pass<3;pass++){
  const points=[],tolerance=pass===0?.65:.25
  for(let k=0;k<80;k++){
   const a=k*Math.PI/40,u=Math.cos(a),v=Math.sin(a)
   const f=t=>sample(cx+t*u,cy+t*v)
   const found=peak(f,Math.max(.84,r*(1-tolerance)),r*(1+tolerance),r,r*tolerance,-1)
   if(found!=null)points.push([cx+u*found,cy+v*found,Math.floor(k/8)])
  }
  fit=robust(points,circleSolver,41,Math.max(.64,Math.min(pass===0?3:1.47,r*.095)))
  need(new Set(fit.rows.map(p=>p[2])).size>=8,'可见圆弧不足，未形成可验证的孔心')
  cx=fit.cx;cy=fit.cy;r=fit.radius
  need(r>=1.85&&Math.min(cx,cy,w-cx,h-cy)>r+.15,'孔外缘不完整或近似区域偏离')
 }
 return {center:[cx,cy],radius:round(r),rms:fit.rms,maxPx:fit.maxPx,count:fit.count}
}
function lineSolver(points){
 const x=avg(points.map(q=>q[0])),y=avg(points.map(q=>q[1]))
 let xx=0,xy=0
 for(const [u,v]of points){xx+=(u-x)**2;xy+=(u-x)*(v-y)}
 need(xx>.01,'边缘取样跨度不足')
 const a=xy/xx,b=y-a*x
 return {a,b,distance:([u,v])=>Math.abs(a*u+b-v)/Math.hypot(a,1)}
}
function line(p,w,h,optic,vertical,corner){
 const {sample,peak}=optic,across=vertical?w:h,along=vertical?h:w
 const outside=vertical?['tl','bl','left'].includes(p.kind):['tl','tr','top'].includes(p.kind)
 const low=vertical?['tl','tr'].includes(p.kind):['tl','bl'].includes(p.kind)
 const points=[]
 for(let k=0;k<56;k++){
  const t=k/55,s=along*(corner?(low?.639:.028)+t*.335:.054+.892*t)
  const v=peak(q=>vertical?sample(q,s):sample(s,q),across*.12,across*.88,across*.5,across*.36,outside?1:-1)
  if(v!=null)points.push([s,v])
 }
 const fit=robust(points,lineSolver,28,.98)
 need(Math.abs(fit.a)<.65,'边缘倾斜过大，需另选可读视角')
 return fit
}
function position(p,data){
 const [x,y,w,h]=p.box,optic=raster(data,w,h,p)
 let row
 if(p.kind==='hole')row=hole(p,w,h,optic)
 else if(p.kind.length===2){
  const v=line(p,w,h,optic,true,true),u=line(p,w,h,optic,false,true)
  const cx=(v.b+v.a*u.b)/(1-v.a*u.a)
  row={center:[cx,u.a*cx+u.b],rms:Math.max(v.rms,u.rms),maxPx:Math.max(v.maxPx,u.maxPx),count:v.count+u.count,
   support:[v.count,u.count],slopes:rounded([v.a,u.a])}
 }else{
  const vertical=['left','right'].includes(p.kind),f=line(p,w,h,optic,vertical,false)
  const center=vertical?[f.b+f.a*h/2,h/2]:[w/2,f.b+f.a*w/2]
  row={center,rms:f.rms,maxPx:f.maxPx,count:f.count,slope:round(f.a)}
 }
 const {center:[u,v],...metrics}=row
 need(u>0&&v>0&&u<w&&v<h,'局部位置不在测量框内')
 return {ok:true,kind:p.kind,box:p.box,signal:optic.signal,px:rounded([u+x,v+y]),...metrics}
}
export async function measureRegions(bytes,source,regions,signal){
 need(source.format==='image'&&!source.parent,'只可量取已归档产品原图，不使用手册页')
 need(regions.length>0&&regions.length<=24,'一次可量取 1 至 24 个区域')
 let area=0
 for(const {box:[x,y,w,h]}of regions){
  need(x>=0&&y>=0&&w>=14&&h>=14&&w<=1200&&h<=1200&&x+w<=source.width&&y+h<=source.height,'测量区域须在原图内，边长 14 至 1200 像素')
  area+=w*h
 }
 need(area<=8400000,'测量范围过大，请裁紧实物特征')
 const template=sharp(bytes,{failOn:'error',limitInputPixels:60000000}).autoOrient().toColourspace('srgb').ensureAlpha()
 const meta=await template.metadata()
 const turn=meta.orientation>=5&&meta.orientation<=8
 need(source.width===(turn?meta.height:meta.width)&&source.height===(turn?meta.width:meta.height),'原图朝向或宽高与档案不符')
 const results=[]
 // Decode once on common 4K/6K sources. For larger images use a bounded
 // crop per feature so peak working memory cannot grow with the batch.
 const full=source.width*source.height<=18000000&&regions.length>1?await template.clone().raw().toBuffer():null
 for(const p of regions){
  signal?.throwIfAborted()
  const [left,top,width,height]=p.box
  const data=full?Buffer.alloc(width*height*4):await template.clone().extract({left,top,width,height}).raw().toBuffer()
  if(full)for(let y=0;y<height;y++){
   const offset=((y+top)*source.width+left)*4
   full.copy(data,y*width*4,offset,offset+width*4)
  }
  try{results.push(position(p,data))}
  catch(e){results.push({ok:false,kind:p.kind,box:p.box,issue:e.message})}
 }
 return results
}
