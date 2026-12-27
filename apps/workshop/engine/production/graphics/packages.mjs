// Reusable stock. X right and Y down on the populated board, z=0 at the
// solder mask. Lettering, contacts on the PCB and board orientation are
// separate operations. No speculative through-board pin tails.
import {Shape,Path,Vector2,ExtrudeGeometry,LatheGeometry} from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {weld} from '@gltf-transform/functions'
import {io,readGLB} from '../../stock/shape.mjs'
import {solids} from '../solids.mjs'
import {need} from '../../util.mjs'
const materials={
 mould:[[.029,.029,.035],.051,.64],
 ferrite:[[.28,.257,.183],.019,.59],
 copper:[[.824,.417,.199],.95,.266],
 polymer:[[.015,.016,.019],.018,.50],
 'LCP guides':[[.012,.014,.017],.021,.45],
 'tin terminal':[[.715,.704,.659],.89,.326],
 pin:[[.729,.701,.643],.92,.263],
 aluminium:[[.557,.544,.521],.866,.405],
 nickel:[[.517,.51,.488],.935,.231]
}
function rounded(x,y,w,h,r){
 const s=new Shape()
 s.moveTo(x-w/2+r,y+h/2);s.lineTo(x+w/2-r,y+h/2);s.quadraticCurveTo(x+w/2,y+h/2,x+w/2,y+h/2-r)
 s.lineTo(x+w/2,y-h/2+r);s.quadraticCurveTo(x+w/2,y-h/2,x+w/2-r,y-h/2)
 s.lineTo(x-w/2+r,y-h/2);s.quadraticCurveTo(x-w/2,y-h/2,x-w/2,y-h/2+r)
 s.lineTo(x-w/2,y+h/2-r);s.quadraticCurveTo(x-w/2,y+h/2,x-w/2+r,y+h/2)
 s.closePath()
 return s
}
function form(){
 const {poly,add,write}=solids()
 const block=(name,x,y,z,w,d,h,r=.045)=>{
  add(name,new RoundedBoxGeometry(w,d,h,2,Math.min(w,d,h,r*2)*.499).translate(x,-y,z+h/2),materials[name])
 }
 const slab=(name,s,z,h,r=.024,t=r)=>{
  const body=new ExtrudeGeometry(s,{depth:h-2*t,bevelEnabled:true,bevelThickness:t,bevelSize:r,bevelOffset:-r,bevelSegments:4,curveSegments:7})
  add(name,body.translate(0,0,z+t),materials[name])
 }
 const turn=(name,points,n=64)=>{
  const g=new LatheGeometry(points.map(p=>new Vector2(...p)),n).rotateX(Math.PI/2)
  add(name,g,materials[name])
 }
 const finish=async()=>{
  const item=await write()
  const {doc}=await readGLB(item.bytes)
  await doc.transform(weld())
  return {...item,bytes:Buffer.from(await io().writeBinary(doc))}
 }
 return {add,poly,turn,slab,block,finish}
}
// Holtek HT32F52342 / 52 data sheet Rev 1.60, p.44. Dimensions in mm.
// One extruded gull-wing strip per lead, 0.22 wide, ~0.14 thick.
export function lqfp48(){
 const {slab,add,finish}=form()
 const lid=rounded(0,0,7,7,.18)
 const dot=new Path()
 dot.absarc(-2.77,-2.68,.192,0,2*Math.PI,true);lid.holes.push(dot)
 slab('mould',lid,.1,1.4,.122,.585)
 // A shallow moulded dimple is a blind pocket with a floor.
 slab('mould',rounded(-2.77,-2.68,.70,.70,.22),.101,1.30,.012,.014)
 const lead=new Shape()
 lead.moveTo(3.41,.87);lead.lineTo(3.668,.87)
 lead.bezierCurveTo(3.872,.87,3.914,.739,3.94,.57)
 lead.lineTo(3.97,.307);lead.quadraticCurveTo(3.99,.14,4.123,.14)
 lead.lineTo(4.50,.14);lead.lineTo(4.50,0);lead.lineTo(4.123,0)
 lead.quadraticCurveTo(3.868,0,3.835,.291)
 lead.lineTo(3.8,.554);lead.quadraticCurveTo(3.78,.731,3.668,.731)
 lead.lineTo(3.41,.731);lead.closePath()
 for(let face=0;face<4;face++)for(let i=0;i<12;i++){
  const g=new ExtrudeGeometry(lead,{depth:.199,bevelEnabled:true,bevelSize:.0105,bevelOffset:-.0105,bevelSegments:2,bevelThickness:.0105,curveSegments:5})
  g.rotateX(Math.PI/2).translate(0,.0995+(i-5.5)*.5,0).rotateZ(face*Math.PI/2)
  add('tin terminal',g,materials['tin terminal'])
 }
 return finish()
}
// Mounted exterior only. The foot obscures both terminations on this sample.
// A round drawn case, its circumferential crimp and a non-flat rolled lip.
export function can63(){
 const {slab,turn,finish}=form()
 const pad=new Shape()
 const q=[[-3.15,-2.43],[-2.43,-3.15],[3,-3.15],[3.15,-3],[3.15,3],[3,3.15],[-2.43,3.15],[-3.15,2.43]]
 pad.moveTo(...q[0]);q.slice(1).forEach(p=>pad.lineTo(...p));pad.closePath()
 slab('polymer',pad,0,.68,.072,.068)
 turn('polymer',[[0,.659],[2.89,.659],[2.99,.75],[3.035,.84],[3.036,1.096],[2.92,1.19],[0,1.19]])
 turn('aluminium',[[0,1.057],[2.948,1.057],[3.056,1.094],[3.116,1.16],[3.144,1.246],
  [3.149,1.297],[3.12,1.355],[3.065,1.386],[2.948,1.415],[2.904,1.462],[2.891,1.5],
  [2.904,1.555],[2.948,1.595],[3.048,1.642],[3.106,1.696],[3.143,1.761],[3.15,1.826],
  [3.15,6.806],[3.131,6.899],[3.097,6.968],[3.018,7.043],[2.901,7.088],[2.809,7.1],[0,7.1]])
 return finish()
}
function pole(f,x,y){
 const loops=[[.23,.236],[5.17,.236],[5.41,.222],[5.57,.145]]
 const vertices=loops.flatMap(([z,w])=>[[-w,w],[w,w],[w,-w],[-w,-w]].map(([dx,dy])=>[x+dx,-y+dy,z]))
 const faces=[[0,1,2,3],[15,14,13,12]]
 for(let j=0;j<12;j+=4)for(let a=0;a<4;a++){
  const b=(a+1)%4
  faces.push([j+a,j+4+a,j+4+b,j+b])
 }
 f.poly('pin',vertices,faces,materials.pin)
}
// Three poles, two shoulders flanking a central opening. The closed side
// faces north. A 90° clockwise mount points the same wall towards +X.
export function bank3(){
 const f=form()
 const wall=(...args)=>f.block('LCP guides',...args)
 wall(0,0,0,9.31,3.90,1.235,.125)
 wall(0,-1.663,1.205,9.31,.574,4.765,.071)
 for(const d of [-1,1]){
  wall(d*4.279,0,1.21,.752,3.9,4.76,.071)
  wall(d*2.686,1.662,1.21,2.713,.576,1.24)
  wall(d*2.686,1.662,4.331,2.713,.576,1.639)
  wall(d*1.595,1.662,2.42,.533,.576,1.947)
  wall(d*3.758,1.662,2.42,.55,.576,1.947)
  wall(d*3.678,-.755,1.211,.478,1.27,1.927,.061)
 }
 wall(0,-2.147,2.45,6.13,.516,2.17,.09)
 for(const x of [-2,0,2])pole(f,x,0)
 return f.finish()
}
// Twelve visible metallic tips. This is the populated MT1 end of the PCB,
// not the adjacent unoccupied 2×6 footprint or the blank P6 power site.
export function bank12(){
 const f=form()
 const wall=(...args)=>f.block('LCP guides',...args)
 wall(0,0,0,15.48,6.26,1.24,.129)
 wall(0,-2.812,1.205,15.48,.636,4.765,.087)
 wall(0,2.822,1.205,15.48,.616,1.07)
 wall(0,2.822,2.211,7.66,.616,3.759,.072)
 for(const d of [-1,1]){
  wall(d*7.348,0,1.195,.784,6.26,4.775,.075)
  wall(d*6.143,2.822,2.214,1.769,.616,3.756,.073)
  wall(d*6.69,1.746,1.206,.716,.63,2.87,.081)
  for(let j=0;j<6;j++)pole(f,-5+j*2,d)
 }
 return f.finish()
}
// Bare mechanical envelope of the exposed folded-tab type, calibrated
// from the WATERFORCE sample. The 9.51 mm pad envelope is independent of
// the board-specific orientation and of the R10/R22 screen on the face.
export function foldedChoke(){
 const f=form(),top=4.556
 f.slab('mould',rounded(0,0,9.51,7.34,.455),.112,4.253,.109,.117)
 f.slab('ferrite',rounded(0,0,9.508,7.338,.482),4.337,top-4.337,.078,.066)
 for(const sign of [-1,1]){
  const tip=sign===1?6.825:6.175
  // Constant strip width through the two 90-degree bends. Tin does not
  // blanket the visible slit or the freshly cut perimeter of the copper.
  const lead=new Shape()
  lead.moveTo(4.634,2.827);lead.lineTo(4.891,2.827)
  lead.bezierCurveTo(5.165,2.827,5.311,2.673,5.311,2.429)
  lead.lineTo(5.311,.48);lead.quadraticCurveTo(5.311,.261,5.536,.261)
  lead.lineTo(tip,.261);lead.lineTo(tip,0);lead.lineTo(5.539,0)
  lead.bezierCurveTo(5.24,0,5.05,.179,5.05,.483)
  lead.lineTo(5.05,2.394);lead.quadraticCurveTo(5.05,2.566,4.88,2.566)
  lead.lineTo(4.634,2.566);lead.closePath()
  const g=new ExtrudeGeometry(lead,{depth:3.41,bevelEnabled:true,bevelSize:.025,
   bevelOffset:-.025,bevelSegments:3,bevelThickness:.025,curveSegments:9})
  g.rotateX(Math.PI/2).translate(0,1.705,0)
  if(sign<0)g.rotateZ(Math.PI)
  f.add('copper',g,materials.copper)
  f.block('tin terminal',sign*(5.473+tip-.091)*.5,0,.249,tip-5.564,3.15,.054,.021)
  f.block('tin terminal',sign*5.311,0,.471,.049,3.155,1.961,.018)
 }
 return f.finish()
}
export const packageFactories={'choke-window-951-734':foldedChoke,'lqfp48-7x7-p050':lqfp48,'can-smd-d63-h71':can63,'header-3p-p20-window':bank3,'header-2x6-p20-keyed':bank12}
export function makePackage(id){
 need(Object.hasOwn(packageFactories,id),'未知公共封装 '+id)
 return packageFactories[id]()
}
