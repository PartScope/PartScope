// PCGH sample F5-6000J2636H24GX2-TZ5NRW. All exterior points in mm,
// orthorectified relative to the 44 mm envelope, X right and Y down.
// The spreader is really two removable blades, not a printed board face.
import {Shape,ExtrudeGeometry,SphereGeometry,CircleGeometry,PlaneGeometry} from 'three'
import sharp from 'sharp'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {need} from '../../util.mjs'
import {io,readGLB} from '../../stock/shape.mjs'
import {solids} from '../solids.mjs'

const pearl=[[.808,.799,.770],.365,.311],cut=[[.557,.526,.472],.932,.212]
const anodized=[[.019,.019,.023],.682,.356],opal=[[.719,.796,.862],.028,.345]
const pad=[[.49,.474,.421],.828,.278],tin=[[.51,.507,.480],.828,.291]
function profile(x,y){
 const s=new Shape()
 s.moveTo(x,-y)
 return {
  s,line:(a,b)=>s.lineTo(a,-b),
  bend:(a,b,c,d,e,f)=>s.bezierCurveTo(a,-b,c,-d,e,-f)
 }
}
function chamfer(path,z,d,r){
 path.closePath()
 return new ExtrudeGeometry(path,{depth:d-2*r,curveSegments:24,steps:1,
  bevelEnabled:true,bevelSegments:4,bevelSize:r,bevelThickness:r}).translate(0,0,z+r)
}
function blade(){
 const {add,rect,write}=solids()
 const L=2.36,R=130.99,T=.095,B=38.905
 function outline(){
  const p=profile(L,7.04)
  p.bend(L,6.79,L+.16,6.65,L+.39,6.65)
  p.line(65.1,6.65)
  p.bend(73.9,6.65,82.96,T,89.24,T)
  p.line(R-.39,T)
  p.bend(R-.12,T,R,.28,R,.56)
  return p
 }
 const rim=outline()
 rim.line(R,B-.4);rim.bend(R,B-.10,R-.11,B,R-.42,B)
 rim.line(L+.41,B);rim.bend(L+.11,B,L,B-.13,L,B-.43)
 add('diamond cut',chamfer(rim.s,0,1.03,.095),cut)
 // Split the outward face at both bright milled grooves. The steps and
 // troughs retain a recess at grazing incidence as well as a metallic rim.
 const top=profile(L+.02,7.04)
 top.bend(L+.02,6.79,L+.16,6.655,L+.39,6.655)
 top.line(65.1,6.655)
 top.bend(73.9,6.655,82.96,.119,89.24,.119)
 top.line(113.54,.119)
 top.line(83.1,11.12)
 top.bend(79.7,12.39,76,13.14,71.82,13.14)
 top.line(L+.02,13.14)
 add('white anodized',chamfer(top.s,1.024,.663,.11),pearl)
 const lip=profile(L+.025,13.96)
 lip.line(71.82,13.96)
 lip.bend(76,13.96,79.85,13.25,83.32,11.96)
 lip.line(116.21,.12);lip.line(R-.38,.12)
 lip.bend(R-.11,.12,R-.02,.28,R-.02,.56)
 lip.line(R-.02,14.872);lip.line(L+.025,14.872)
 add('white anodized',chamfer(lip.s,1.025,.616,.105),pearl)
 const base=profile(L+.02,31.23)
 base.line(R-.02,31.23);base.line(R-.02,32.02);base.line(61.55,32.02)
 base.bend(57.93,32.02,55.9,32.47,52.82,33.52)
 base.line(37.26,38.88);base.line(L+.42,38.88)
 base.bend(L+.12,38.88,L+.02,38.77,L+.02,38.49)
 add('white anodized',chamfer(base.s,1.023,.652,.105),pearl)
 const peak=profile(39.67,38.88)
 peak.line(53.35,34.26)
 peak.bend(56.2,33.28,58.35,32.94,61.66,32.94)
 peak.line(R-.02,32.94);peak.line(R-.02,38.48)
 peak.bend(R-.02,38.74,R-.12,38.88,R-.42,38.88)
 add('white anodized',chamfer(peak.s,1.025,.612,.104),pearl)
 rect('black fascia',66.675,23.04,1.356,128.736,16.084,.655,.074,anodized)
 return write()
}
async function guide({print,lib,f,ctx}){
 const {add,write}=solids()
 // The crown is low near the centre. The two higher ends are seen
 // through opposite windows; the rear extrusion mirrors the front.
 const p=profile(3.4,12.42)
 p.line(3.4,5.27);p.bend(3.4,4.2,3.88,3.76,4.86,3.76)
 p.line(24.43,3.76);p.line(25.04,4.15)
 p.line(50.62,4.15);p.bend(54.74,4.15,57.9,4.84,61.08,4.84)
 p.line(72.27,4.84);p.bend(75.45,4.84,78.61,4.15,82.73,4.15)
 p.line(108.31,4.15);p.line(108.92,3.76)
 p.line(128.49,3.76);p.bend(129.47,3.76,129.95,4.2,129.95,5.27)
 p.line(129.95,12.42)
 add('opal diffuser',chamfer(p.s,-2.135,4.27,.147),opal)
 if(!print)return write()
 // The sample shows the mark on the top of the diffuser. Project only
 // the dark ink, so the unprinted part continues to receive LED light.
 const face=print.dram.face,q=f.evidence[face.evidence],source=ctx.origin.get(q?.source)
 need(source?.hash===face.hash&&q.box&&q.box.every((v,i)=>v===face.box[i])&&q.box.join()==='1342,1986,83,278','顶部标志需要与校正框匹配的本批次点亮原照')
 const [left,top,width,height]=q.box
 const roi=await sharp(lib.get(source.hash)).autoOrient().extract({left,top,width,height}).png().toBuffer()
 const lum=await sharp(roi).rotate(90).removeAlpha().extractChannel('green').raw().toBuffer()
 const mask=Buffer.alloc(278*83*4)
 for(let j=0;j<278*83;j++){
  mask.fill(20,j*4,j*4+3)
  mask[j*4+3]=Math.max(0,Math.min(255,(147-lum[j])*4.4))
 }
 const mark=await sharp(mask,{raw:{width:278,height:83,channels:4}}).png().toBuffer()
 add('guide ink',new PlaneGeometry(10.55,1.78).rotateX(-Math.PI/2).translate(66.675,-4.678,0),[[1,1,1],.025,.57])
 const result=await write(),{doc,scene}=await readGLB(result.bytes)
 const layer=scene.listChildren()[0].getMesh().listPrimitives().find(q=>q.getMaterial().getName()==='guide ink')
 const pos=layer.getAttribute('POSITION').getArray(),uv=new Float32Array(pos.length/3*2)
 for(let i=0;i<pos.length/3;i++){
  const u=.5+pos[i*3]*1000/10.55,v=.5+pos[i*3+2]*1000/1.78
  uv[2*i]=u
  uv[2*i+1]=(28-17*u+46*v)/83
 }
 const texture=doc.createTexture('original diffuser print').setMimeType('image/png').setImage(mark)
 layer.getMaterial().setBaseColorTexture(texture).setAlphaMode('MASK').setAlphaCutoff(.40)
 layer.setAttribute('TEXCOORD_0',doc.createAccessor().setBuffer(doc.getRoot().listBuffers()[0]).setType('VEC2').setArray(uv))
 return {...result,bytes:Buffer.from(await io().writeBinary(doc))}
}
// Four visible solder terminations. The emitting surface is a separate
// convex lens facing the diffuser, never the whole plastic carrier.
export function sideEmitter(tilt){
 need(Number.isFinite(tilt)&&Math.abs(tilt)<=90,'侧发光器件需要实测平面角度')
 const {add,write}=solids()
 const angle=-tilt*Math.PI/180
 function box(name,x,y,z,w,h,d,r,style){
  add(name,new RoundedBoxGeometry(w,h,d,2,r).translate(x,-y,z).rotateZ(angle),style)
 }
 box('ceramic carrier',0,.03,.605,3.83,.54,.895,.066,[[.822,.808,.764],.022,.459])
 for(const s of [-1,1]){
  box('LED cathode finish',s*1.858,.052,.491,.352,.558,.79,.043,pad)
  box('solder',s*1.98,.10,.111,.956,.994,.222,.072,tin)
  box('solder',s*.431,.527,.105,.416,.926,.21,.072,tin)
  box('leadframe',s*.431,.39,.399,.36,.462,.48,.056,pad)
 }
 const dome=new SphereGeometry(1,48,18,0,Math.PI*2,0,Math.PI/2)
 dome.scale(1.158,1.072,.523).translate(0,.203,.572).rotateZ(angle)
 add('LED aperture',dome,[[.843,.823,.645],.018,.229])
 const face=new CircleGeometry(1,48).scale(1.158,.523,1).rotateX(Math.PI/2)
 add('LED aperture',face.translate(0,.203,.572).rotateZ(angle),[[.843,.823,.645],.018,.229])
 return write()
}
// The macro shows 8 solder menisci per edge on the rear ENE package.
// The 3x4 front device has two broadened side terminals. Their footprints
// under the body remain unknown, so no exposed die pad is invented.
const mounted={
 'd5-ene32':{pins:32,w:5,h:5,d:.85,rows:8,sides:8,pitch:.5,toe:.33,kind:'ic'},
 'd5-apw-package':{w:3,h:4,d:.75,rows:7,sides:9,pitch:.4,toe:.24,kind:'power'}
}
function chip(spec){
 const {rect,write}=solids()
 const {w,h,d,rows,sides,pitch,toe}=spec
 rect('charcoal',0,0,.015,w,h,d-.03,.042)
 for(const s of [-1,1]){
  for(let i=0;i<rows;i++){
   const x=(i-(rows-1)*.5)*pitch
   rect('solder',x,s*(h+toe)/2,(.126-d)/2,pitch*.54,toe,.126,.041,tin)
  }
  for(let i=0;i<sides;i++){
   let y=(i-(sides-1)*.5)*pitch
   if(sides===9&&i!==4)y+=Math.sign(y)*.085
   rect('solder',s*(w+toe)/2,y,(.126-d)/2,toe,sides===9&&i===4?.52:pitch*.54,.126,.043,tin)
  }
 }
 return write()
}
async function surface({ctx,lib,f,p},result,kind,dims){
 if(!p.artwork)return result
 const {face}=p.dram||{}
 const q=f.evidence[face?.evidence],source=ctx.origin.get(q?.source)
 need(face&&source?.hash===face.hash&&q?.box&&q.box.every((v,i)=>v===face.box[i]),'封装或铭牌原照与记录不符')
 const {imprint}=await import('../patterns.mjs')
 const name=kind==='shell'?'black fascia':'charcoal'
 const bytes=await imprint(lib,source,q.box,'270',{...result,size:dims},name)
 if(kind!=='shell')return {...result,bytes}
 // Keep the physical plate edges, with UV only on the black band. The
 // word mark comes from the unclipped front photo. No replacement font.
 const {doc,scene}=await readGLB(bytes)
 const layer=scene.listChildren()[0].getMesh().listPrimitives().find(q=>q.getMaterial().getName()==='surface artwork')
 const pos=layer.getAttribute('POSITION').getArray(),uv=layer.getAttribute('TEXCOORD_0').getArray()
 for(let i=0;i<pos.length/3;i++){
  const x=66.675+pos[i*3]*1000,y=19.50-pos[i*3+1]*1000
  uv[i*2]=(x-85.12)/dims[0]
  uv[i*2+1]=(y-19.65)/dims[1]
 }
 // Suppress photo noise at the edges of the crop. Otherwise a single
 // bright pixel can make a false ridge across the whole metal band.
 const art=layer.getMaterial().getBaseColorTexture()
 const {data,info:{width,height}}=await sharp(art.getImage()).removeAlpha().raw().toBuffer({resolveWithObject:true})
 for(let i=0;i<data.length;i+=3){
  const t=Math.min(1,Math.max(0,(Math.max(data[i],data[i+1],data[i+2])-23)/36))
  for(let c=0;c<3;c++)data[i+c]=Math.round((c===2?23:21)*(1-t)+data[i+c]*t)
 }
 art.setImage(await sharp(data,{raw:{width,height,channels:3}}).png().toBuffer())
 const info=layer.getMaterial().getBaseColorTextureInfo()
 info.setWrapS(33071).setWrapT(33071)
 return {...result,bytes:Buffer.from(await io().writeBinary(doc))}
}
export async function illuminatedSolid(args){
 const {f,p}=args
 need(!p.print&&!p.substrate&&!p.dot&&!p.mask&&!p.band&&!p.dram?.face?.quad&&!p.dram?.lands&&!p.dram?.corner,'散热片与灯珠不接受通用贴图、焊盘或板材参数')
 need(!!p.dram?.face===!!p.artwork,'专用印刷需要登记照片原始坐标')
 if(p.design==='d5-side-led'){
  need(!p.artwork&&f.kind==='other'&&f.group==='led'&&f.pins===4&&f.mount==='smd','灯珠应为四焊端侧发光贴片封装')
  return sideEmitter(p.dram?.tilt)
 }
 need(p.dram?.tilt==null,'倾角只能用于侧发光贴片')
 if(p.design==='d5-neo-shell'||p.design==='d5-neo-guide'){
  need(f.scope==='product'&&args.ctx.plan.assemblyDatum==='envelope'&&args.ctx.plan.size[1]===44,'这种散热片只适用于 44 mm 的原样品')
  if(p.design==='d5-neo-guide'){
   need(f.kind==='guard'&&f.material==='plastic','此导光件为独立的半透明实体')
   return guide({print:p.artwork?p:null,lib:args.lib,f,ctx:args.ctx})
  }
  need(f.kind==='spreader'&&f.material==='aluminium','散热片为独立金属件')
  return surface(args,await blade(),'shell',[39.1,8.9])
 }
 const m=need(mounted[p.design],'没有该物理外廓')
 need(f.pins===m.pins&&f.kind===m.kind&&f.pitch===m.pitch&&f.mount==='smd'&&f.group==='semiconductor','辅助器件与封装约束不符')
 return surface(args,await chip(m),p.design,[m.w,m.h])
}
