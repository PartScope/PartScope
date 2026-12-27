// One factory instance per board. No project shares geometry, material atlases or stock placements.
import {writeFileSync} from 'node:fs'
import {BufferGeometry,BufferAttribute,Vector3} from 'three'
export function binaryScene(surfaces,solids,dimensions){
 const {swatch,textures,prep}=surfaces
 const {units,clean}=solids
 const {ww,hh,L,T,zShift}=dimensions
 function tangents(pos,norm,uv,index){
  const geometry=new BufferGeometry()
  for(const [k,a,n]of [['position',pos,3],['normal',norm,3],['uv',uv,2]])geometry.setAttribute(k,new BufferAttribute(a,n))
  geometry.setIndex(new BufferAttribute(index,1))
  geometry.computeTangents()
  const attr=geometry.attributes.tangent,out=new Float32Array(4*attr.count)
  const t=new Vector3(),n=new Vector3()
  for(let i=0;i<attr.count;i++){
   n.fromArray(norm,i*3).normalize()
   t.fromBufferAttribute(attr,i)
   t.addScaledVector(n,-t.dot(n))
   if(!(t.lengthSq()>1e-12)||!Number.isFinite(t.lengthSq())){
    if(Math.abs(n.x)<.85)t.set(1,0,0);else t.set(0,1,0)
    t.addScaledVector(n,-t.dot(n))
   }
   t.normalize().toArray(out,i*4);out[i*4+3]=attr.getW(i)<0?-1:1
  }
  geometry.dispose()
  return out
 }
 async function glb(list=units,draft=false){
  clean()
  const used=new Set()
  for(const o of list)for(const face of o.faces.values())if(face.idx.length)used.add(face.m)
  if(!draft)await prep(used)
  const meta={asset:{version:'2.0',generator:'PartScope · mechanical surface library'},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],buffers:[],bufferViews:[],accessors:[],images:[],textures:[],samplers:[{wrapS:10497,wrapT:10497,magFilter:9729,minFilter:9987}],extensionsUsed:[]}
  const binaries=[]
  let offset=0,triangles=0
  const refs=new Map(),indices=new Map()
  const useExtension=k=>{if(!meta.extensionsUsed.includes(k))meta.extensionsUsed.push(k)}
  function put(raw,target){
   const data=Buffer.isBuffer(raw)?raw:Buffer.from(raw.buffer,raw.byteOffset,raw.byteLength)
   const view=meta.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.byteLength,...target&&{target}})-1
   binaries.push(data);offset+=data.byteLength
   const pad=(4-offset%4)%4
   if(pad){binaries.push(Buffer.alloc(pad));offset+=pad}
   return view
  }
  function accessor(data,dim,min,max){
   const type=data instanceof Uint16Array?5123:data instanceof Uint32Array?5125:5126
   const count=data.length/dim
   const view=put(data,dim===1?34963:34962)
   return meta.accessors.push({bufferView:view,componentType:type,count,type:['','SCALAR','VEC2','VEC3','VEC4'][dim],...min&&{min,max}})-1
  }
  function texture(k){
   if(!indices.has(k)){
    const t=textures.get(k)
    if(!t)throw Error('unknown map '+k)
    const image=meta.images.push({mimeType:t[0]===255?'image/jpeg':'image/png',bufferView:put(t)})-1
    indices.set(k,meta.textures.push({source:image,sampler:0})-1)
   }
   return {index:indices.get(k)}
  }
  function material(k){
   if(refs.has(k))return refs.get(k)
   const s=draft?{...swatch[k],baseMap:null,detail:null,nmap:null,orm:null,ao:null,mask:null}:swatch[k],m={name:k,pbrMetallicRoughness:{baseColorFactor:[...s.base,1],metallicFactor:s.metal,roughnessFactor:s.rough}}
   if(s.coat){useExtension('KHR_materials_clearcoat');m.extensions={KHR_materials_clearcoat:{clearcoatFactor:s.coat,clearcoatRoughnessFactor:Math.min(1,s.rough+.04)}}}
   if(s.iris){
    useExtension('KHR_materials_iridescence')
    m.extensions={...m.extensions,KHR_materials_iridescence:{iridescenceFactor:s.iris,iridescenceIor:s.ior??1.46,iridescenceThicknessMinimum:105,iridescenceThicknessMaximum:s.nm??340}}
   }
   if(s.opacity!==undefined){
    m.pbrMetallicRoughness.baseColorFactor[3]=s.opacity
    m.alphaMode='BLEND'
   }
   if(s.double)m.doubleSided=true
   if(!draft&&s.illumination)m.emissiveTexture=texture(s.illumination)
   if(s.lit){
    const peak=Math.max(1,...s.lit)
    m.emissiveFactor=s.lit.map(t=>t/peak)
    if(peak>1){useExtension('KHR_materials_emissive_strength');m.extensions={...m.extensions,KHR_materials_emissive_strength:{emissiveStrength:peak}}}
   }
   if(s.baseMap)m.pbrMetallicRoughness.baseColorTexture=texture(s.baseMap)
   if(s.mask){m.alphaMode='MASK';m.alphaCutoff=s.mask}
   if(s.detail||s.nmap)m.normalTexture={...texture(s.nmap||s.detail+'-n'),scale:s.strength??1}
   if(s.detail||s.orm)m.pbrMetallicRoughness.metallicRoughnessTexture=texture(s.orm||s.detail+'-r')
   if(s.ao)m.occlusionTexture={...texture(s.ao),strength:s.aoStrength??.65}
   const i=meta.materials.push(m)-1;refs.set(k,i)
   return i
  }
  for(const part of list){
   const primitives=[],box=part.item()
   const translation=[(box.x-ww/2)*.001,(hh/2-box.y)*.001,box.z*.001]
   const x=box.x-L,y=box.y-T,z=box.z-zShift
   for(const f of part.faces.values()){
    if(!f.idx.length)continue
    const m=material(f.m),position=new Float32Array(f.pos.length),normal=new Float32Array(f.nor.length)
    const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity]
    for(let i=0;i<position.length;i+=3){
     position[i]=(f.pos[i]-x)*.001;position[i+1]=(y-f.pos[i+1])*.001;position[i+2]=(f.pos[i+2]-z)*.001
     normal[i]=f.nor[i];normal[i+1]=-f.nor[i+1];normal[i+2]=f.nor[i+2]
     for(let j=0;j<3;j++){
      if(position[i+j]<low[j])low[j]=position[i+j]
      if(position[i+j]>high[j])high[j]=position[i+j]
     }
    }
    const attrs={POSITION:accessor(position,3,low,high),NORMAL:accessor(normal,3)}
    const idx=position.length/3<65535?new Uint16Array(f.idx.length):new Uint32Array(f.idx.length)
    for(let i=0;i<idx.length;i+=3){idx[i]=f.idx[i];idx[i+1]=f.idx[i+2];idx[i+2]=f.idx[i+1]}
    if(f.uvUsed&&!draft){
     const uv=new Float32Array(f.uv)
     attrs.TEXCOORD_0=accessor(uv,2)
     if(meta.materials[m].normalTexture)attrs.TANGENT=accessor(tangents(position,normal,uv,idx),4)
    }
    triangles+=idx.length/3
    primitives.push({attributes:attrs,material:m,indices:accessor(idx,1),mode:4})
   }
   const mesh=meta.meshes.push({primitives})-1
   const node=meta.nodes.push({translation,mesh,name:part.id,extras:{partscopeId:part.id}})-1
   meta.scenes[0].nodes.push(node)
  }
  if(!meta.extensionsUsed.length)delete meta.extensionsUsed
  if(!meta.images.length){delete meta.images;delete meta.textures;delete meta.samplers}
  meta.buffers.push({byteLength:offset})
  const json=Buffer.from(JSON.stringify(meta)),pad=(4-json.length%4)%4
  const header=Buffer.alloc(20),binHeader=Buffer.alloc(8)
  header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(28+json.length+pad+offset,8)
  header.writeUInt32LE(json.length+pad,12);header.writeUInt32LE(0x4e4f534a,16)
  binHeader.writeUInt32LE(offset,0);binHeader.writeUInt32LE(0x004e4942,4)
  const bytes=Buffer.concat([header,json,Buffer.alloc(pad,32),binHeader,...binaries])
  const stat={parts:list.length,primitives:meta.meshes.reduce((a,b)=>a+b.primitives.length,0),triangles,materials:used.size,images:indices.size,bytes:bytes.length}
  if(!draft){console.log(stat);writeFileSync('art/stats.json',JSON.stringify(stat,null,2))}
  return bytes
 }
 return {glb}
}
