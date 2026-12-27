import {sha,need} from '../util.mjs'
import sharp from 'sharp'
import * as T from 'three'
const clamp=n=>Math.max(0,Math.min(1,n))
const round=n=>Math.round(n*1e5)/1e5
const rgb=c=>c?.toArray().map(v=>round(clamp(v)))||[1,1,1]
const wrap=x=>x===T.RepeatWrapping?10497:x===T.MirroredRepeatWrapping?33648:33071
// Texture image IDs are content based. Many IC packages share the same
// laser mark, but their local transformations and PBR surfaces stay intact.
export function materialBook(){
 const indexed=new Map(),byKey=new Map(),views=new Map(),images=new Map()
 function view(t,kind){
  if(!t)return
  const key=t.uuid+kind
  if(views.has(key))return views.get(key)
  const {image}=t
  need(image?.width&&image.height,'发现未载入的贴图')
  const binary=image.toBuffer?image.toBuffer('image/png'):Buffer.from(image.data.buffer,image.data.byteOffset,image.data.byteLength)
  const img=sha(Buffer.concat([Buffer.from([image.width,image.height,kind==='rough'?1:0,kind==='bump'?2:0]),binary]))
  if(!images.has(img)){
   images.set(img,{raw:!image.toBuffer,width:image.width,height:image.height,binary,
    type:kind,color:t.colorSpace===T.SRGBColorSpace})
  }
  const tex={img,wrapS:wrap(t.wrapS),wrapT:wrap(t.wrapT)}
  views.set(key,tex)
  return tex
 }
 function describe(m){
  if(indexed.has(m))return indexed.get(m)
  const basic=m.isMeshBasicMaterial
  const x={
   base:[...rgb(m.color),round(clamp(m.opacity))],doubleSided:m.side===T.DoubleSide,
   rough:round(m.roughness??.49),metal:round(m.metalness??.04),
   emission:basic?rgb(m.color):rgb(m.emissive||new T.Color(0)),intensity:round(basic?.65:(m.emissiveIntensity??1)),
   clearcoat:round(m.clearcoat||0),frost:round(m.clearcoatRoughness||.15),
   alpha:m.transparent?'BLEND':m.alphaTest?'MASK':'OPAQUE',cutoff:m.alphaTest||.03,
   albedo:view(m.map,'color'),led:view(m.emissiveMap||(basic?m.map:null),'color'),
   normal:m.normalMap?view(m.normalMap,'normal'):view(m.bumpMap,'bump'),scale:round(m.normalScale?.x??m.bumpScale??1),
   mr:view(m.roughnessMap,m.metalnessMap===m.roughnessMap?'packed':'rough')}
  x.tex=!!(x.albedo||x.led||x.normal||x.mr)
  const k=JSON.stringify(x)
  if(!byKey.has(k))byKey.set(k,{...x,label:m.name|| (x.alpha!=='OPAQUE'&&x.albedo?'Print':basic?'Light guide':x.metal>.55?'Metal':'Resin')})
  indexed.set(m,byKey.get(k))
  return byKey.get(k)
 }
 async function prepare(){
  for(const [key,q] of images){
   if(!q.raw){q.png=q.binary;continue}
   const {width,height}=q
   const channels=q.binary.length/width/height
   need([1,3,4].includes(channels),'贴图通道不受支持')
   const rgb=Buffer.alloc(width*height*3)
   const at=i=>q.binary[((i+width*height)%(width*height))*channels]
   for(let i=0;i<width*height;i++){
    const o=i*3,c=i*channels
    if(q.type==='rough'){
     const g=q.binary[c+(channels>1?1:0)]
     rgb[o]=255;rgb[o+1]=g;rgb[o+2]=255
    }else if(q.type==='bump'){
     const dx=(at(i-1)-at(i+1))/127,dy=(at(i-width)-at(i+width))/127
     const mult=127/Math.sqrt(1+dx*dx+dy*dy)
     rgb[o]=128+mult*dx;rgb[o+1]=128+mult*dy;rgb[o+2]=128+mult
    }else for(let j=0;j<3;j++){
     const v=q.binary[c+(channels===1?0:j)]
     rgb[o+j]=q.type==='color'&&!q.color?Math.round(255*(v/255)**(1/2.2)):v
    }
   }
   q.png=await sharp(rgb,{raw:{width,height,channels:3}}).png().toBuffer()
  }
 }
 return {describe,prepare,images}
}

export function materialEncoder(book,g,put,addExt,draft=false){
 const emitted=new Map(),samplers=new Map(),maps=new Map(),images=new Map()
 function texture(t){
  if(!t||draft)return
  const k=JSON.stringify(t),s=[t.wrapS,t.wrapT].join('/')
  if(!samplers.has(s))samplers.set(s,g.samplers.push({magFilter:9729,minFilter:9987,wrapS:t.wrapS,wrapT:t.wrapT})-1)
  if(!images.has(t.img))images.set(t.img,g.images.push({mimeType:'image/png',bufferView:put(book.images.get(t.img).png)})-1)
  if(!maps.has(k))maps.set(k,g.textures.push({source:images.get(t.img),sampler:samplers.get(s)})-1)
  return {index:maps.get(k)}
 }
 return function material(x){
  if(emitted.has(x))return emitted.get(x)
  const pbr={baseColorFactor:x.base,metallicFactor:x.metal,roughnessFactor:x.rough,
   baseColorTexture:texture(x.albedo),metallicRoughnessTexture:texture(x.mr)}
  const q={name:x.label,pbrMetallicRoughness:pbr,doubleSided:x.doubleSided}
  if(x.alpha!=='OPAQUE'){q.alphaMode=x.alpha;if(x.alpha==='MASK')q.alphaCutoff=x.cutoff}
  if(!draft&&x.normal)q.normalTexture={...texture(x.normal),scale:x.scale}
  if(x.emission.some(n=>n>0)){
   q.emissiveFactor=x.emission.map(n=>n*Math.min(1,x.intensity))
   q.emissiveTexture=texture(x.led)
   if(x.intensity>1)addExt(q,'KHR_materials_emissive_strength',{emissiveStrength:x.intensity})
  }
  if(x.clearcoat)addExt(q,'KHR_materials_clearcoat',{clearcoatFactor:x.clearcoat,clearcoatRoughnessFactor:x.frost})
  const index=g.materials.push(q)-1
  emitted.set(x,index)
  return index
 }
}
