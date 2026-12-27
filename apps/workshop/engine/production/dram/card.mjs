import {ExtrudeGeometry,Shape,Path} from 'three'
import {solids} from '../solids.mjs'
import {need} from '../../util.mjs'

// Millimetres. X increases on the side containing the first terminal.
// The top edge is at Y=0 and the longest part of the mating edge at Y=H.
// Sources are listed with the tests. Nominal stack includes both lands.
const profiles={
 'd5-udimm':{W:133.35,H:31.25,thickness:1.27,key:68.10,keyRadius:.75,keyDepth:3.85,flare:.35,
  side:[[17.6,14.6],[11,8]],latch:2.1,lip:.5,ramps:[35.65,45.85,101.10,111.30],
  pitch:.85,banks:[75,69],first:3.35,resume:72.2,width:.60,top:2.6,tail:.25,corner:1.5,bottom:.8,hole:[1.75,3.5]},
 'd4-udimm':{W:133.35,H:31.25,thickness:1.40,key:72.25,keyRadius:.75,keyDepth:3.80,flare:.30,
  side:[[17.6,14.6],[11,8]],latch:2.1,lip:.5,ramps:[32.68,42.03,97.28,106.63],
  pitch:.85,banks:[77,67],first:3.35,resume:73.9,width:.60,top:2.6,tail:.22,corner:1.25,bottom:.6,hole:[1.9,2.2]},
 'd5-sodimm':{W:69.6,H:30,thickness:1.20,key:33.55,keyRadius:.5,keyDepth:4,flare:.25,
  side:[[22,18]],latch:1.75,lip:0,stagger:.25,
  pitch:.5,banks:[63,68],first:1.425,resume:34.425,width:.35,top:2.80,tail:.25,corner:0,bottom:0,hole:[1.10,6]}
}
export function specification(type){
 return structuredClone(need(profiles[type],'未登记的内存金手指类型 '+type))
}

const pi=Math.PI
const core=[[.165,.071,.032],.12,.52]
const colour={black:[[.014,.017,.020],.15,.5],green:[[.008,.082,.038],.15,.5],blue:[[.012,.04,.101],.15,.48]}
function contour(x,y){
 const shape=new Shape()
 shape.moveTo(x,-y)
 const line=(u,v)=>shape.lineTo(u,-v)
 function arc(cx,cy,r,a,b,n=10){
  for(let i=1;i<=n;i++){
   const angle=a+(b-a)*(i/n)
   line(cx+r*Math.cos(angle),cy+r*Math.sin(angle))
  }
 }
 return {shape,line,arc}
}
function lead(d,x){
 if(!d.ramps)return 0
 const [a,b,c,e]=d.ramps
 return d.lip*Math.min(1,Math.max(0,(b-x)/(b-a),(x-c)/(e-c)))
}
function oneLand(x,d){
 const a=x-d.width/2,b=x+d.width/2,top=d.H-d.top
 const r=d.stagger||d.key>70?0:.126
 const {shape,line,arc}=contour(a,top+r)
 if(r)arc(a+r,top+r,r,pi,pi*1.5,5)
 line(b-r,top)
 if(r)arc(b-r,top+r,r,-pi*.5,0,5)
 line(b,d.H-d.tail-lead(d,b))
 line(a,d.H-d.tail-lead(d,a))
 shape.closePath()
 return shape
}
// One separate reusable solid assembled as a single paired edge insert.
// Front and back are independent arrays. No force-fitting or clone stretch.
export async function edgeAsset(type){
 const d=specification(type)
 const {solid,write}=solids()
 for(const face of [1,-1]){
  for(let k=0;k<2;k++)for(let i=0;i<d.banks[k];i++){
   const x=(k?d.resume:d.first)+d.pitch*i+(face>0?0:(d.stagger||0))
   solid('gold',oneLand(x,d),.02,face*(d.thickness/2-.01))
  }
 }
 return write()
}
function perimeter(d,bevel){
 const {W,H,key:keyX,keyDepth,keyRadius:r,flare:R,corner:top,bottom:bot,latch:a,lip:b}=d
 const {shape,line,arc}=contour(top,0)
 line(W-top,0)
 if(top){
  if(bevel)line(W,top)
  else arc(W-top,top,top,-pi/2,0)
 }
 // Each window has separate upper and lower fillets at the clip seat.
 const t=.54
 for(const [q,v]of d.side){
  line(W,H-q);line(W-a+t,H-q);arc(W-a+t,H-q+t,t,-pi/2,-pi,7)
  line(W-a,H-v-t);arc(W-a+t,H-v-t,t,-pi,-pi*1.5,7);line(W,H-v)
 }
 line(W,H-b-bot)
 if(bot)arc(W-bot,H-b-bot,bot,0,pi/2,10)
 if(d.ramps){line(d.ramps[3],H-b);line(d.ramps[2],H)}
 line(keyX+r+R,H)
 arc(keyX+r+R,H-R,R,pi/2,pi,8)
 line(keyX+r,H-keyDepth+r)
 arc(keyX,H-keyDepth+r,r,0,-pi,28)
 line(keyX-r,H-R)
 arc(keyX-r-R,H-R,R,0,pi/2,8)
 if(d.ramps){line(d.ramps[1],H);line(d.ramps[0],H-b)}
 line(bot,H-b)
 if(bot)arc(bot,H-b-bot,bot,pi/2,pi)
 for(const [q,v]of [...d.side].reverse()){
  line(0,H-v);line(a-t,H-v);arc(a-t,H-v-t,t,pi/2,0,7)
  line(a,H-q+t);arc(a-t,H-q+t,t,0,-pi/2,7);line(0,H-q)
 }
 line(0,top)
 if(top&&!bevel)arc(top,top,top,pi,1.5*pi)
 shape.closePath()
 return shape
}
// A direct renderer gets its carrier drawing from the same cutter as the
// checked GLB. The inset is the stock's centre, not a guessed pad height.
export function carrierDrawing(type,{corner}={}){
 const d=specification(type)
 if(corner==='square'){
  need(type==='d5-udimm','直角上缘仅已核对 DDR5 UDIMM')
  d.corner=.18
 }
 const perimeterMM=perimeter(d,corner==='bevel'||type==='d4-udimm').getPoints().map(p=>[p.x,-p.y])
 while(perimeterMM.length>1&&Math.hypot(perimeterMM.at(-1)[0]-perimeterMM[0][0],perimeterMM.at(-1)[1]-perimeterMM[0][1])<1e-7)perimeterMM.pop()
 return {...d,inset:(d.top+d.tail)/2,face:d.thickness/2-.02,perimeterMM}
}
export async function carrierAsset(type,{mask='black',corner,holes,lands=[]}={}){
 const d=specification(type)
 if(corner==='square'){
  need(type==='d5-udimm','直角上缘仅已核对 DDR5 UDIMM')
  d.corner=.18
 }
 const stock=solids(),skin=d.thickness/2-.02
 need(Object.hasOwn(colour,mask),'未登记内存阻焊颜色')
 const shape=perimeter(d,corner==='bevel'||type==='d4-udimm')
 const bores=holes||[d.hole[0],d.W-d.hole[0]].map(x=>({x,y:d.H-d.hole[1],r:.75}))
 for(const {x,y,r}of bores){
  const drill=new Path(),radius=(r+.005)/Math.cos(pi/52)
  need(x>radius&&x<d.W-radius&&y>radius&&y<d.H-radius&&r>.10&&r<2,'内存开孔的半径或位置异常')
  drill.absarc(x,-y,radius,0,pi*2,false)
  shape.holes.push(drill)
  const annulus=new Shape()
  annulus.absarc(x,-y,radius+.115,0,pi*2,false)
  annulus.holes.push(drill)
  for(const face of [1,-1])stock.solid('plated rim',annulus,.008,face*(skin+.004),[[.38,.30,.195],.68,.42])
 }
 for(const {x,y,r,side,shape:form='disc'}of lands){
  need(x>r&&x<d.W-r&&y>r&&y<d.H-d.top-r,'测试点在板框外或接触区内')
  need(!bores.some(p=>Math.hypot(x-p.x,y-p.y)<p.r+r+.13),'测试点遮盖定位孔')
  need(d.side.every(([a,b])=>y+r<d.H-a||y-r>d.H-b||Math.min(x,d.W-x)>d.latch+r),'测试点覆盖锁扣槽')
  if(form==='disc'){
   stock.circle('gold',x,y,(side==='front'?1:-1)*(skin+.006),2*r,.012)
  }else{
   const pad=new Shape(),opening=new Path()
   if(form==='ring')pad.absarc(x,-y,r,0,pi*2,false)
   else {pad.moveTo(x-r,-y-r);pad.lineTo(x-r,-y+r);pad.lineTo(x+r,-y+r);pad.lineTo(x+r,-y-r);pad.closePath()}
   if(form!=='solid-square'){
    opening.absarc(x,-y,r*.49,0,pi*2,false)
    pad.holes.push(opening)
   }
   stock.solid('gold',pad,.012,(side==='front'?1:-1)*(skin+.006))
  }
 }
 const body=new ExtrudeGeometry(shape,{depth:skin*2,bevelEnabled:false,curveSegments:27}).translate(0,0,-skin)
 for(const [id,face]of [['front',1],['back',-1]])stock.add('mask-'+id,body.clone(),colour[mask],([j],v,n)=>n[3*j+2]*face>.9)
 stock.add('exposed laminate',body,core,([j],v,n)=>Math.abs(n[j*3+2])<.9)
 return stock.write()
}
