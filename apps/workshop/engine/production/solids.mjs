import {StockMesh} from '../stock/shape.mjs'
import {Shape,ExtrudeGeometry,BufferGeometry,Float32BufferAttribute,Path,CylinderGeometry} from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {need} from '../util.mjs'

// Board coordinates are in mm, positive Y down on the keyed reference photo.
// StockMesh centers the body once. No scaling is allowed at assembly time.
export function solids(){
 const stock=new StockMesh()
 function add(name,g,style,keep){
  const a=g.attributes.position.array,n=g.attributes.normal.array
  const all=g.index?.array||Uint32Array.from({length:a.length/3},(_,i)=>i)
  const indices=[]
  for(let i=0;i<all.length;i+=3){
   const j=all[i],k=all[i+1],l=all[i+2]
   if(!keep||keep([j,k,l],a,n))indices.push(j,k,l)
  }
  if(indices.length)stock.add(name,a,n,indices,style)
  g.dispose()
 }
 function solid(name,s,depth,z=0,style,keep){
  const g=new ExtrudeGeometry(s,{depth,bevelEnabled:false,curveSegments:28,steps:1}).translate(0,0,z-depth/2)
  add(name,g,style,keep)
 }
 function rect(name,x,y,z,w,h,d,r,style){
  const g=new RoundedBoxGeometry(w,h,d,3,Math.min(r,Math.min(w,h,d)*.485)).translate(x,-y,z)
  add(name,g,style)
 }
 function circle(name,x,y,z,diameter,d,style){
  add(name,new CylinderGeometry(diameter/2,diameter/2,d,48).rotateX(Math.PI/2).translate(x,-y,z),style)
 }
 function poly(name,vertices,faces,style){
  const pts=[]
  for(const face of faces)for(let j=1;j<face.length-1;j++)for(const i of [face[0],face[j],face[j+1]])pts.push(...vertices[i])
  const g=new BufferGeometry().setAttribute('position',new Float32BufferAttribute(pts,3))
  g.computeVertexNormals();add(name,g,style)
 }
 return {add,solid,rect,poly,circle,write:()=>stock.write()}
}
function profile(x,y){
 const s=new Shape()
 s.moveTo(x,-y)
 const line=(x,y)=>s.lineTo(x,-y)
 const arc=(cx,cy,r,a,b,n=24)=>{
  for(let i=1;i<=n;i++){
   const t=a+(b-a)*i/n
   line(cx+Math.cos(t)*r,cy+Math.sin(t)*r)
  }
 }
 return {s,line,arc}
}
const mask={black:[[.014,.018,.022],.2,.38],blue:[[.012,.04,.101],.21,.38],green:[[.009,.066,.041],.19,.4]}
const core=[[.145,.091,.043],.14,.55]
const dielectric=[[.025,.071,.054],.19,.41]
const pi=Math.PI
// PCI Express M.2 1.0 §2.3.5, figures 15–19. Gold datums are face-specific.
export async function moduleCard(L,key='M',colour='black',{separate=false,drills=[]}={}){
 need([30,42,60,80,110].includes(L)&&['M','BM','B'].includes(key)&&Object.hasOwn(mask,colour),'未知的 M.2 板型')
 const {add,solid,poly,write}=solids()
 const sockets=[...(key.includes('B')?[5.375]:[]),...(key.includes('M')?[17.125]:[])]
 const lip=L-.24,flag=.38-.24*Math.tan(20*pi/180),top=1.075,bottom=20.925
 const {s,line,arc}=profile(.32,0)
 line(L-4,0);line(L-4,top-.5)
 arc(L-3.5,top-.5,.5,pi,pi/2)
 line(lip,top)
 for(const y of sockets){
  line(lip,y-.6);line(L-2.9,y-.6)
  arc(L-2.9,y,.6,-pi/2,-pi*1.5,50)
  line(lip,y+.6)
 }
 line(lip,bottom);line(L-3.5,bottom)
 arc(L-3.5,bottom+.5,.5,-pi/2,-pi)
 line(L-4,22);line(.32,22);arc(.32,21.68,.32,pi/2,pi)
 line(0,12.75);arc(0,11,1.75,pi/2,-pi/2,96)
 line(0,.32);arc(.32,.32,.32,pi,1.5*pi)
 s.closePath()
 for(const {x,y,r:clearance} of drills){
  // Zones specify a minimum unobstructed gauge. Leave 8 µm of radial
  // clearance and circumscribe the polygon so none of its chords cuts it.
  const r=(clearance+.008)/Math.cos(pi/56)
  need(x>r&&x<L-4-r&&y>r&&y<22-r&&r>.06&&r<3,'板上孔超出可加工范围')
  const hole=new Path()
  hole.absarc(x,-y,r,0,pi*2,false)
  s.holes.push(hole)
  for(const face of [1,-1]){
   const land=new Shape()
   land.absarc(x,-y,r+.115,0,pi*2,false)
   land.holes.push(hole)
   solid('gold',land,.02,.39*face)
  }
 }
 const board=new ExtrudeGeometry(s,{depth:.76,curveSegments:36,steps:1,bevelEnabled:false}).translate(0,0,-.38)
 for(const [id,side] of [['front',1],['back',-1]])add('mask-'+id,board.clone(),mask[colour],([j],p,n)=>n[j*3+2]*side>.9)
 add('milled laminate',board,core,(ids,p,n)=>Math.abs(n[ids[0]*3+2])<.9&&!ids.every(i=>Math.abs(p[3*i]-lip)<.00005))
 let first=top
 for(const end of [...sockets.map(y=>y-.6),bottom]){
  // Two open-sided lead-in chamfers. No coincident ends against the laminate.
  const section=[[lip,-.38],[L,-flag],[L,flag],[lip,.38]]
  const pts=[end,first].flatMap(y=>section.map(([x,z])=>[x,-y,z]))
  poly('edge chamfer',pts,[[0,1,2,3],[7,6,5,4],[0,4,5,1],[1,5,6,2],[2,6,7,3]],core)
  first=end+1.2
 }
 const contacts=separate?solids():{solid}
 // StockMesh centres each separate body. Generate interchangeable fingers
 // on the 2230 datum, independent of the card length, before Float32
 // tessellation. The board, chamfer and retention lands always use L.
 const contactDatum=separate?30:L
 let count=0
 for(const face of [1,-1]){
  for(let pin=face===1?1:2;pin<=75;pin+=2){
   if(key.includes('M')&&pin>=59&&pin<=66||key.includes('B')&&pin>=12&&pin<=19)continue
   // PCI Express M.2 1.0 p.39 figures 16/17 dimension the inner
   // termination from the board edge. The toe setback is inside this span.
   const y=1.75+(pin-1)*.25,depth=face>0?2:2.5
   const a=contactDatum-depth,b=contactDatum-.27,h=.175,r=.032
   const q=profile(a+r,y-h)
   q.line(b-r,y-h);q.arc(b-r,y-h+r,r,-pi/2,0,5)
   q.line(b,y+h-r);q.arc(b-r,y+h-r,r,0,pi/2,5)
   q.line(a+r,y+h);q.arc(a+r,y+h-r,r,pi/2,pi,5)
   q.line(a,y-h+r);q.arc(a+r,y-h+r,r,pi,pi*1.5,5)
   q.s.closePath()
   contacts.solid('gold',q.s,.02,.39*face);count++
  }
  const radius=face>0?2.75:3
  const q=profile(0,11-radius)
  // Backside (fig. 17) is a D-shaped land. The arc centre sits 1 mm
  // inside the card; only the smaller topside arc is concentric.
  if(face<0)q.line(1,11-radius)
  q.arc(face<0?1:0,11,radius,-pi/2,pi/2,100)
  if(face<0)q.line(0,11+radius)
  q.line(0,12.75);q.arc(0,11,1.75,pi/2,-pi/2,96)
  q.s.closePath();solid('gold',q.s,.02,.39*face)
 }
 need(count===(key==='BM'?59:67),'金手指数量异常')
 return separate?{board:await write(),contacts:await contacts.write()}:write()
}

// Reusable exterior package bodies. Ball maps and hidden die stacks are
// separate evidence, never invented as regular arrays under every package.
export async function packageBody(size,{style='fbga',dot='none',substrate,band,colour}={}){
 const [w,h,d]=size
 need(size.every(n=>Number.isFinite(n)&&n>=.025&&n<450),'封装边界无效')
 const {rect,circle,solid:stockFoil,write}=solids()
 const a=Math.min(w,h),r=Math.min(.09,a*.045,d*.14)
 if(style==='fbga'){
  const base=substrate??Math.min(.21,d*.26)
  need(base>0&&base<d*.58,'基板厚度无效')
  rect('laminate',0,0,-d/2+base/2,w,h,base,r*.43,dielectric)
  const inset=Math.min(.12,a*.022)
  rect('mould compound',0,0,base/2,w-inset*2,h-inset*2,d-base,r,[[.022,.024,.027],.06,.57])
 }else if(style==='mould'){
  rect('charcoal',0,0,0,w,h,d,r)
 }else if(['choke','ceramic','resistor','jumper'].includes(style)){
  const t=band??Math.min(w*.205,h*.32)
  need(t>=.02&&t<w*.5,'端电极宽度无效')
  const lead=style==='choke'?'nickel':'pin'
  if(style==='choke'){
   const f=Math.min(.12,d*.13)
   rect('ferrite',0,0,f/2,w,h,d-f,r)
   for(const s of [-1,1])rect(lead,s*(w-t)/2,0,(f-d)/2,t,h*.84,f,r*.4)
  }else{
   const b=style==='ceramic'?'ceramic':style==='jumper'?'pin':'dark'
   const q=Math.min(.022,d*.075)
   rect(b,0,0,0,w-t*1.9,h-q,d-q,r*.55,colour)
   for(const s of [-1,1])rect(lead,s*(w-t)/2,0,0,t,h,d,r*.7)
  }
 }else if(style==='foil'){
  const radius=Math.min(1.03,w*.12,h*.12)
  const {s,line,arc}=profile(radius,0)
  line(w-radius,0);arc(w-radius,radius,radius,-pi/2,0)
  line(w,h-radius);arc(w-radius,h-radius,radius,0,pi/2)
  line(radius,h);arc(radius,h-radius,radius,pi/2,pi)
  line(0,radius);arc(radius,radius,radius,pi,pi*1.5);s.closePath()
  stockFoil('coated foil',s,d,0,colour||[[.013,.013,.015],.28,.39])
 }else throw Error('没有该外形的机械模板')
 if(dot!=='none'){
  const diameter=Math.min(.47,a*.083),inset=diameter*1.36
  circle('mark',(dot.endsWith('r')?1:-1)*(w/2-inset),(dot.startsWith('b')?1:-1)*(h/2-inset),d/2+.001,diameter,.002)
 }
 return write()
}
