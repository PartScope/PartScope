import {Path,Shape,TubeGeometry,CatmullRomCurve3,Vector3} from 'three'
import {dieTool,paint,fillet,xy,pi,rad,turn} from './tooling.mjs'
import {impeller} from './rotor.mjs'
import {faceAndPrint} from './assembly.mjs'
import {need} from '../../util.mjs'

// BL099 with factory-installed radiator mounts. +Z intake, +Y up.
// Rib phase measured on HWCooling BL099 image 02, 113 samples at visible
// chord stations. The relief amplitude is fitted, not metrological data.
const phase=[-.973349,-.349238,.771012,.35344,.113647,-1.301131,.812765,.657073]
const wave=(r,u,side)=>{
 const x=(r-47.5)/15,h=u-.45
 const shift=phase[0]+x*(phase[1]+x*(phase[2]+x*phase[3]))+h*(phase[4]+x*(phase[5]+x*phase[6])+phase[7]*h)
 const weight=Math.sin(pi*u)**.69*Math.min(1,Math.max(0,(r-25.5)/1.2),Math.max(0,(65.06-r)/1.37))
 return .135*weight*Math.cos(2*pi*(r-29.5+shift)/3)*(side>0?1:.88)
}
const SW='BL099 charcoal mould',DARK='BL099 recessed joint',TPU='BL099 radiator pad',SLIDE='BL099 speed cap'
const styles={
 [SW]:paint('#24262c',.471),[DARK]:paint('#15171d',.544),[TPU]:paint('#1b1d22',.662),
 [SLIDE]:paint('#2c2e34',.425),'BL099 channel':paint('#202126',.543),
 'BL099 strut facet':paint('#3c3e42',.413),'BL099 wire':paint('#111218',.472),
 'BL099 rotor':paint('#202227',.406),'rotor label':paint('#21232a',.474),
 'fan label':paint('#23252e',.448),'side label':paint('#23242b',.457)
}
export const swForm={
 shape:'wings',name:'Silent Wings Pro 4 140mm PWM',sku:'BL099',
 width:140,height:140,total:25,count:7,hub:25.49,tip:65.06,wall:66.01,
 section:[15.01,16.23],blade:'BL099 rotor',label:'#202229',printDiameter:42.85,
 relief:wave,stations:142,bell
}
const rect=(x,y,w,h,r,cls=Shape)=>fillet([[x-w/2,y-h/2],[x+w/2,y-h/2],[x+w/2,y+h/2],[x-w/2,y+h/2]],r,cls)
function oblong(x,y,w,h,cls=Shape){
 const r=h/2,d=w/2-r
 const p=new cls()
 p.moveTo(x-d,y-r)
 p.lineTo(x+d,y-r)
 p.absarc(x+d,y,r,-pi/2,pi/2,false)
 p.lineTo(x-d,y+r)
 p.absarc(x-d,y,r,pi/2,pi*1.5,false)
 p.closePath()
 return p
}
function bell({revolve},f){
 // The front cap has a shallow inset disk, no exposed motor shaft.
 const h=f.hub
 revolve(f.blade,[[0,-7.89],[h-.49,-7.89],[h-.19,-7.73],[h,-7.46],[h,10.28],
  [25.36,10.87],[25.02,11.38],[24.47,11.68],[23.92,11.81],[22.32,11.81],
  [21.87,11.57],[21.65,11.29],[21.53,11.12],[0,11.12]],204)
 revolve('rotor label',[[0,11.12],[21.425,11.12],[21.425,11.19],[21.36,11.262],[0,11.262]],204)
}
function core({revolve,stamp}){
 // Funnel on the exhaust, small break and a narrow lip at the intake.
 revolve(SW,[[66.01,-9.57],[66.18,-10.46],[66.82,-11.86],[67.07,-12.17],[68.01,-12.17],
  [68.37,-11.96],[68.42,-11.67],[68.42,11.88],[68.31,12.07],[67.97,12.22],
  [66.73,12.22],[66.42,12.05],[66.17,11.64],[66.01,10.91]],264)
 revolve(DARK,[[67.49,12.22],[67.65,12.22],[67.65,12.297],[67.49,12.297]],264)
 revolve(DARK,[[67.54,-12.24],[67.75,-12.24],[67.75,-12.17],[67.54,-12.17]],264)
 // Side name plates live on the central spine, not on the clip-on corners.
 // Each face is the same actual UV surface and is printed only on order.
 stamp(SW,rect(0,68.87,52.11,1.63,.37),0,20.16,.09,0,4,6)
 stamp('side label',rect(0,69.827,32.41,.158,.051),0,7.16,.032,0,4,3)
 for(const s of [-1,1]){
  stamp(SW,rect(17.17*s,68.46,17.42,1.63,.38),11.13,2.12,.093,0,4,4)
  stamp(SW,rect(17.17*s,68.46,17.42,1.63,.38),-11.13,2.12,.093,0,4,4)
  stamp(DARK,rect(21.08*s,69.826,8.82,.135,.052),0,7.07,.037,0,4,3)
 }
}
function mounts({stamp}){
 // Each demountable corner has two filleted lips, sleeve, pad and
 // visible retention clips. The optional rubber push-in mounts are absent.
 const C=62.25,r=68.82,t=Math.asin(26.64/r)
 const edge=[[26.64,69.88,.44],[65.05,69.88,4.88],[69.88,67.44,2.22],[69.88,26.64,.44]]
 const arc=[]
 for(let i=0;i<=42;i++)arc.push([...xy(t+(pi/2-2*t)*i/42,r),.13])
 const pad=[[55.98,61.86],[61.46,56.63],[63.94,56.66],[67.79,60.47],[67.79,64.04],
   [64.34,67.79],[60.76,67.79],[56.02,63.48]]
 const ring=(shape,radius)=>{const hole=new Path().moveTo(C+radius,C)
  for(let i=1;i<=72;i++)hole.lineTo(C+radius*Math.cos(i*pi/36),C-radius*Math.sin(i*pi/36))
  hole.closePath();shape.holes.push(hole);return shape}
 // Open recesses under both lips preserve the real mounting bore.
 const slab=ring(fillet([...edge,...arc],.36),2.41)
 const pocket=[[28.35,68.25],[58.16,68.25],[53.47,61.83],[51.14,60.26],[44.88,58.56],
  [41.07,57.86],[36.16,60.76],[31.28,63.27],[28.35,65.41]]
 for(const path of [pocket,pocket.map(([x,y])=>[y,x])])slab.holes.push(fillet(path,1.43,Path))
 for(const s of [-1,1]){
  stamp(SW,slab,s*11.15,1.08,.12,0,4,5)
  const floor=ring(fillet([...edge,...arc],.36),2.39)
  stamp('BL099 channel',floor,s*10.44,.34,.055,0,4,3)
  stamp(TPU,ring(fillet(pad,.81),2.36),s*12.095,.81,.061,0,4,7)
  const flange=fillet([[26.69,69.62],[54.4,69.62],[54.4,68.64],[26.69,68.64]],.28)
  stamp(SW,flange,9.34*s,1.82,.083,0,4,3)
  const guard=fillet([[69.62,26.69],[69.62,54.4],[68.64,54.4],[68.64,26.69]],.28)
  stamp(SW,guard,9.34*s,1.82,.083,0,4,3)
 }
 stamp(SW,ring(fillet(pad,.91),2.43),0,20.55,.13,0,4,6)
 const wall=fillet([[26.73,68.27],[26.73,69.56],[64.84,69.56,3.19],[69.56,66.95,2.9],
  [69.56,26.73],[68.24,26.73],[68.24,64.87],[64.7,68.27]],.23)
 stamp(SW,wall,0,20.62,.1,0,4,5)
 for(const sx of [1,-1]){
  stamp(DARK,rect(sx*57.93,69.72,13.67,.19,.08),0,5.21,.041,0,4,3)
  stamp(SW,rect(sx*57.63,69.87,9.64,.123,.051),0,2.83,.048,0,4,3)
  stamp(SW,rect(sx*60.11,69.887,2.13,.137,.052),0,10.81,.0445,0,4,4)
  stamp(SW,rect(sx*38.61,69.785,22.58,.27,.091),0,6.98,.055,0,4,4)
 }
}

const Y=-16.67
const ruler=[
 [4.6,24.16,6.26],[7.4,25.88,6.24],[11,27.23,6.24],[15,28.25,6.15],[19,29.09,6.16],
 [23,29.77,6.1],[27,30.34,6.04],[31,30.68,6.06],[35,30.78,6.06],[39,30.62,6.08],
 [43,30.29,6.12],[47,29.89,6.13],[51,29.31,6.1],[55,28.54,6.12],[58.15,27.85,6.16]
]
function rearArm(edge1,edge2){
 const pts=ruler.map(([y,x,w])=>[-x+w*edge1,y])
 for(const [y,x,w]of [...ruler].reverse())pts.push([-x+w*edge2,y])
 return fillet(pts,1.61)
}
// Cable keeper measured in HWCooling 03. Wire bundle stays seated in the
// arm. It ends at the frame, before the external braided harness.
const route=[[11.6,21.86],[15.73,25.54],[20.48,27.16],[29.34,29.17],[38.71,30.14],[47.43,29.8],[54.84,28.77],[57.62,28.13]]
const keeper=({push,stamp})=>{
 const arc=(dx)=>route.map(([x,y])=>[x,y+dx])
 const band=(a,b)=>fillet([...arc(a),...arc(b).reverse()],1.5)
 stamp('BL099 channel',band(-3.97,3.98),-9.17,1.78,.099,0,1,4)
 stamp(SW,band(-3.97,-3.04),-10.21,2.03,.098,0,1,4)
 stamp(SW,band(3.04,3.98),-10.21,2.03,.098,0,1,4)
 for(const i of [-1.5,-.5,.5,1.5]){
  const path=new CatmullRomCurve3(arc(i*1.26).map(([x,y])=>new Vector3(x,y,-10.56)))
  push('BL099 wire',new TubeGeometry(path,42,.562,10,false))
 }
 stamp(SW,rect(32.39,30.43,3.74,4.37,.47),-11.48,.49,.077)
 stamp(SW,rect(32.39,33.03,3.76,1.58,.38),-10.86,1.52,.069)
}
function support(d){
 const {revolve,stamp}=d
 // Closed motor seat and the cylindrical outside wall only. No claims
 // about pole dimensions, winding count or fluid bearing cross section.
 revolve(SW,[[0,-11.32],[25.54,-11.32],[25.9,-10.88],[25.9,-8.49],[25.68,-8.21],[0,-8.21]],202)
 const face=new Shape().absarc(0,0,25.47,0,2*pi,false)
 face.holes.push(oblong(0,Y,22.61,4.93,Path))
 stamp(SW,face,-11.631,.622,.094,0,1,56)
 const bezel=oblong(0,Y,26.42,7.4)
 bezel.holes.push(oblong(0,Y,22.44,4.72,Path))
 stamp('BL099 channel',bezel,-12.032,.18,.031)
 const seat=oblong(0,Y,22.24,4.54)
 stamp(DARK,seat,-11.355,.07,.02)
 for(let n=0;n<4;n++){
  const angle=n*pi/2
  if(n===3){keeper(d);continue}
  stamp(SW,rearArm(-.5,.5),-9.886,3.275,.139,angle,1,4)
  stamp('BL099 strut facet',rearArm(-.17,.436),-11.625,.202,.038,angle,1,4)
 }
 for(let n=0;n<4;n++){
  const angle=n*pi/2
  // The thin inboard flange bears on the unflared section of the duct.
  const seat=[]
  for(let i=0;i<=12;i++)seat.push(xy((112.45+i*.612)*rad,65.945))
  for(let i=12;i>=0;i--)seat.push(xy((112.45+i*.612)*rad,62.88))
  stamp(SW,fillet(seat,.113),-8.991,1.01,.043,angle,1,3)
  const centre=turn([-28.99,57.34],angle)
  const body=fillet([[-24.29,59.29],[-25.08,60.69],[-31.92,57.11],[-32.67,54.39],[-30.52,53.84]],.44)
  stamp(SW,body,-9.716,2.903,.135,angle,1,5)
  stamp(DARK,new Shape().absarc(...centre,1.08,0,2*pi),-11.739,.159,.031,0,1,12)
  stamp(SW,new Shape().absarc(...centre,.599,0,2*pi),-11.871,.13,.027,0,1,12)
 }
}
function badge({stamp}){
 const r=23.86,crop=-11.36
 const a=Math.asin(crop/r),x=r*Math.cos(a)
 const lid=new Shape()
 lid.absarc(0,0,r,a,pi-a,false)
 lid.lineTo(x,crop)
 lid.closePath()
 stamp('fan label',lid,-12.013,.142,.026,0,1,96)
}
function slider({stamp}){
 // Rear photo shows the UHS end stop. The carrier, thumb recess and
 // four tiny anti-slip ridges travel as a single checked public part.
 stamp(SLIDE,oblong(-2,Y,17.71,4.13),-11.752,.654,.112)
 stamp(DARK,new Shape().absarc(-2,Y,1.52,0,2*pi,false),-12.112,.066,.014)
 for(const offset of [-5.73,-3.31,3.31,5.73]){
  stamp(SLIDE,rect(-2+offset,Y,.367,3.91,.187),-12.213,.268,.075)
 }
}
const pieces={frame:core,impeller,brace:support,cushion:mounts,hub:badge,'speed-switch':slider}
export const swSides={frame:'front',impeller:'front',brace:'back',cushion:'front',hub:'back','speed-switch':'back'}
export async function buildSW(role){
 const d=dieTool(styles)
 need(Object.hasOwn(pieces,role),'没有对应的 BL099 外观件')
 pieces[role](d,swForm)
 return faceAndPrint(await d.write(),{rear:swSides[role]==='back',part:role,f:swForm})
}
