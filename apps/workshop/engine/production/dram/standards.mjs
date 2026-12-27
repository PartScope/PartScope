import {Matrix4} from 'three'
import {need} from '../../util.mjs'
import {readGLB} from '../../stock/shape.mjs'
import {edgeAsset,carrierAsset} from './card.mjs'
import {fbgaKey,fbgaDrawing,fbga82,verify82} from './fbga.mjs'
import {udimmReferences} from './udimm-table.mjs'

// Public assets carry no sample labels or vendor artwork. The paired lands
// are placed on a *separate* mechanical fixture for the standalone check.
// All dimensions and offsets are from drawings, not a generated AABB.
const drawings={
 d5:{title:'Advantech · AQD-D5V32GN56-HB · 288-pin UDIMM',page:3,
  url:'https://advdownload.advantech.com/productfile/PIS/AQD-D5V32GN56-HB/file/AQD-D5V32GN56-HB_datasheetpdf20230524163544.pdf'},
 d5b:{title:'Kingston · KF584CU40RSK2-48 · PCB 尺寸',page:2,url:'https://www.kingston.com/datasheets/KF584CU40RSK2-48.pdf'},
 d4:{title:'Advantech · AQD-D4U16GN32-SE · 288-pin UDIMM',page:3,
  url:'https://advdownload.advantech.com/productfile/PIS/AQD-D4U16GN32-SE/file/AQD-D4U16GN32-SE20200929213717.pdf'},
 so:{title:'Advantech · AQD-SD5V16GN56-SB · 262-pin SO-DIMM',page:4,
  url:'https://advdownload.advantech.com/productfile/PIS/AQD-SD5V16GN56-SB/file/AQD-SD5V16GN56-SB_240527_S16GB20240910105141.pdf'}
}
async function fixturePart(id,bytes,dy){
 const {scene,root}=await readGLB(bytes)
 const node=scene.listChildren()[0]
 need(root.listNodes().length===1&&node?.getMesh()&&new Matrix4().fromArray(node.getWorldMatrix()).equals(new Matrix4()),'内存接口量规要求已应用变换的单体')
 const primitives=node.getMesh().listPrimitives().map(prim=>{
  const m=prim.getMaterial()
  need(m?.getAlphaMode()==='OPAQUE'&&!m.getBaseColorTexture()&&prim.getMode()===4,'内存接口仅允许实体 PBR 三角面')
  const index=prim.getIndices().getArray(),position=prim.getAttribute('POSITION').getArray().slice()
  for(let j=1;j<position.length;j+=3)position[j]+=dy*.001
  return {position,index,color:m.getBaseColorFactor(),metal:m.getMetallicFactor()}
 })
 if(id==='contacts')need(primitives.length===1,'金手指含额外实体')
 return {id,primitives}
}
const define=(id,title,footprint,pins,pitch,size,w,h,y,sources,split)=>({
 id,title,footprint,version:'1.0.0',pins,pitch,size,sources,
 note:'独立双面金手指，每面 '+split+' 个，中心距左上角 '+w/2+' × '+y+' mm。配套板框与键槽另装。仅验几何，不宣称电气兼容。',
 async make(){
  const {bytes,size}=await edgeAsset(id)
  return {bytes,size,datum:[0,0,0]}
 },
 async validate(bytes){
  const {verifyInterfaces}=await import('../gauges.mjs')
  const board=await carrierAsset(id)
  const places=[await fixturePart('substrate',board.bytes,0),await fixturePart('contacts',bytes,h/2-y)]
  const plan={size:[w,h],thickness:size[2],base:'substrate',gauges:[{id:'edge',type:id,contacts:pins,pitch,owner:'contacts'}]}
  return verifyInterfaces({size:[w,h,size[2]],places},plan,0)[0]
 }
})
export const standards=[
 define('d5-udimm','DDR5 · UDIMM · 双面 288 触点','DDR5-UDIMM-288-P0.85-75x69-Edge',288,.85,[127.25,2.35,1.27],133.35,31.25,29.825,[drawings.d5,drawings.d5b],'75 + 69'),
 define('d4-udimm','DDR4 · UDIMM · 双面 288 触点','DDR4-UDIMM-288-P0.85-77x67-Edge',288,.85,[127.25,2.38,1.40],133.35,31.25,29.84,[drawings.d4],'77 + 67'),
 define('d5-sodimm','DDR5 · SO-DIMM · 双面 262 触点','DDR5-SODIMM-262-P0.50-63x68-Staggered-Edge',262,.5,[67.10,2.55,1.20],69.6,30,28.475,[drawings.so],'63 + 68'),
 {id:'d5-fbga82',title:'SK hynix · DDR5 16 Gb A-die · 82 球 FBGA',group:'semiconductor',mount:'smd',
  footprint:fbgaKey,version:'1.0.0',pins:82,pitch:.8,size:[9.5,11,.90],sources:[fbgaDrawing],
  note:'适用于 16 Gb A 版 ×4 与 ×8。焊后球径 0.525 mm。只重建外部树脂、载板与球位，不推断内部堆叠、走线和晶粒构造。',
  make:()=>fbga82(),validate:verify82},
 // Keep v1 at the front for recipes pinned to the original interface.
 {id:'d5-udimm',version:'1.1.0',title:'DDR5 · UDIMM · 双面 288 触点 · 9.35 mm 导入段',
  footprint:'DDR5-UDIMM-288-P0.85-75x69-Edge',pins:288,pitch:.85,size:[127.25,2.35,1.27],sources:udimmReferences,
  note:'HANA 第 61 页、Innodisk 第 10 页。1 脚面 75 + 69，另一面观察 69 + 75。跨槽 5.95 mm，C0.15 倒角，导入斜坡水平投影 9.35 mm。独立触点件，板体和键槽另装。每面 0.02 mm 为装配建模基准，非镀金厚度实测。',
  async make(mechanics){return (await import('./udimm-card.mjs')).makeUDIMMInsert(mechanics)},
  async validate(bytes){return (await import('./mechanical.mjs')).validateUDIMMCandidate(bytes)}}
]
