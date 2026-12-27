// Reproducible studio portraits of actual assembled meshes. No camera controls,
// saved user preferences, UI layers, or inspection screenshots enter this pass.
import * as T from 'three'
import {caseGlass} from '@partscope/renderer/studio/surface'
import {catalogPose} from '../../workshop/engine/stock/catalog-pose.mjs'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {RectAreaLightUniformsLib} from 'three/addons/lights/RectAreaLightUniformsLib.js'

import {geometry as compose} from '@partscope/renderer/scene'
import * as parts from '@partscope/renderer/recipes'
const geometry=(p,ready,options)=>compose(p,ready,options,parts)

const dom=document.createElement('canvas')
const renderer=new T.WebGLRenderer({canvas:dom,alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'})
const scene=new T.Scene(),cam=new T.OrthographicCamera(-1,1,1,-1,.2,9)
renderer.setSize(1536,1536,false)
renderer.setClearColor(0,0)
renderer.outputColorSpace=T.SRGBColorSpace
renderer.toneMapping=T.NeutralToneMapping
renderer.toneMappingExposure=1.11
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFShadowMap
cam.position.z=4
RectAreaLightUniformsLib.init()
const soft=(pos,w,h,power,c)=>{
 const light=new T.RectAreaLight(c,power,w,h)
 light.position.set(...pos);light.lookAt(0,0,0);scene.add(light)
}
soft([1.75,-.23,1.55],2,1.26,3.3,0xe1edff)
soft([.7,2,-1],4.1,.4,8.2,0xe5efff)
soft([-1.48,1.6,2.4],2.4,1.3,2.7,0xfff8ec)
soft([-2.1,-.35,.42],.21,2.5,6.3,0xf2f8ff)
const key=new T.DirectionalLight(0xfff6ec,1.78)
key.position.set(-2.23,2.26,3.06)
key.castShadow=true
Object.assign(key.shadow.camera,{left:-1.3,right:1.3,top:1.3,bottom:-1.3,near:.1,far:9})
key.shadow.camera.updateProjectionMatrix()
key.shadow.mapSize.set(2048,2048)
key.shadow.bias=-.00009;key.shadow.normalBias=.001;key.shadow.radius=3
scene.add(key)
const sky=async()=>{
 const raw=await new HDRLoader().loadAsync('./assets/studio.hdr')
 const probe=new T.PMREMGenerator(renderer)
 const env=probe.fromEquirectangular(raw)
 raw.dispose();probe.dispose()
 scene.environment=env.texture;scene.environmentIntensity=.52
 scene.environmentRotation.y=-.38
}

let active=0
const broken=[]
const manager=T.DefaultLoadingManager
const start=manager.itemStart.bind(manager),end=manager.itemEnd.bind(manager)
manager.itemStart=url=>{active++;start(url)}
manager.itemEnd=url=>{end(url);active--}
manager.onError=url=>broken.push(url.slice(0,80))
const ready=sky()
const tick=()=>new Promise(r=>setTimeout(r,16))
function discard(root){
 const freed=new Set()
 function free(obj){
  if(!obj||freed.has(obj))return
  freed.add(obj);obj.dispose?.();obj.image?.close?.()
 }
 root.traverse(n=>{
  free(n.geometry)
  if(n.isInstancedMesh)free(n)
  for(const mat of [n.material].flat().filter(Boolean)){
   for(const map of Object.values(mat))if(map?.isTexture)free(map)
   free(mat)
  }
 })
}
const V=()=>new T.Vector3()
const boxOf=root=>new T.Box3().setFromObject(root,true)
async function studio({id,type,model,turn=0,back=false,adjust=0,p}){
 await ready

 const source=model?null:geometry(p,()=>{},{workshop:true})
 const part=model?(await new GLTFLoader().loadAsync('/render.glb')).scene:source.group
 const pose=new T.Group(),pivot=new T.Group()
 pose.add(pivot);pivot.add(part);scene.add(pose)
 try{
  for(let n=0;source&&active>0&&n<360;n++)await tick()
  if(source&&active>0||broken.length)throw Error('Incomplete studio resources '+active+' '+broken.splice(0).join(';'))
  const initial=boxOf(part),size=initial.getSize(V())
  if(initial.isEmpty()||!size.z)throw Error('No solid mesh: '+id)
  part.position.sub(initial.getCenter(V()))
  part.traverse(o=>{if(o.isMesh){
   o.castShadow=true;o.receiveShadow=true
   for(const mat of [].concat(o.material))caseGlass(mat)
  }})
  // y-up, +Z is the presentation side. Put rear I/O to the left and
  // storage connectors to the right. All products share the same roll.
  const {pitch,yaw,roll,rotate}=catalogPose(type,size.x,size.y,turn,back)
  pivot.rotation.set(back?Math.PI:0,0,T.MathUtils.degToRad(rotate),'ZYX')
  pose.rotation.set(...[pitch,yaw,roll].map(T.MathUtils.degToRad),'ZYX')
  pose.scale.setScalar(1/Math.max(size.x,size.y,size.z))
  const tilted=boxOf(pose),v=tilted.getSize(V())
  const k=1.94/Math.max(v.x,v.y)
  pose.scale.multiplyScalar(k)
  pose.position.copy(tilted.getCenter(V())).multiplyScalar(-k)
  renderer.toneMappingExposure=1.1*2**adjust
  renderer.render(scene,cam)
  // A bounded exposure adjustment separates matte black hardware from the
  // dark shelf. Meter only opaque surfaces. Never paint over the product.
  const probe=document.createElement('canvas')
  probe.width=probe.height=84
  const g=probe.getContext('2d',{willReadFrequently:true})
  g.drawImage(dom,0,0,84,84)
  const px=g.getImageData(0,0,84,84).data
  let sum=0,n=0
  for(let i=0;i<px.length;i+=4)if(px[i+3]>210){sum+=px[i]*.213+px[i+1]*.715+px[i+2]*.072;n++}
  const mean=sum/Math.max(n,1)
  if(mean<41){
   renderer.toneMappingExposure*=Math.min(2.55,(41/Math.max(1,mean))**1.8)
   renderer.render(scene,cam)
  }
  if(renderer.getContext().isContextLost())throw Error('Context lost')
  return {png:dom.toDataURL('image/png').split(',')[1],turn:rotate}
 }finally{
  scene.remove(pose)
  if(source)source.dispose()
  else discard(part)
  renderer.renderLists.dispose()
 }
}
window.makePortrait=studio
