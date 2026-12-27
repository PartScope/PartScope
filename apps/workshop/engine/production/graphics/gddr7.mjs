// Mechanical comparison for 16 Gbit, 266-ball GDDR7. No pin functions.
// X is the 14 mm axis. Origin at the seating plane. The 2 mm interruption
// comes from photo registration. Joint radius and reflow height are estimates.
import {LatheGeometry,Vector2} from 'three'
import {weld} from '@gltf-transform/functions'
import {io,readGLB} from '../../stock/shape.mjs'
import {solids} from '../solids.mjs'

export const gddr7Id='gddr7-fbga266'
export const gddr7Profile={
 id:gddr7Id,version:'1.0.0',group:'semiconductor',mount:'smd',
 title:'GDDR7 · 266 FBGA · 14 × 12 mm · 两组 7 × 19',
 footprint:'FBGA-266_14x12_P0.73x0.75_C2.0',size:[14,12,1.1],pins:266,pitch:.73,
 fit:{pitchMm:[.73,.75],centralMm:2,columns:19,rowsPerHalf:7,body:[13.93,11.93],seating:.21},
 sources:[
  {title:'Micron GDDR7 Product Brief · 封装和两个方向的节距',url:'https://assets.micron.com/adobe/assets/urn%3Aaaid%3Aaem%3A087330f6-6d71-4575-b622-cb10f20cdaf0/original/as/gddr7-product-brief.pdf',page:2},
  {title:'Samsung GDDR7 · K4VAF325ZC-SC28 正反面照片',url:'https://www.tomshardware.com/pc-components/gpus/what-is-gddr7-memory'},
  {title:'Samsung K4VAF325ZC-SC32 · 266-FBGA 规格页存档图',url:'https://i2hard.ru/upload/sprint.editor/566/iasck47tha69o0kife6g19ciju244t3j.jpg'}
 ],
 note:'SC28 样片底面数出 266 球，中央两排中心距按照片估读 2 mm。包络和节距取同规格 GDDR7 参考，焊后外径、高度、塑封层厚为估计。未指定网络。'
}
export async function makeGddr7(){
 const {add,rect,write}=solids()
 // A reflowed joint has flattened ends, two wetting radii, and a convex waist.
 const contour=[[0,0],[.129,0],[.161,.015],[.192,.059],[.202,.105],[.192,.151],[.161,.195],[.129,.21],[0,.21]]
 const bump=new LatheGeometry(contour.map(a=>new Vector2(...a)),12).rotateX(Math.PI/2)
 const alloy=[[.63,.61,.565],.93,.285]
 for(const d of [-1,1])for(let r=0;r<7;r++)for(let c=-9;c<=9;c++){
  add('post-reflow alloy',bump.clone().translate(c*.73,d*(1+r*.75),.0),alloy)
 }
 bump.dispose()
 rect('organic substrate',0,0,.300,14,12,.18,.038,[[.013,.031,.025],.015,.49])
 rect('mould compound',0,0,.745,13.93,11.93,.71,.084,[[.031,.03,.035],.01,.635])
 const item=await write()
 const {doc}=await readGLB(item.bytes)
 await doc.transform(weld())
 return {...item,bytes:Buffer.from(await io().writeBinary(doc))}
}
