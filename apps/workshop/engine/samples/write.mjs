import * as T from 'three'
import {materialEncoder,materialBook} from './shading.mjs'
import {geometrySets} from './mesh.mjs'
import {construct,revision} from './source.mjs'
import {need} from '../util.mjs'
const attribute=(data,n)=>new T.BufferAttribute(data,n)
function tangents(prim){
 const {normal,position,uv,index}=prim
 const g=new T.BufferGeometry().setAttribute('position',attribute(position,3)).setAttribute('normal',attribute(normal,3)).setAttribute('uv',attribute(uv,2)).setIndex(attribute(index,1))
 g.computeTangents()
 const out=g.attributes.tangent.array
 const t=new T.Vector3(),n=t.clone()
 for(let i=0;i<out.length/4;i++){
  t.fromArray(out,i*4);n.fromArray(normal,i*3)
  t.addScaledVector(n,-t.dot(n))
  if(!(t.lengthSq()>1e-12)){
   if(Math.abs(n.x)<.83)t.set(1,0,0)
   else t.set(0,0,1)
   t.addScaledVector(n,-t.dot(n))
  }
  t.normalize().toArray(out,i*4)
  out[i*4+3]=out[i*4+3]<0?-1:1
 }
 g.dispose()
 return out
}
const pad=(data,value=0)=>data.length%4?Buffer.concat([data,Buffer.alloc(4-data.length%4,value)]):data
const word=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b}
export function binary(sample,groups=sample.places,{draft=false}={}){
 const g={asset:{version:'2.0',generator:'PartScope · component workshop',extras:{sample:sample.product.id,source:sample.recipe||revision}},scene:0,scenes:[{nodes:[]}],
  nodes:[],meshes:[],materials:[],buffers:[],bufferViews:[],accessors:[],images:[],textures:[],samplers:[]}
 let bytes=0,triangles=0
 const bins=[],extensions=new Set()
 const put=(data,target)=>{
  const v=g.bufferViews.push({buffer:0,byteOffset:bytes,byteLength:data.byteLength,...target&&{target}})-1
  const buf=pad(Buffer.from(data.buffer,data.byteOffset,data.byteLength))
  bytes+=buf.length;bins.push(buf)
  return v
 }
 const attr=(data,n,box)=>{
  const componentType=data instanceof Float32Array?5126:data instanceof Uint16Array?5123:5125
  const a={bufferView:put(data,n===1?34963:34962),componentType,count:data.length/n,type:['','SCALAR','VEC2','VEC3','VEC4'][n]}
  if(box){
   const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
   for(let j=0;j<data.length;j+=3)for(let i=0;i<3;i++){
    min[i]=Math.min(min[i],data[j+i]);max[i]=Math.max(max[i],data[j+i])
   }
   a.min=min;a.max=max
  }
  return g.accessors.push(a)-1
 }
 const material=materialEncoder(sample.book,g,put,(q,k,info)=>{extensions.add(k);(q.extensions??={})[k]=info},draft)
 for(const entity of groups){
  const primitives=[]
  for(const prim of entity.primitives){
   const {key,position,normal,index,uv}=prim
   if(draft&&key.alpha!=='OPAQUE'&&key.albedo&&entity.primitives.length>1)continue
   const attributes={POSITION:attr(position,3,true),NORMAL:attr(normal,3)}
   if(uv&&!draft){
    attributes.TEXCOORD_0=attr(uv,2)
    if(key.normal)attributes.TANGENT=attr(tangents(prim),4)
   }
   primitives.push({attributes,indices:attr(index,1),material:material(key)})
   triangles+=index.length/3
  }
  if(!primitives.length)continue
  const mesh=g.meshes.push({name:entity.id,primitives})-1
  g.scenes[0].nodes.push(g.nodes.push({name:entity.id,mesh,extras:{partscopeId:entity.id}})-1)
 }
 if(extensions.size)g.extensionsUsed=[...extensions]
 for(const key of ['images','textures','samplers'])if(!g[key].length)delete g[key]
 g.buffers.push({byteLength:bytes})
 const json=pad(Buffer.from(JSON.stringify(g)),32)
 const data=Buffer.concat([Buffer.from('glTF'),word(2),word(28+json.length+bytes),word(json.length),Buffer.from('JSON'),json,word(bytes),Buffer.from('BIN\0'),...bins])
 return {data,triangles,nodes:g.nodes.length,images:g.images?.length||0,materials:g.materials.length}
}
export async function prepare(product){
 const build=await construct(product),book=materialBook()
 try{
  const out=geometrySets(build,book)
  need(out.places.length>0,'没有可交付的实体网格')
  await book.prepare()
  return {...out,book,placements:build.settings.placements||[],bores:build.settings.bores||[],size2d:[build.W,build.H],product}
 }finally{build.dispose()}
}
