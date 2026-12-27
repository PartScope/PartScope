import sharp from 'sharp'
import {io,readGLB} from '../../stock/shape.mjs'
import {project} from '../../../lib/spatial.js'
import {need} from '../../util.mjs'

// Green DIMM photographs often have a large white reflection from one
// softbox. Estimate the illumination field only from exposed green mask.
// Normalize local contrast so the studio light does not travel with the
// object, retaining visible traces and via apertures in the albedo.
function greenField(data,W,H,C,blocked){
 const w=Math.ceil(W/24),h=Math.ceil(H/24)
 const totals=new Float64Array(w*h),count=new Uint32Array(w*h)
 for(let j=0;j<W*H;j++){
  if(blocked[j])continue
  const i=j*C,r=data[i],g=data[i+1],b=data[i+2]
  if(g<45||g>232||g-r<2||g-b<0)continue
  const k=Math.floor(j%W/24)+Math.floor(j/W/24)*w
  totals[k]+=r*.28+g*.55+b*.17
  count[k]++
 }
 const field=new Float64Array(w*h)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let t=0,n=0
  for(let v=Math.max(y-2,0);v<=Math.min(h-1,y+2);v++)for(let u=Math.max(x-2,0);u<=Math.min(w-1,x+2);u++){
   const m=(3-Math.abs(u-x))*(3-Math.abs(v-y))
   t+=m*totals[u+v*w];n+=m*count[u+v*w]
  }
  field[x+y*w]=n?t/n:95
 }
 return (a,b)=>{
  const x=Math.min(w-1.01,Math.max(0,a/24-.5)),y=Math.min(h-1.01,Math.max(0,b/24-.5))
  const u=x%1,v=y%1,i=Math.floor(x)+w*Math.floor(y)
  return (1-v)*((1-u)*field[i]+u*field[i+1])+v*((1-u)*field[i+w]+u*field[i+w+1])
 }
}

// Recover silk, solder-mask openings and via highlights only where the
// board is actually visible. The contact strip has separate solid lands.
// Never map the populated module across its printed circuit board.
export async function coat(lib,ctx,board,spec,mask='black'){
 const {plan}=ctx,w=spec.W,h=spec.H,dy=plan.size[1]-h
 const {doc,scene}=await readGLB(board.bytes)
 const shape=scene.listChildren()[0].getMesh(),scale={black:[32,35,42],green:[36,92,58],blue:[23,46,89]}[mask]
 for(const [side,key]of [['front',plan.frontPhoto],['back',plan.backPhoto]]){
  const source=ctx.origin.get(key)
  const matrix=ctx.align[source.id].inverse
  const {data,info:{width:W,height:H,channels:C}}=await sharp(lib.get(source.hash)).autoOrient().removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true})
  need(W===source.width&&H===source.height,'内存原片像素与标定数据不符')
  const prim=need(shape.listPrimitives().find(t=>t.getMaterial().getName()==='mask-'+side),'找不到预期的阻焊表面')
  const pos=prim.getAttribute('POSITION').getArray(),uv=new Float32Array(pos.length/3*2)
  for(let j=0;j<pos.length/3;j++){
   uv[2*j]=.5+pos[j*3]*1000/w
   uv[2*j+1]=.5-pos[j*3+1]*1000/h
  }
  prim.setAttribute('TEXCOORD_0',doc.createAccessor().setBuffer(doc.getRoot().listBuffers()[0]).setType('VEC2').setArray(uv))
  // Mask coordinates are the original source pixels, not inferred boxes.
  const blocked=new Uint8Array(W*H)
  for(const q of plan.parts){
   if(q.id===plan.base||q.side!==side||q.proof!==key)continue
   const [x,y,a,b]=q.box
   for(let j=Math.max(0,Math.floor(y)-1);j<=Math.min(H-1,Math.ceil(y+b));j++)
    blocked.fill(1,j*W+Math.max(0,Math.floor(x)-1),j*W+Math.min(W,Math.ceil(x+a)+1))
  }
  const p0=project(matrix,[0,dy]),p1=project(matrix,[w,dy])
  const width=Math.max(720,Math.min(4096,Math.round(Math.hypot(p1[0]-p0[0],p1[1]-p0[1])))),height=Math.round(width*h/w)
  const base=Buffer.alloc(width*height*3),orm=Buffer.alloc(base.length)
  const incident=mask==='green'?greenField(data,W,H,C,blocked):null
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=3){
   const u=(x+.5)/width*w,v=(y+.5)/height*h,[a,b]=project(matrix,[u,v+dy])
   const j=Math.floor(b)*W+Math.floor(a)
   const onBoard=a>1&&a<W-1&&b>1&&b<H-1&&!blocked[j]&&u>.12&&u<w-.12&&v>.12
   let value=0
   if(v>=h-spec.top-.043){
    // Unmasked lead-in. Copper silhouettes are not sampled from a photo.
    const face=mask==='green'?[94,81,44]:[111,57,37]
    for(let k=0;k<3;k++)base[i+k]=face[k]
   }else if(onBoard&&incident){
    const r=data[j*C],g=data[j*C+1],blue=data[j*C+2],l=r*.28+g*.55+blue*.17
    const local=incident(a,b),f=l/Math.max(36,local)
    const weight=Math.max(.37,Math.min(1.23,1+(f-1)*1.45))
    const exposed=r>g+10&&g>blue+7
    const tint=exposed?[162,138,79]:scale
    for(let k=0;k<3;k++)base[i+k]=Math.round(tint[k]*weight)
    value=exposed?.8:Math.min(.35,Math.abs(f-1)*.85)
   }else if(onBoard){
    const pix=[0,1,2].map(c=>data[j*C+c])
    const l=pix[0]*.28+pix[1]*.55+pix[2]*.17
    const lift=Math.max(-.09,Math.min(.09,(l-45)/196))
    const color=Math.max(...pix)-Math.min(...pix)
    const edge=(v<1.5||v>h-4||u<2.5||u>w-2.5)
    value=Math.min(1,Math.max(0,(l-60)*.0062))
    if(edge&&l>151&&color<35)value=0
    for(let k=0;k<3;k++)base[i+k]=Math.round(scale[k]*(1+lift)+(pix[k]-scale[k])*value*.91)
   }else for(let k=0;k<3;k++)base[i+k]=scale[k]
   orm[i]=255;orm[i+1]=Math.round(106+value*33);orm[i+2]=Math.round(36+value*79)
  }
  const texture=async (raw,title)=>doc.createTexture(side+' '+title)
   .setImage(await sharp(raw,{raw:{width,height,channels:3}}).png({palette:true,colours:192}).toBuffer()).setMimeType('image/png')
  prim.getMaterial().setBaseColorFactor([1,1,1,1]).setBaseColorTexture(await texture(base,'resist and ink'))
   .setRoughnessFactor(1).setMetallicFactor(1).setMetallicRoughnessTexture(await texture(orm,'surface finish'))
 }
 return {...board,bytes:Buffer.from(await io().writeBinary(doc))}
}
