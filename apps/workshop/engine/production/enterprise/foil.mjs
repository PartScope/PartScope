import sharp from 'sharp'
import {Shape} from 'three'
import {io,readGLB} from '../../stock/shape.mjs'
import {need} from '../../util.mjs'
import {solids} from '../solids.mjs'
import {extrusion,rounded} from './chassis.mjs'

// Each allowed print window must be a separate attested subrectangle of
// the same label. A model never embeds a full serial number, PSID or QR
// when an omitted strip is merely hidden by a white polygon.
export async function foil({ctx,f,p,lib}){
 const {windows,cut}=p.enterprise
 const full=f.evidence[0],source=ctx.origin.get(full.source)
 need(f.kind==='label'&&f.scope==='product'&&p.artwork&&full.box&&source?.format==='image','需提供本机实物标签和允许保留的印刷部位')
 const [x,y,w,h]=full.box,[L,W,D]=f.size
 need(w*h<.3*source.width*source.height&&D>.012&&D<=.16&&Math.abs((w/h)/(L/W)-1)<.085&&cut<Math.min(L,W)/6,'标签尺寸、比例或裁角不符')
 const s=solids(),q=new Shape(),r=.74
 q.moveTo(r,0);q.lineTo(L-cut,0);if(cut)q.lineTo(L,-cut);q.lineTo(L,r-W)
 q.quadraticCurveTo(L,-W,L-r,-W);q.lineTo(r,-W)
 q.quadraticCurveTo(0,-W,0,r-W);q.lineTo(0,-r);q.quadraticCurveTo(0,0,r,0);q.closePath()
 const paper=p.enterprise.stock==='silver'?[[.556,.568,.58],.32,.465]:[[.552,.653,.82],.06,.535],ink=.003
 s.add('clipped film',extrusion(cut?q:rounded(0,0,L,W,r),D-ink,-ink/2),paper)
 const allowed=[],raw=lib.get(source.hash),meta=await sharp(raw).metadata()
 need((!meta.orientation||meta.orientation===1)&&meta.width===source.width&&meta.height===source.height,'印刷裁片需要原始分辨率')
 for(const j of windows){
  const clip=f.evidence[j]
  need(clip?.box&&clip.source===full.source,'印刷部位必须来自同一原始标签照片')
  const [a,b,width,height]=clip.box.map(Math.round),left=(a-x)*L/w,top=(b-y)*W/h,dX=width*L/w,dY=height*W/h
  need(width>=10&&height>=10&&left>=.23&&top>=.23&&left+dX<L-.23&&top+dY<W-.23&&L-left-dX+top>cut,'可打印区域超出标签实物边界')
  for(const u of allowed)need(Math.max(left,u.left)>=Math.min(left+dX,u.left+u.dX)||Math.max(top,u.top)>=Math.min(top+dY,u.top+u.dY),'印刷裁片之间重叠')
  const tag='authorized print '+j
  s.rect(tag,left+dX/2,top+dY/2,(D-ink)/2,dX,dY,ink,.00035,paper)
  allowed.push({left,top,dX,dY,tag,crop:{left:a,top:b,width,height}})
 }
 need(allowed.reduce((sum,e)=>sum+e.dX*e.dY,0)<.82*L*W,'未给机身唯一识别信息保留足够的空白')
 const body=await s.write(),{doc,scene}=await readGLB(body.bytes)
 const mesh=scene.listChildren()[0].getMesh(),buffer=doc.getRoot().listBuffers()[0]
 for(const a of allowed){
  const layer=mesh.listPrimitives().find(v=>v.getMaterial().getName()===a.tag)
  const pos=layer.getAttribute('POSITION').getArray(),uv=new Float32Array(pos.length/3*2)
  for(let i=0;i<pos.length/3;i++){
   uv[2*i]=(L/2+pos[3*i]*1000-a.left)/a.dX
   uv[2*i+1]=(W/2-pos[3*i+1]*1000-a.top)/a.dY
  }
  // Estimate the neutral unprinted stock independently in each window.
  // Keep the photographed strokes and apply their attenuation to one
  // continuous paper material so the crop rectangles have no visible edge.
  const data=await sharp(raw).extract(a.crop).removeAlpha().toColourspace('srgb').raw().toBuffer()
  const histogram=new Uint32Array(256)
  for(let k=0;k<data.length;k+=3)histogram[data[k+1]]++
  let i=255,n=0
  while(i>100&&n<data.length/15)n+=histogram[i--]
  const white=Math.max(i-7,92)
  for(let k=0;k<data.length;k+=3){
   const ink=Math.min(255,Math.round(255*Math.max(0,data[k+1]-6)/(white-6)))
   data[k]=data[k+1]=data[k+2]=ink
  }
  const img=await sharp(data,{raw:{width:a.crop.width,height:a.crop.height,channels:3}}).png().toBuffer()
  const texture=doc.createTexture(a.tag).setImage(img).setMimeType('image/png')
  layer.setAttribute('TEXCOORD_0',doc.createAccessor().setBuffer(buffer).setType('VEC2').setArray(uv))
  layer.getMaterial().setBaseColorTexture(texture)
 }
 return {...body,bytes:Buffer.from(await io().writeBinary(doc))}
}
