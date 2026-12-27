import sharp from 'sharp'
import {Shape,Path} from 'three'
import {project} from '../../../lib/spatial.js'
import {io,readGLB} from '../../stock/shape.mjs'
import {need} from '../../util.mjs'
import {solids,packageBody} from '../solids.mjs'

// Inverse-project only exposed blue or green solder mask and the white silkscreen.
// Occupied footprints, photographed ports, bare metal and drill holes are
// specifically excluded. No front or rear case photo becomes a board face.
export async function finishMask(lib,ctx,owner,model,proofs,colour='blue'){
 const green=colour==='green'
 const [w,h]=model.size,x0=owner.x-w/2,y0=owner.y-h/2
 const {doc,scene}=await readGLB(model.bytes)
 const mesh=scene.listChildren()[0].getMesh()
 const width=Math.ceil(w*19),height=Math.ceil(h*19)
 for(const [i,key] of proofs.entries()){
  const side=i?'back':'front'
  const src=ctx.origin.get(key),fit=src&&ctx.align[src.id]
  need(fit?.side===side&&src.format==='image','缺少同面电路板影像')
  const {data,info}=await sharp(lib.get(src.hash)).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true})
  need(info.width===src.width&&info.height===src.height,'电路板影像尺寸发生变化')
  const {width:W,height:H,channels}=info,hide=new Uint8Array(W*H)
  for(const p of ctx.plan.parts.filter(t=>t.proof===key&&t.id!==owner.id)){
   const [x,y,w,h]=p.box
   for(let j=Math.max(0,Math.floor(y)-2);j<Math.min(H,y+h+2);j++)hide.fill(1,j*W+Math.max(0,Math.floor(x)-2),j*W+Math.min(W,Math.ceil(x+w)+2))
  }
  const out=Buffer.alloc(width*height*3),mr=Buffer.alloc(out.length)
  for(let j=0,k=0;j<height;j++)for(let i=0;i<width;i++,k+=3){
   const [x,y]=project(fit.inverse,[x0+(i+.5)*w/width,y0+(j+.5)*h/height])
   const q=Math.floor(y)*W+Math.floor(x),b=q*channels
   const r=data[b],g=data[b+1],a=data[b+2],ok=x>1&&x<W-1&&y>1&&y<H-1&&!hide[q]
   const substrate=ok&&(green?g-r>12&&g-a>1&&g>48&&g<173:a-r>70&&a-g>25)
   const white=ok&&r>185&&a>203&&g>195&&Math.abs(r-g)<26&&Math.abs(a-g)<36
   const ink=white?Math.min(1,(r-185)/42):0
   const lift=substrate?Math.max(-29,Math.min(18,(g-104)*.65)):0
   if(green){
    out[k]=60+ink*147+lift;out[k+1]=86+ink*129+lift;out[k+2]=74+ink*118+lift
   }else{
    out[k]=22+ink*166+lift*.28;out[k+1]=92+ink*108+lift;out[k+2]=143+ink*73+lift
   }
   mr[k]=255;mr[k+1]=87+ink*47;mr[k+2]=45-ink*27
  }
  const p=need(mesh.listPrimitives().find(t=>t.getMaterial().getName()==='mask-'+side),'缺少阻焊面')
  const a=p.getAttribute('POSITION').getArray(),uv=new Float32Array(a.length/3*2)
  for(let j=0;j<a.length/3;j++){
   uv[j*2]=a[j*3]*1000/w+.5
   uv[j*2+1]=.5-a[j*3+1]*1000/h
  }
  p.setAttribute('TEXCOORD_0',doc.createAccessor().setBuffer(doc.getRoot().listBuffers()[0]).setType('VEC2').setArray(uv))
  const map=async (name,data)=>doc.createTexture(name).setMimeType('image/png').setImage(
   await sharp(data,{raw:{width,height,channels:3}}).png({palette:true,colours:144}).toBuffer())
  p.getMaterial().setBaseColorFactor([1,1,1,1]).setBaseColorTexture(await map(side+' resist',out))
   .setMetallicFactor(1).setRoughnessFactor(1).setMetallicRoughnessTexture(await map(side+' response',mr))
 }
 return Buffer.from(await io().writeBinary(doc))
}

// A macro shot may not be axis aligned. Preserve the four optical corners
// as UVs, and bind only the top of the encapsulant to the exact source crop.
export async function markedMemory({lib,ctx,f,p}){
 const {evidence,corners}=p.enterprise
 const proof=f.evidence[evidence],src=ctx.origin.get(proof?.source)
 need(f.kind==='ic'&&p.artwork&&proof?.box&&src?.format==='image','请提供已核对的封装顶面照片')
 const [left,top,width,height]=proof.box
 need(width*height<.55*src.width*src.height&&corners.every(([x,y])=>x>=left&&x<=left+width&&y>=top&&y<=top+height),'封装四角或剪裁范围有误')
 const shape=await packageBody(f.size,{style:'fbga'})
 const [L,W]=f.size
 const {doc,scene}=await readGLB(shape.bytes),mesh=scene.listChildren()[0].getMesh()
 const orig=mesh.listPrimitives().find(q=>q.getMaterial().getName()==='mould compound')
 const cap=orig.clone(),buffer=doc.getRoot().listBuffers()[0]
 const pos=orig.getAttribute('POSITION').getArray(),norm=orig.getAttribute('NORMAL').getArray()
 const idx=orig.getIndices().getArray(),front=[],rest=[],uv=new Float32Array(pos.length/3*2)
 for(let j=0;j<pos.length/3;j++){
  const x=.5+pos[3*j]*1000/L,y=.5-pos[3*j+1]*1000/W
  for(let t=0;t<2;t++){
   const v=corners[0][t]*(1-x)*(1-y)+corners[1][t]*x*(1-y)+corners[2][t]*x*y+corners[3][t]*(1-x)*y
   uv[2*j+t]=(v-(t?top:left))/(t?height:width)
  }
 }
 for(let k=0;k<idx.length;k+=3){
  const n=idx[k],m=idx[k+1],l=idx[k+2]
  ;(norm[n*3+2]+norm[m*3+2]+norm[l*3+2]>2.7?front:rest).push(n,m,l)
 }
 const png=await sharp(lib.get(src.hash)).extract({left,top,width,height}).removeAlpha().png().toBuffer()
 const tex=doc.createTexture('laser code reference').setMimeType('image/png').setImage(png)
 const mat=orig.getMaterial().clone().setName('marked encapsulant').setBaseColorFactor([1,1,1,1]).setBaseColorTexture(tex)
 const indices=a=>doc.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(idx.constructor.from(a))
 const before=orig.getIndices()
 orig.setIndices(indices(rest))
 cap.setIndices(indices(front)).setAttribute('TEXCOORD_0',doc.createAccessor().setBuffer(buffer).setType('VEC2').setArray(uv)).setMaterial(mat)
 mesh.addPrimitive(cap);before.dispose()
 shape.bytes=Buffer.from(await io().writeBinary(doc))
 return shape
}

// Trace the registered ink as closed contours. Positive loops become raised
// strokes, negative loops their counters. No font or approximated wordmark.
function loops(bitmap,w,h){
 const links=new Map(),stride=w+1
 function add(a,b){
  if(!links.has(a))links.set(a,[])
  links.get(a).push(b)
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const j=y*w+x,k=y*stride+x
  if(!bitmap[j])continue
  if(y===0||!bitmap[j-w])add(k,k+1)
  if(x===w-1||!bitmap[j+1])add(k+1,k+1+stride)
  if(y===h-1||!bitmap[j+w])add(k+1+stride,k+stride)
  if(x===0||!bitmap[j-1])add(k+stride,k)
 }
 const result=[]
 while(links.size){
  const start=links.keys().next().value,pts=[]
  let a=start
  do{
   const candidates=links.get(a)
   need(candidates?.length,'墨迹未封闭')
   const b=candidates.pop()
   if(!candidates.length)links.delete(a)
   pts.push([a%stride,Math.floor(a/stride)])
   a=b
  }while(a!==start)
  if(pts.length<16)continue
  // Retain submillimetre serifs while removing single-pixel stair steps.
  const q=pts.filter((v,i)=>i%3===0).map((v,i)=>{
   const a=pts[(i*3+pts.length-1)%pts.length],b=pts[(i*3+1)%pts.length]
   return [(a[0]+v[0]+b[0])/3,(a[1]+v[1]+b[1])/3]
  })
  const area=q.reduce((s,[x,y],i)=>{const b=q[(i+1)%q.length];return s+(x*b[1]-y*b[0])/2},0)
  if(Math.abs(area)>10)result.push({q,area})
 }
 return result
}
function encloses(q,[x,y]){
 let inside=false
 for(let i=0,j=q.length-1;i<q.length;j=i++){
  const [a,b]=q[i],[c,d]=q[j]
  if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside
 }
 return inside
}
export async function relief({lib,ctx,f,p}){
 const proof=f.evidence[p.enterprise.evidence],src=ctx.origin.get(proof?.source)
 need(f.scope==='product'&&f.kind==='label'&&src?.format==='image'&&proof.box&&p.artwork,'浮雕必须来自已核验的产品局部')
 const [left,top,width,height]=proof.box.map(Math.round)
 need(width*height<=1800000&&width*height<.65*src.width*src.height,'请只截取局部压印区域')
 const [base,gradient]=p.enterprise.levels
 const pixels=await sharp(lib.get(src.hash)).extract({left,top,width,height}).greyscale().blur(.8).raw().toBuffer()
 for(let i=0;i<pixels.length;i++)pixels[i]=pixels[i]<base+gradient*Math.max(0,Math.floor(i/width)/height-.52)?1:0
 const paths=loops(pixels,width,height),strokes=paths.filter(u=>u.area>0).sort((a,b)=>a.area-b.area)
 const all=strokes.flatMap(t=>t.q)
 need(all.length>12&&all.length<48000,'墨迹轮廓过于稀疏或复杂')
 const min=[0,1].map(i=>Math.min(...all.map(a=>a[i]))),max=[0,1].map(i=>Math.max(...all.map(a=>a[i])))
 const span=max.map((v,i)=>v-min[i])
 need(span[0]/width>.85&&span[1]/height>.85,'墨迹还未贴合登记区域')
 const [L,W,D]=f.size
 const path=(q,obj)=>{
  q.forEach(([x,y],i)=>obj[i?'lineTo':'moveTo']((x-min[0])*L/span[0],-(y-min[1])*W/span[1]))
  obj.closePath()
  return obj
 }
 for(const u of strokes)u.shape=path(u.q,new Shape())
 for(const hole of paths.filter(t=>t.area<0)){
  const outer=strokes.find(t=>t.area>-hole.area&&encloses(t.q,hole.q[0]))
  if(outer)outer.shape.holes.push(path(hole.q,new Path()))
 }
 const s=solids()
 for(const u of strokes)s.solid('embossed ink',u.shape,D,0,[[.004,.004,.005],.48,.27],
   (ids,p,n)=>ids.every(j=>Math.hypot(n[j*3],n[j*3+1],n[j*3+2])>.999))
 return s.write()
}
