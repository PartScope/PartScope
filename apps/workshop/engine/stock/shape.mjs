// The master mesh is always a single centred, right-handed, Z-up glTF in metres.
// Footprint and seating datums are expressed in mm relative to its centre.
import {Document,NodeIO,Logger,getBounds} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {copyToDocument,prune,transformPrimitive,unpartition} from '@gltf-transform/functions'
import {Matrix4,Vector3,Matrix3} from 'three'
import {inspectModel,readHeader} from '../glb.mjs'
import {need,round} from '../util.mjs'
const logger=new Logger(Logger.Verbosity.ERROR)
export const io=()=>new NodeIO().registerExtensions(ALL_EXTENSIONS).setLogger(logger)
export const mm=v=>v.map(n=>round(n*1000,6))
export const centered=bb=>bb.min.map((n,i)=>(n+bb.max[i])*.5)
export const span=bb=>bb.min.map((n,i)=>bb.max[i]-n)
export const names={
 dark:[[.017,.018,.021],.06,.43], polymer:[[.012,.013,.016],.04,.51],
 white:[[.69,.685,.65],.05,.45], charcoal:[[.033,.034,.038],.06,.56],
 ceramic:[[.462,.349,.224],.06,.42],body:[[.191,.10,.052],.1,.53],ferrite:[[.061,.064,.071],.22,.61],
 pin:[[.79,.747,.693],.91,.272],nickel:[[.54,.552,.573],.84,.335],gold:[[.84,.536,.193],.89,.239],
 mark:[[.4,.392,.376],.12,.61],copper:[[.6,.221,.082],.78,.33],shield:[[.106,.114,.133],.78,.365],
}
export class StockMesh{
 constructor(){this.groups=new Map();this.bounds={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]}}
 add(key,pos,normals,triangles,style=names[key]){
  const {min,max}=this.bounds
  if(!this.groups.has(key))this.groups.set(key,{key,p:[],n:[],i:[],style:style||names.dark})
  const g=this.groups.get(key),seen=new Map()
  for(const idx of triangles){
   if(!seen.has(idx)){
    seen.set(idx,g.p.length/3)
    const i=idx*3
    const d=Math.hypot(normals[i],normals[i+1],normals[i+2])
    need(Number.isFinite(d)&&d>.000001,'网格缺少有效法线')
    for(let c=0;c<3;c++){
     const x=pos[i+c]
     need(Number.isFinite(x)&&Math.abs(x)<=10000,'模型坐标超出制作范围')
     min[c]=Math.min(min[c],x);max[c]=Math.max(max[c],x)
     g.p.push(x);g.n.push(normals[i+c]/d)
    }
   }
   g.i.push(seen.get(idx))
  }
 }
 async write(){
  const box=this.bounds
  const mid=centered(box)
  need(span(box).every(n=>n>.001&&n<1100),'器件外形必须为 0.001 到 1100 mm 的实体')
  const d=new Document().setLogger(logger),buffer=d.createBuffer(),mesh=d.createMesh('package')
  const node=d.createNode('body').setMesh(mesh)
  d.getRoot().setDefaultScene(d.createScene().addChild(node))
  const acc=(arr,type)=>d.createAccessor().setBuffer(buffer).setType(type).setArray(arr)
  for(const {key,p,n,i,style} of this.groups.values()){
   if(!i.length)continue
   const [rgb,metal,rough]=style
   const m=d.createMaterial(key).setBaseColorFactor([...rgb,1]).setMetallicFactor(metal).setRoughnessFactor(rough)
   const pos=Float32Array.from(p,(v,j)=>(v-mid[j%3])*.001)
   const tri=p.length/3<65535?Uint16Array.from(i):Uint32Array.from(i)
   const prim=d.createPrimitive().setMaterial(m).setAttribute('POSITION',acc(pos,'VEC3')).setAttribute('NORMAL',acc(Float32Array.from(n),'VEC3')).setIndices(acc(tri,'SCALAR'))
   mesh.addPrimitive(prim)
  }
  return {bytes:Buffer.from(await io().writeBinary(d)),datum:mid.map(v=>round(-v,5)),size:span(box).map(v=>round(v,5))}
 }
}
// Flatten a single local GLB (or an authored root node) while retaining the embedded
// texture graph. Authoring object names and extras do not leave the project.
export async function readGLB(bytes){
 const {desc:g}=readHeader(bytes)
 const known=new Set(ALL_EXTENSIONS.map(e=>e.EXTENSION_NAME))
 need(!(g.extensionsUsed||[]).some(k=>!known.has(k)),'含有本库不支持的 glTF 扩展')
 need(!g.meshes?.some(m=>m.primitives.some(p=>p.targets||(p.mode??4)!==4)),'模型库仅接收静态三角网格')
 const reader=io()
 const doc=await reader.readBinary(bytes)
 const root=doc.getRoot(),scene=root.getDefaultScene()||root.listScenes()[0]
 need(scene,'GLB 没有可读场景')
 return {doc,root,scene}
}
export async function normalizeGLB(bytes,{part='',datum,check=true}={}){
 if(check)await inspectModel(bytes)
 const {doc,scene}=await readGLB(bytes)
 const active=[]
 scene.traverse(n=>{if(part&&(n.getExtras().partscopeId||n.getName())===part)active.push(n)})
 if(part)need(active.length===1,'所选零件不唯一，无法提取')
 const source=part?active[0]:scene
 const ref=part?new Matrix4().fromArray(active[0].getWorldMatrix()).invert():new Matrix4()
 const dst=new Document().setLogger(logger),slot=dst.createMesh('package'),unit=dst.createNode('body').setMesh(slot)
 const draw=dst.createScene().addChild(unit)
 dst.getRoot().setDefaultScene(draw)
 for(const ext of doc.getRoot().listExtensionsUsed())dst.createExtension(ext.constructor).setRequired(ext.isRequired())
 let count=0
 source.traverse(node=>{
  const m=node.getMesh()
  if(!m)return
  const frame=ref.clone().multiply(new Matrix4().fromArray(node.getWorldMatrix()))
  need(frame.determinant()>1e-13,'请在输出 GLB 前应用镜像与缩放，修正面朝向')
  for(const old of m.listPrimitives()){
   need(old.getAttribute('NORMAL')&&old.getMaterial(),'每个面需要法线和 PBR 材质')
   count+=(old.getIndices()||old.getAttribute('POSITION')).getCount()/3
   need(count<=650000,'单件模型超过 65 万三角面，请先清理隐藏实体')
   const next=copyToDocument(dst,doc,[old]).get(old)
   transformPrimitive(next,frame.toArray())
   slot.addPrimitive(next)
  }
 })
 need(count>0,'选中节点下没有实体')
 const bounds=getBounds(draw),center=centered(bounds)
 const size=mm(span(bounds))
 need(size.every(n=>n>=.005&&n<=1100),'尺寸或单位异常。GLB 使用米，最大边为 1100 mm')
 const transform=new Matrix4().makeTranslation(...center.map(v=>-v))
 for(const prim of slot.listPrimitives())transformPrimitive(prim,transform.toArray())
 for(const obj of dst.getGraph().listEdges().map(edge=>edge.getChild())){obj.setName?.('');obj.setExtras?.({})}
 unit.setName('body')
 await dst.transform(prune({keepAttributes:true}),unpartition())
 const result=Buffer.from(await io().writeBinary(dst))
 return {bytes:result,size,datum:datum||mm(center.map(v=>-v))}
}
export async function meshInfo(bytes){
 const {root,scene}=await readGLB(bytes)
 const bb=getBounds(scene),size=mm(span(bb)),center=mm(centered(bb))
 need(center.every(v=>Math.abs(v)<.0009),'库模型的局部坐标未居中')
 need(size.every(v=>v>=.005&&v<1100),'库模型外形超出合理范围')
 const nodes=scene.listChildren()
 need(nodes.length===1&&nodes[0].getMesh()&&!nodes[0].listChildren().length,'模型库需要单一几何根节点')
 let triangles=0
 for(const p of nodes[0].getMesh().listPrimitives()){
  need(p.getMaterial()&&p.getAttribute('NORMAL'),'网格法线或材质不完整')
  triangles+=(p.getIndices()||p.getAttribute('POSITION')).getCount()/3
 }
 return {size,triangles,materials:root.listMaterials().length,images:root.listTextures().length}
}
export async function arrays(bytes,{assembly=false,only}={}){
 const {scene}=await readGLB(bytes)
 // The recipe writer already transforms vertices and normals into the same
 // assembly frame. Library entries are normalized to a single body.
 const bodies=[]
 // A part with multiple solids has a transform-only parent. Follow its
 // children in world coordinates so the review image includes every mesh.
 // Pick complete, named assemblies before decoding textures. All primitives of
 // one multi-solid part must survive (or disappear) together in strip views.
 const include=only?new Set(only):null,owners=new Map()
 for(const root of scene.listChildren()){
  const owner=root.getExtras().partscopeId||root.getName()
  if(include&&!include.has(owner))continue
  root.traverse(node=>{
   if(node.getMesh()&&(assembly||!bodies.length)){bodies.push(node);owners.set(node,owner)}
  })
 }
 const images=new Map()
 const groups=[]
 for(const node of bodies)for(const prim of node.getMesh().listPrimitives()){
  const m=prim.getMaterial(),pos=prim.getAttribute('POSITION')
  let paint
  if(assembly){
   const texture=m.getBaseColorTexture(),info=m.getBaseColorTextureInfo()
   const uv=prim.getAttribute('TEXCOORD_0')?.getArray()
   if(texture&&uv&&!images.has(texture)){
    const sharp=(await import('sharp')).default
    const {data,info:{width,height}}=await sharp(texture.getImage()).ensureAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true})
    images.set(texture,{data,width,height})
   }
   const mode=m.getAlphaMode()
   paint={map:texture&&uv?images.get(texture):null,uv,wrapX:info?.getWrapS(),wrapY:info?.getWrapT(),
    cut:mode==='MASK'?m.getAlphaCutoff():0,alpha:mode==='OPAQUE'?1:m.getBaseColorFactor()[3],mode}
  }
  const positions=Float64Array.from(pos.getArray(),v=>v*1000),normals=prim.getAttribute('NORMAL').getArray().slice()
  if(assembly){
   const mtx=new Matrix4().fromArray(node.getWorldMatrix())
   const n=new Matrix3().getNormalMatrix(mtx),v=new Vector3()
   mtx.elements[12]*=1e3;mtx.elements[13]*=1e3;mtx.elements[14]*=1e3
   if(!mtx.equals(new Matrix4()))for(let i=0;i<positions.length;i+=3){
    v.fromArray(positions,i).applyMatrix4(mtx).toArray(positions,i)
    v.fromArray(normals,i).applyMatrix3(n).normalize().toArray(normals,i)
   }
  }
  groups.push({owner:owners.get(node),paint,key:m.getName(),style:[m.getBaseColorFactor().slice(0,3),m.getMetallicFactor(),m.getRoughnessFactor()],
   p:positions,n:normals,
   i:prim.getIndices()?.getArray()||Uint32Array.from({length:pos.getCount()},(_,i)=>i)})
 }
 if(assembly)groups.sort((a,b)=>Number(a.paint.mode==='BLEND')-Number(b.paint.mode==='BLEND'))
 return groups
}
