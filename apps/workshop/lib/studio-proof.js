import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {studio} from './studio.js'
import {caseGlass,surfaceLibrary,packageFinish} from './surface.js'

// Source used by the GLB inspection worker. It runs inside the same Three
// release and HDR studio as the local workshop, without loading a SPA or
// requesting any assets from a remote URL.
export async function renderProof({width,height,only,angle,focus,lights,yaw,exposure,custom,up,flat=false,offsets}){
 const r=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'})
 r.setSize(width,height,false);r.outputColorSpace=T.SRGBColorSpace;r.toneMapping=T.NeutralToneMapping
 r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap
 const scene=new T.Scene(),anchor=new T.Group()
 scene.add(anchor)
 let rig,root
 const surfaces=surfaceLibrary(1000)
 try{
  let response=await fetch('/asset.glb')
  const total=Number(response.headers.get('X-Asset-Bytes'))
  let data=await response.arrayBuffer()
  if(total>data.byteLength){
   const all=new Uint8Array(total)
   all.set(new Uint8Array(data))
   let offset=data.byteLength
   while(offset<total){
    response=await fetch('/asset.glb?offset='+offset)
    const part=new Uint8Array(await response.arrayBuffer())
    if(!response.ok||!part.length||offset+part.length>total)throw Error('影棚分段加载失败')
    all.set(part,offset);offset+=part.length
   }
   data=all.buffer
  }
  root=(await new GLTFLoader().parseAsync(data,'')).scene
  anchor.add(root);root.updateMatrixWorld(true)
  if(offsets){
   const motion=[]
   root.traverse(o=>{
    const step=offsets[o.userData.partscopeId]
    if(step&&Array.isArray(step))motion.push([o,o.getWorldPosition(new T.Vector3()).addScaledVector(new T.Vector3(...step),.001)])
   })
   for(const [node,world] of motion){node.position.copy(node.parent.worldToLocal(world));node.updateMatrix();node.updateWorldMatrix(false,true)}
  }
  const include=new Set(only),aim=new Set(focus),all=new T.Box3(),frame=new T.Box3(),found=new Set()
  const anisotropy=Math.min(16,r.capabilities.getMaxAnisotropy())
  const keyOf=node=>{
   while(node){if(node.userData.partscopeId)return node.userData.partscopeId;node=node.parent}
  }
  root.traverse(o=>{
   if(!o.isMesh)return
   const key=keyOf(o)
   o.visible=(!include.size||include.has(key))&&o.material.userData?.partscopeMark!=='sample'
   if(!o.visible)return
   o.material=Array.isArray(o.material)?o.material.map(m=>packageFinish(surfaces,m)):packageFinish(surfaces,o.material)
   o.castShadow=!o.material.transparent;o.receiveShadow=true
   for(const mat of [].concat(o.material)){
    caseGlass(mat)
    if(!lights)mat.emissiveIntensity=0
    for(const t of [mat.map,mat.normalMap,mat.roughnessMap,mat.emissiveMap])if(t)t.anisotropy=anisotropy
   }
   o.geometry.computeBoundingBox()
   const box=o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
   all.union(box)
   if(!aim.size||aim.has(key)){frame.union(box);found.add(key)}
  })
  if(frame.isEmpty())throw Error('选中范围在当前 GLB 中没有可见实体')
  const mid=frame.getCenter(new T.Vector3()),size=frame.getSize(new T.Vector3())
  anchor.position.copy(mid).negate()
  const directions={top:[0,0,1],bottom:[0,0,-1],front:[0,-1,0],north:[0,1,0],side:[1,0,0],left:[-1,0,0],
   hero:[-.58,-.45,1],inboard:[.55,-.45,1],rear:[-.38,-.52,-1],low:[-.75,-1,.43],rim:[.72,.18,.65]}
  const dir=new T.Vector3(...(custom||directions[angle]||directions.hero)).normalize()
  if(dir.lengthSq()<.5)throw Error('请指定观察方向')
  const camera=new T.PerspectiveCamera(27,height?width/height:1,.00005,5)
  if(Math.abs(dir.z)<.01)camera.up.set(0,0,1)
  if(angle==='bottom')camera.up.set(0,1,0)
  if(up){
   const axis=new T.Vector3(...up).normalize()
   if(Math.abs(axis.dot(dir))>.99999)throw Error('机位与朝上方向平行')
   camera.up.copy(axis)
  }
  camera.position.copy(dir);camera.lookAt(0,0,0);camera.updateMatrixWorld()
  const rot=new T.Matrix4().extractRotation(camera.matrixWorldInverse)
  let dist=0
  const slope=Math.tan(camera.fov*Math.PI/360)
  for(let i=0;i<8;i++){
   const p=new T.Vector3(...size.toArray().map((v,k)=>v*(i&(1<<k)?.5:-.5))).applyMatrix4(rot)
   dist=Math.max(dist,p.z+1.1*Math.max(Math.abs(p.x)/camera.aspect,Math.abs(p.y))/slope)
  }
  camera.position.copy(dir).multiplyScalar(dist)
  camera.near=Math.max(.00004,dist-size.length()*.56)
  // A view into a socket with the cover removed intentionally excludes
  // nearby foreground parts. Whole-product views retain the original depth.
  if(aim.size)camera.near=Math.max(.00004,dist*.08)
  camera.far=Math.max(.2,dist+all.getSize(new T.Vector3()).length()*1.25)
  camera.updateProjectionMatrix();camera.updateMatrixWorld();scene.updateMatrixWorld(true)
  const span=Math.max(.045,Math.min(.46,Math.max(...size.toArray())*1.16))
  const state={ao:!flat,gi:!flat,rgb:lights,ev:exposure,yaw,paper:false,clay:false,lighting:{bloom:65}}
  let finish,ready
  const settled=new Promise(ok=>finish=ok),env=new Promise(ok=>ready=ok)
  rig=studio(r,scene,camera,state,{mm:true,shadowRadius:span,samples:8,light:lights?()=>{}:undefined,finished:finish},ready,.001)
  const ibl=await env
  if(!ibl)throw Error('影棚 HDR 资源未加载')
  await rig.warm()
  rig.render(false)
  if(rig.hdr)await settled
  if(r.getContext().isContextLost())throw Error('WebGL 设备已丢失')
  const c=document.createElement('canvas');c.width=width;c.height=height
  const g=c.getContext('2d'),bg=g.createLinearGradient(0,0,0,height)
  bg.addColorStop(0,'#172433');bg.addColorStop(.63,'#293543');bg.addColorStop(1,'#182432')
  g.fillStyle=bg;g.fillRect(0,0,width,height);g.drawImage(r.domElement,0,0)
  return {url:c.toDataURL('image/png'),ibl,hdr:!!rig.hdr,parts:found.size,sizeMM:size.toArray().map(x=>+(x*1000).toFixed(3))}
 }finally{rig?.dispose();surfaces.dispose();r.dispose();r.forceContextLoss()}
}
