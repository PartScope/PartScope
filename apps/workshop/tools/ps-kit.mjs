// PartScope script API. Design-space lengths are millimetres. glTF always uses metres.
import fs from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Document,getBounds,Logger} from '@gltf-transform/core'
import {copyToDocument,createDefaultPropertyResolver,dedup,unpartition,prune} from '@gltf-transform/functions'
import {Matrix4,Vector3,Euler,PlaneGeometry,Float32BufferAttribute} from 'three'
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js'
import sharp from 'sharp'
import {readGLB} from '../engine/stock/shape.mjs'
import {surfaceUV} from './ps/surface.mjs'
export {surfaceUV,flatCaps} from './ps/surface.mjs'
import {componentIO} from './ps/precision.mjs'
import {materials} from '../engine/crew/geometry/finish.mjs'
import {optics} from '../engine/crew/four/optics.mjs'
import {finishTangents} from '../engine/crew/four/assembly.mjs'
import {readJSON,writeJSON,save} from './ps/common.mjs'
import {validExplodeWindow} from '../lib/motion-space.js'
const round=values=>values.map(n=>+n.toFixed(5))
const at=(rot,c)=>new Matrix4().makeRotationFromEuler(new Euler(...rot.map(a=>a*Math.PI/180),'XYZ')).setPosition(...c)
const dimensions=b=>[b.width,b.height,b.depth]
const asMM=b=>({center:b.min.map((v,i)=>500*(v+b.max[i])),size:b.min.map((v,i)=>1000*(b.max[i]-v))})
const exists=f=>fs.existsSync(f)
const vec=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite)
function partExtras(n,record){
 const {id,grade,explode,explodeWindow}=record
 if(explodeWindow!==undefined&&!validExplodeWindow(explodeWindow))throw Error('爆炸时间窗应满足 0 ≤ 起点 < 终点 ≤ 1 · '+id)
 const extras={...n.getExtras(),partscopeId:id,grade,explode}
 if(explodeWindow)extras.explodeWindow=explodeWindow
 else delete extras.explodeWindow
 return extras
}
const preset={
 epoxy:{color:'#353538',metalness:.01,roughness:.59,texture:'polymer',grain:.44},
 mirror:{color:'#c7c6c4',metalness:.99,roughness:.072},
 cnc:{color:'#898c93',metalness:.91,roughness:.31,texture:'milled',grain:.15},
 brushed:{color:'#c1c0bf',metalness:.94,roughness:.29,texture:'brushed',grain:.23,anisotropy:.42},
 smoke:{color:'#17191c',metalness:0,roughness:.055,coat:1,coatRough:.042,ior:1.51},
 solder:{color:'#cac8c3',metalness:.89,roughness:.31,texture:'matte',grain:.11},
 pcb:{color:'#21272a',metalness:.025,roughness:.46,texture:'polymer',grain:.18,coat:.25,coatRough:.42}
}
export async function openProduct(url,{empty=false,baseline='input/baseline.json',base:input}={}){
 const dir=dirname(url instanceof URL||String(url).startsWith('file:')?fileURLToPath(url):resolve(url))
 const meta=resolve(dir,baseline),base=input||readJSON(meta)
 const seed=empty||!base.model?null:await readGLB(fs.readFileSync(resolve(dirname(meta),base.model)))
 const doc=seed?.doc||new Document(),scene=seed?.scene||doc.createScene('Product'),root=doc.getRoot()
 doc.setLogger(new Logger(Logger.Verbosity.ERROR))
 root.setDefaultScene(scene)
 const buffer=root.listBuffers()[0]||doc.createBuffer()
 const parts=new Map(),owners=new Map(),materialCache=new Map(),stockCache=new Map(),stockUsage=new Map(),mapCache=new Map()
 // Frozen workshop snapshots use drawing coordinates. Normalize inherited
 // releases at import so a stock piece and a newly drawn one share a space.
 const defs=new Map(base.components?.map(c=>[c.id,base.explodeSpace==='world'||base.skill?.explodeSpace==='world'||!vec(c.explode)?c:
  {...c,explode:[c.explode[0],-c.explode[1],c.explode[2]]}])||[])
 const finishSurface=materials(doc), xyz=(x,y,z=0)=>[x-base.dimensions.width/2,base.dimensions.height/2-y,z]
 const node=id=>owners.get(typeof id==='string'?id:id.getExtras().partscopeId)
 const parent=id=>{const obj=node(id);if(!obj)throw Error('找不到分件 '+id);return obj}
 const register=(n,c)=>{
  const label=c.name||c.label||c.id
  const grade=c.grade||(['verified','observed','corroborated'].includes(c.level)?c.level==='corroborated'?'observed':c.level:'inferred')
  const record={...c,label,kind:c.kind||'part',grade,level:grade,side:c.side||'front',detail:c.detail||c.description||'',explode:c.explode||[0,0,0]}
  if(!vec(record.explode))throw Error('爆炸向量错误 '+c.id)
  n.setName(c.id).setExtras(partExtras(n,record))
  parts.set(c.id,record);owners.set(c.id,n)
  return n
 }
 for(const n of root.listNodes()){
   const id=n.getExtras().partscopeId
   if(id){if(owners.has(id))throw Error('重复分件 '+id);register(n,defs.get(id)||{id})}
 }
 function part(c){
   if(!c?.id)throw Error('分件缺少 id')
   let n=owners.get(c.id)
   if(!n){n=doc.createNode(c.id);scene.addChild(n)}
   return register(n,{...parts.get(c.id),...c})
 }
 function remove(id){
   if(Array.isArray(id))return id.forEach(remove)
   const n=owners.get(id)
   if(!n)return false
   const family=[];n.traverse(q=>family.push(q))
   for(const q of family.reverse()){
    const name=q.getExtras().partscopeId
    if(name){owners.delete(name);parts.delete(name)}
    q.dispose()
   }
   return true
 }
 async function material(name,style={}){
  const f={...preset[name],...style},cacheKey=JSON.stringify([name,f])
  if(!materialCache.has(cacheKey))materialCache.set(cacheKey,(async()=>{
   const m=await finishSurface({material:name},{finish:f})
   m.setName(name)
   if(f.opacity!=null)m.setBaseColorFactor([...m.getBaseColorFactor().slice(0,3),f.opacity]).setAlphaMode('BLEND')
   if(f.doubleSided)m.setDoubleSided(true)
   return optics(doc,m,f)
  })())
  return materialCache.get(cacheKey)
 }
 const acc=(a,type)=>doc.createAccessor().setType(type).setBuffer(buffer).setArray(a)
 const relative=(obj,world)=>new Matrix4().fromArray(obj.getWorldMatrix()).invert().multiply(world).toArray()
 function add(obj,mesh,world,name){
  const child=doc.createNode(name||obj.getName()+' / '+(obj.listChildren().length+1)).setMesh(mesh).setMatrix(relative(obj,world))
  obj.addChild(child)
  return child
 }
 function mesh(id,geo,mat,options={}){
  const obj=parent(id)
  if(!geo?.isBufferGeometry||!mat?.getNormalTexture)throw Error(obj.getName()+' 需要 Three.BufferGeometry 及 await p.material 的结果')
  const attrs=geo.getAttribute('position')
  if(!attrs||attrs.count<3)throw Error('空网格 '+obj.getName())
  const usesTexture=!!(mat.getNormalTexture()||mat.getBaseColorTexture()||mat.getEmissiveTexture()||mat.getMetallicRoughnessTexture())
  // Mesh-local coordinates avoid precision loss when instancing small contacts far from the board centre.
  const g=geo.clone()
  g.computeBoundingBox()
  const c=g.boundingBox.getCenter(new Vector3())
  if(!c.toArray().every(Number.isFinite))throw Error('无效坐标 '+obj.getName())
  g.translate(-c.x,-c.y,-c.z)
  if(!g.getAttribute('normal'))g.computeVertexNormals()
  if(!usesTexture)g.deleteAttribute('uv')
  if(usesTexture&&!g.getAttribute('uv'))surfaceUV(g)
  const geo2=g.index?g:mergeVertices(g,.000001)
  geo2.scale(.001,.001,.001);geo2.normalizeNormals()
  if(mat.getNormalTexture()||mat.getExtension('KHR_materials_anisotropy'))finishTangents(geo2)
  const prim=doc.createPrimitive().setMaterial(mat)
  for(const [k,a,t] of [['POSITION','position','VEC3'],['NORMAL','normal','VEC3'],['TEXCOORD_0','uv','VEC2'],['TANGENT','tangent','VEC4']]){
    const attr=geo2.getAttribute(a)
    if(!attr)continue
    prim.setAttribute(k,acc(attr.array,t))
  }
  prim.setIndices(acc(geo2.index.array,'SCALAR'))
  const raw=doc.createMesh().addPrimitive(prim)
  const child=add(obj,raw,new Matrix4().makeTranslation(...c.multiplyScalar(.001).toArray()),options.name)
  g.dispose();if(g!==geo2)geo2.dispose()
  return child
 }
 async function stock(id,path,center,rot=[0,0,0]){
  const obj=parent(id),file=resolve(dir,path)
  if(!stockCache.has(file)){
    const sidecar=file.replace(/\.glb$/i,'.json')
    if(!exists(sidecar))throw Error('缺导出件的同名库记录，请用 ps-stock export '+file)
    const r=readJSON(sidecar)
    if(!r.key||!r.license)throw Error('非库件导出记录 '+file)
    const loaded=await readGLB(fs.readFileSync(file))
    const resolver=createDefaultPropertyResolver(doc,loaded.doc)
    for(const ext of loaded.root.listExtensionsUsed())if(!root.listExtensionsUsed().some(s=>s.extensionName===ext.extensionName))doc.createExtension(ext.constructor).setRequired(ext.isRequired())
    const source=loaded.root.listMeshes(),copies=copyToDocument(doc,loaded.doc,source,resolver)
    const shapes=[],center=asMM(getBounds(loaded.scene)).center.map(v=>-v/1000)
    loaded.scene.traverse(n=>{if(n.getMesh())shapes.push([copies.get(n.getMesh()),new Matrix4().makeTranslation(...center).multiply(new Matrix4().fromArray(n.getWorldMatrix()))])})
    stockCache.set(file,{r,shapes})
  }
  const {r,shapes}=stockCache.get(file),m=at(rot,center.map(v=>v/1000))
  const {key,title,credit,url,license,revision}=r
  if(!stockUsage.has(key))stockUsage.set(key,{key,title,credit,url,license,revision,ids:[]})
  stockUsage.get(key).ids.push(obj.getName())
  return shapes.map(([geometry,pose])=>add(obj,geometry,m.clone().multiply(pose),key))
 }
 async function decal(id,file,c,size,rot=[0,0,0],opt={}){
  const key=Buffer.isBuffer(file)?file:resolve(dir,file)
  if(!mapCache.has(key)){
    const png=await sharp(key).png().toBuffer()
    mapCache.set(key,doc.createTexture('print').setImage(new Uint8Array(png)).setMimeType('image/png'))
  }
  const m=await material('print',{color:'#ffffff',metalness:0,roughness:.52,...opt,printKey:[...mapCache.keys()].indexOf(key)})
  m.setBaseColorTexture(mapCache.get(key)).setAlphaMode(opt.alphaMode||'BLEND')
  if(opt.alphaCutoff!=null)m.setAlphaCutoff(opt.alphaCutoff)
  if(opt.emission>0)m.setEmissiveTexture(mapCache.get(key))
  const g=new PlaneGeometry(...size),uv=g.getAttribute('uv')
  for(let i=0;i<uv.count;i++)uv.setY(i,1-uv.getY(i))
  g.applyMatrix4(at(rot,c))
  const child=mesh(id,g,m)
  g.dispose()
  return child
 }
 async function finish(config={}){
  const {id,category,identity}=base,dims=config.dimensions||base.dimensions
  if(!vec(dimensions(dims))||dimensions(dims).some(v=>v<=0))throw Error('请填写三轴毫米尺寸')
  if(!parts.size)throw Error('空产品')
  const sceneBox=asMM(getBounds(scene))
  if(!vec(sceneBox.center))throw Error('没有有效几何')
  const move=sceneBox.center.map(n=>-.001*n)
  for(const n of scene.listChildren())n.setTranslation(n.getTranslation().map((v,i)=>v+move[i]))
  const components=[]
  for(const [key,meta] of parts){
    const n=parent(key),box=asMM(getBounds(n))
    if(!vec(box.center))throw Error('没有几何的分件 '+key)
    const center=round([box.center[0]+dims.width/2,dims.height/2-box.center[1],box.center[2]])
    n.setExtras(partExtras(n,meta))
    components.push({...meta,center,size:round(box.size),level:meta.grade})
  }
  await doc.transform(prune({keepLeaves:false,keepAttributes:true,keepSolidTextures:true}),dedup(),unpartition())
  const glb=Buffer.from(await componentIO().writeBinary(doc))
  const product={id,category,name:identity?.name,sku:identity?.sku,brand:identity?.manufacturer,explodeSpace:'world',...config,dimensions:dims,components,stock:[...stockUsage.values()],model:'product.glb',measured:round(sceneBox.size),centerShift:round(move.map(v=>v*1000))}
  save(resolve(dir,'product.glb'),glb);writeJSON(resolve(dir,'product.json'),product)
  return product
 }
 return {doc,root,scene,base,parts,node,part,remove,xyz,mesh,material,stock,decal,finish,dir}
}
