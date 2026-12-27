// Deterministic on-CPU orthographic proof. Geometry, normals, and linear PBR factors
// come from the same GLB the agent will install. No browser, internet or workstation paths.
import sharp from 'sharp'
import {Euler,Matrix4,Vector3,MathUtils} from 'three'
import {catalogPose} from './catalog-pose.mjs'
import {arrays} from './shape.mjs'
import {need} from '../util.mjs'
const norm=v=>{const d=Math.hypot(...v)||1;return v.map(n=>n/d)}
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const views={
 hero:[[.78,-.99,.82],[0,0,1]],top:[[0,0,1],[0,1,0]],bottom:[[0,0,-1],[0,1,0]],
 front:[[0,-1,0],[0,0,1]],side:[[1,0,0],[0,0,1]],rear:[[-.79,.88,-.84],[0,0,-1]],
 left:[[-1,0,0],[0,0,1]],north:[[0,1,0],[0,0,1]],inboard:[[-.75,-.35,.68],[0,0,1]]
}
const title={hero:'ISOMETRIC',top:'TOP  +Z',bottom:'UNDERSIDE  -Z',front:'FRONT  -Y',side:'SIDE  +X',rear:'REVERSE',
 left:'LEFT  -X',north:'TOP EDGE  +Y',inboard:'OBLIQUE  -X'}
function texel(v,length,wrap){
 if(wrap===33648)v=1-Math.abs((v-2*Math.floor(v/2))-1)
 else if(wrap!==33071)v-=Math.floor(v)
 return Math.max(0,Math.min(length-1,Math.floor(v*length)))
}
function draw(groups,mode,w,h,cutout=false,focus){
 const [eye,u]=Array.isArray(mode)?mode:views[mode],z=norm(eye),x=norm(cross(u,z)),y=norm(cross(x,z))
 const a=[Infinity,Infinity],b=[-Infinity,-Infinity]
 const projected=groups.map(g=>{
  const xy=new Float32Array(g.p.length)
  for(let i=0;i<xy.length;i+=3){
   const v=g.p.subarray(i,i+3)
   xy[i]=dot(x,v);xy[i+1]=dot(y,v);xy[i+2]=dot(z,v)
   for(let k=0;k<2;k++){a[k]=Math.min(a[k],xy[i+k]);b[k]=Math.max(b[k],xy[i+k])}
  }
  return xy
 })
 const scale=focus?w/focus.span:(Array.isArray(mode)?708/768:.853)*Math.min(w/(b[0]-a[0]),h/(b[1]-a[1]))
 need(Number.isFinite(scale),'无法投影空模型')
 const cx=w*.5-(focus?.x??(a[0]+b[0])*.5)*scale,cy=h*.5-(a[1]+b[1])*.5*scale
 const data=Buffer.alloc(w*h*3)
 for(let j=0;j<h;j++){
  const light=42-12*j/h
  for(let k=0;k<w;k++){
   const l=3*(w*j+k)
   data[l]=light;data[l+1]=light+3;data[l+2]=light+8
  }
 }
 const depth=new Float32Array(w*h).fill(-Infinity)
 for(let u=0;u<groups.length;u++){
  const {n,i:idx,style,paint}=groups[u],v=projected[u],map=paint?.map,uv=paint?.uv
  const [rgb,m,r]=style
  const shade=new Float32Array(n.length)
  for(let i=0;i<v.length;i+=3){
   v[i]=v[i]*scale+cx; v[i+1]=v[i+1]*scale+cy
   const normal=n.subarray(i,i+3)
   const X=dot(x,normal),Y=dot(y,normal),Z=dot(z,normal)
   const key=Math.max(0,-.41*X-.68*Y+.608*Z)
   const rim=Math.max(0,.88*X-.32*Y+.37*Z)
   const s=Math.pow(Math.max(0,-.24*X-.34*Y+.909*Z),Math.max(4,3/(r*r+.001)))
   const wrap=.38+key*.96+rim*.47+.11*(1-Y)
   for(let k=0;k<3;k++){
    const l=rgb[k]*wrap*(1-.35*m)+s*(.033*(1-m)+m*rgb[k])*.63+Math.pow(1-Math.abs(Z),3)*.042+.003
    shade[i+k]=Math.round(255*Math.pow(Math.max(0,l/(1+l*.62)),.45454))
   }
  }
  for(let i=0;i<idx.length;i+=3){
   const A=idx[i]*3,B=idx[i+1]*3,C=idx[i+2]*3
   const ax=v[A],ay=v[A+1],bx=v[B],by=v[B+1],cx=v[C],cy=v[C+1]
   const area=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
   if(Math.abs(area)<1e-8)continue
   const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),x1=Math.min(w-1,Math.floor(Math.max(ax,bx,cx)))
   const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy))),y1=Math.min(h-1,Math.floor(Math.max(ay,by,cy)))
   for(let j=y0;j<=y1;j++)for(let k=x0;k<=x1;k++){
    const f=((by-cy)*(k-cx)+(cx-bx)*(j-cy))/area
    const g=((cy-ay)*(k-cx)+(ax-cx)*(j-cy))/area
    const l=1-f-g
    if(f<-.000001||g<-.000001||l<-.000001)continue
    const d=f*v[A+2]+g*v[B+2]+l*v[C+2],o=j*w+k
    if(d<depth[o])continue
    let alpha=paint?.alpha??1,px=0
    if(map){
     const ma=idx[i]*2,mb=idx[i+1]*2,mc=idx[i+2]*2
     const tx=texel(f*uv[ma]+g*uv[mb]+l*uv[mc],map.width,paint.wrapX)
     const ty=texel(f*uv[ma+1]+g*uv[mb+1]+l*uv[mc+1],map.height,paint.wrapY)
     px=(ty*map.width+tx)*4
     if(paint.mode!=='OPAQUE')alpha*=map.data[px+3]/255
     if(alpha<paint.cut||alpha<.005)continue
     if(paint.mode==='MASK')alpha=1
    }
    depth[o]=d
    for(let c=0;c<3;c++){
     const val=(f*shade[A+c]+g*shade[B+c]+l*shade[C+c])*(map?map.data[px+c]/255:1)
     data[3*o+c]=Math.max(0,Math.min(255,val*alpha+data[3*o+c]*(1-alpha)))
    }
   }
  }
 }
 if(cutout){
  const rgba=Buffer.alloc(w*h*4)
  for(let i=0;i<w*h;i++)if(Number.isFinite(depth[i])){
   rgba[4*i]=data[3*i];rgba[4*i+1]=data[3*i+1];rgba[4*i+2]=data[3*i+2];rgba[4*i+3]=255
  }
  return rgba
 }
 return data
}
// A 20 µm contact layer projects to <0.1 px across the entire module.
// Keep the orthographic overview and render a second, equally scaled X/Y
// crop from the actual mesh. Locate the largest separation in the top
// array, independently of any expected pitch, count or notch dimension.
async function contactPanel(groups,mode,w,h){
 const intervals=[]
 let lo=Infinity,hi=-Infinity,axisLo=Infinity,axisHi=-Infinity
 for(const {p,i} of groups){
  for(let j=0;j<i.length;j+=3){
   const a=i[j]*3,b=i[j+1]*3,c=i[j+2]*3
   if(p[a+2]<=0||p[b+2]<=0||p[c+2]<=0)continue
   intervals.push([Math.min(p[a],p[b],p[c]),Math.max(p[a],p[b],p[c])])
  }
  for(let j=mode==='front'?2:1;j<p.length;j+=3){lo=Math.min(lo,p[j]);hi=Math.max(hi,p[j])}
  for(let j=0;j<p.length;j+=3){axisLo=Math.min(axisLo,p[j]);axisHi=Math.max(axisHi,p[j])}
 }
 const pads=[]
 for(const [l,r] of intervals.sort((a,b)=>a[0]-b[0])){
  const last=pads.at(-1)
  if(!last||last[1]+.0001<l)pads.push([l,r])
  else last[1]=Math.max(last[1],r)
 }
 if(![144,131].includes(pads.length)||!Number.isFinite(hi-lo)||hi<=lo)return
 const gaps=pads.slice(1).map((p,i)=>p[0]-pads[i][1]),split=gaps.indexOf(Math.max(...gaps))+1
 if(split<6||split>pads.length-4)return
 const top=mode==='top',l=pads[split-(top?3:5)][0],r=pads[split+(top?2:-1)][1]
 const W=w-32,H=h-138,strip=24,full=axisHi-axisLo
 const stagger=pads.length===131
 const center=(l+r)/2
 const wanted=Math.max((r-l)*(top?1.15:1.03),(hi-lo)*W/H*1.16)
 // End both sides in a measured pitch gap so a clipped contact cannot
 // look like a broken or narrower finger. The side crop uses one bank.
 const candidate=pads.slice(1).map((p,i)=>pads[i][1]+p[0]).filter(t=>t<=2*center-wanted)
 const span=candidate.length?2*center-candidate.at(-1):wanted
 const x=!top&&stagger?r+.42-span/2:center
 const scale=W/span,overview=.853*Math.min(W/full,strip/(hi-lo))
 // A loose SO-DIMM insert has no opaque PCB. Projecting both staggered
 // banks on top of one another makes the whole row look shorted. Isolate
 // the actual +Z bank for the planar panel only and say so in the label.
 const faceOnly=top&&stagger
 const renderGroups=faceOnly?groups.map(g=>{
  const indices=[]
  for(let j=0;j<g.i.length;j+=3){
   const a=g.i[j],b=g.i[j+1],c=g.i[j+2]
   if(g.p[a*3+2]>0&&g.p[b*3+2]>0&&g.p[c*3+2]>0)indices.push(a,b,c)
  }
  return {...g,i:indices}
 }):groups
 const crop=(width,height,ss,focus)=>sharp(draw(renderGroups,mode,width*ss,height*ss,false,focus),{
  raw:{width:width*ss,height:height*ss,channels:3}}).resize(width,height).png().toBuffer()
 const whole=await crop(W,strip,top?3:18)
 const detail=await crop(W,H,3,{x,span})
 const inset=w/2+(x-(axisHi+axisLo)/2-span/2)*overview
 const labels=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">'+
  '<path d="M16 21h6" stroke="#ffbf6a" stroke-width="3"/>'+
  '<rect x="'+inset+'" y="36" width="'+span*overview+'" height="28" fill="none" stroke="#ffbf6a"/>'+
  '<g font-family="Arial" fill="#e0e2e7" font-size="11" letter-spacing="1.2">'+
  '<text x="30" y="25" font-weight="bold">'+title[mode]+(faceOnly?'  /  ONE FACE':'')+'</text>'+
  '<text x="'+(w-16)+'" y="25" text-anchor="end">'+full.toFixed(2)+' mm</text>'+
  '<text x="16" y="92" font-weight="bold">'+(top?'KEY GAP':'CONTACT STACK')+'  /  '+(scale/overview).toFixed(1)+'×</text>'+
  '<text x="'+(w-16)+'" y="92" text-anchor="end">FOV '+span.toFixed(2)+' mm</text>'+
  '<text x="'+(w-16)+'" y="'+(h-11)+'" text-anchor="end">1 mm</text></g>'+
  '<path d="M'+(w-65-scale)+' '+(h-15)+'h'+scale+'" stroke="#ffbf6a" stroke-width="2"/></svg>')
 return sharp({create:{width:w,height:h,channels:3,background:'#20242b'}})
  .composite([{input:whole,left:16,top:38},{input:detail,left:16,top:102},{input:labels}]).png().toBuffer()
}
// The thumbnail is rendered from the checked assembly. No source photograph
// is copied to the station's asset folder.
export async function thumbnail(bytes,flip=false,category='ssd'){
 const groups=await arrays(bytes,{assembly:true})
 let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
 for(const {p}of groups)for(let i=0;i<p.length;i+=3){
  left=Math.min(left,p[i]);right=Math.max(right,p[i]);top=Math.min(top,p[i+1]);bottom=Math.max(bottom,p[i+1])
 }
 const {pitch,yaw,roll,rotate}=catalogPose(category,right-left,bottom-top,flip?180:0)
 const transform=new Matrix4().makeRotationFromEuler(new Euler(...[pitch,yaw,roll].map(MathUtils.degToRad),'ZYX'))
 transform.multiply(new Matrix4().makeRotationZ(MathUtils.degToRad(rotate))).invert()
 const axis=(x,y,z)=>new Vector3(x,y,z).transformDirection(transform).toArray()
 const width=1152,height=1152
 const pixels=draw(groups,[axis(0,0,1),axis(0,1,0)],width,height,true)
 return sharp(pixels,{raw:{width,height,channels:4}}).resize(768).webp({quality:94,alphaQuality:100}).toBuffer()
}
export async function renderSheet(bytes,mode='sheet',options={}){
 const groups=await arrays(bytes,options)
 need(groups.length,'该视角没有可用网格，请检查零件编号或补齐缺件')
 const list=mode==='sheet'?['hero','top','front','rear']:[mode]
 need(list.every(k=>Object.hasOwn(views,k)),'无效预览角度')
 const multi=list.length>1,w=multi?490:options.detail?1440:828,h=multi?312:options.detail?1000:546,size=2
 const inputs=[]
 for(const [i,k]of list.entries()){
  if(options.edgeDetail&&(k==='front'||k==='top')){
   const input=await contactPanel(groups,k,w,h)
   if(input){inputs.push({input,left:(w+2)*(i%2),top:(h+2)*Math.floor(i/2)});continue}
  }
  const data=draw(groups,k,w*size,h*size)
  const label=Buffer.from('<svg width="'+w+'" height="'+h+'" xmlns="http://www.w3.org/2000/svg"><path d="M16 21h6" stroke="#ffbf6a" stroke-width="3"/><text x="30" y="25" font-family="Arial" font-weight="bold" fill="#e0e2e7" font-size="11" letter-spacing="1.5">'+title[k]+'</text></svg>')
  const image=await sharp(data,{raw:{width:w*size,height:h*size,channels:3}}).resize(w,h).composite([{input:label}]).png().toBuffer()
  inputs.push({input:image,left:(w+2)*(i%2),top:(h+2)*Math.floor(i/2)})
 }
 return sharp({create:{width:multi?w*2+2:w,height:multi?h*2+2:h,channels:3,background:'#16191e'}}).composite(inputs).png().toBuffer()
}
