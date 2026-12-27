import {tiDml} from './dml.mjs'
import {m2Standards} from './m2-edge.mjs'
import {readGLB} from '../../stock/shape.mjs'
import {need} from '../../util.mjs'
import {edge1C,sata22,sff8639} from './connectors.mjs'

const snia=(title,id,page)=>({title,url:'https://members.snia.org/document/dl/'+id,page})
const serial=[
 snia('SFF-8223 · Serial connector location, figs 3-1 / 3-2',25855,10),
 snia('SFF-8201 · 2.5 in drive form factor, table 3-1',25851,8)
]
const items=[
 {
  id:'sff-ta-1002-1c',title:'EDSFF 1C · x4 · 双面 28 + 28 金手指',
  footprint:'SFF-TA-1002-1C-56-GOLD-DEVICE',pins:56,pitch:.6,size:[7.5,18.48,1.57],make:edge1C,
  sources:[
   snia('SFF-TA-1002 1.6a · Card edge, figs 5-35 / 5-36 / 5-40',27231,48),
   snia('SFF-TA-1009 4.1a · EDSFF x4 pinout, table 5-3',26837,20),
   snia('SFF-TA-1006 2.0 · E1.S dimensions, table 5-3',26956,17),
   snia('SFF-TA-1007 1.3 · E1.L dimensions, table 5-1',26644,13),
   snia('SFF-TA-1008 3.0a · E3.S and E3.L, figs 5-3 / 5-5',26716,16)
  ],
  fixture:[118.75,33.75,9.5,'front',12.415,0]
 },
 {
  id:'sff-8639',title:'U.2 · SFF-8639 · 28 + 40 混合节距设备插头',
  footprint:'SFF-8639-68-DEVICE-PLUG',pins:68,pitch:1.27,size:[7.1,42.73,5.05],make:sff8639,
  sources:[
   snia('SFF-TA-8639 2.2 · Device free plug, figs 5-1 to 5-4',26489,15),
   snia('SFF-TA-8639 2.2 · Numbering and contact mating, table 6-1',26489,23),
   ...serial
  ],
  fixture:[100.5,69.85,15,'back',39.725,-4.58]
 },
 {
  id:'sata-22',title:'SATA · 7 + 15 双 L 形设备插头',
  footprint:'SATA-22-7P15P-DEVICE-PLUG',pins:22,pitch:1.27,size:[7.1,42.73,5.05],make:sata22,
  sources:[
   {title:'FIT LD1122F-S07L6 · 22-contact device plug · sheet 1',
    url:'https://www.fit-foxconn.com/w73/fit/image/Products/Drawing/Drawing/LD1122F-S07L6_20150112183910.pdf',page:1},
   ...serial
  ],
  fixture:[100.3,69.85,7,'back',39.725,-.58]
 }
]
async function fixtureTest(spec,fixture,bytes){
 // Lazy import avoids making assembly depend on itself via the registry.
 const [{worldGeometry,transformOf},{verifyInterfaces}]=await Promise.all([import('../assembly.mjs'),import('../gauges.mjs')])
 const [width,height,thickness,side,y,z]=fixture
 const {scene}=await readGLB(bytes),nodes=scene.listChildren()
 need(nodes.length===1&&nodes[0].getMesh()&&!nodes[0].listChildren().length,'标准接口须为单体库件')
 const node=nodes[0],mat=transformOf({width,height},{side,angle:'0',x:width-spec.size[0]/2,y,z})
 need(node.getMatrix().every((v,i)=>Math.abs(v-(i%5===0?1:0))<1e-7),'库件尚未统一到设备基准')
 const primitives=node.getMesh().listPrimitives().map(p=>worldGeometry(p,mat))
 const gauge={id:spec.id,owner:'device',type:spec.id,contacts:spec.pins,pitch:spec.pitch}
 const size=[width,height]
 const model={size,places:[{id:gauge.owner,primitives}]}
 return verifyInterfaces(model,{size,thickness,gauges:[gauge]},0)[0]
}
export const standards=[tiDml,...m2Standards,...items.map(({fixture,...spec})=>({
 ...spec,group:'connector',mount:'other',version:'1.0.0',
 validate:bytes=>fixtureTest(spec,fixture,bytes)
}))]
