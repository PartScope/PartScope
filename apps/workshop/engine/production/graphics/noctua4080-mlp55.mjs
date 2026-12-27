// PowerPAK MLP55-31L. Datum is the top-readable part on an upright PCB.
// Working from DWG 6025 (bottom view) requires an X mirror before placement.
// Pin 33 in section 2 is the small GL land. DWG 66944 is a PCB land pattern:
// its stencil numbers are not a second electrical pin assignment.
import {Shape,Path,ExtrudeGeometry} from 'three'
import {weld} from '@gltf-transform/functions'
import {solids} from '../solids.mjs'
import {readGLB,io} from '../../stock/shape.mjs'
const source='https://www.vishay.com/docs/76585/sic639.pdf'
const tin=[[.654,.626,.571],.92,.273]
const mould=[[.026,.024,.027],.024,.654]
function loop(points){
 const shape=new Shape()
 shape.moveTo(points[0][0],-points[0][1])
 for(const [x,y] of points.slice(1))shape.lineTo(x,-y)
 return shape.closePath(),shape
}
function sidePin(n,u,v,facing){
 // A two-step sheared lead end. The lower electrode is 0.25 wide and the
 // portion flush with the side wall is 0.20 wide, per b and b1 in DWG 6025.
 const side=facing==='W'||facing==='E'
 const xy=(s,t)=>[u+(side?(facing==='W'?t:-t):s),v+(side?s:facing==='S'?-t:t)]
 return {n,x:u,y:v,facing,side,xy}
}
function terminals(){
 return [
  ...Array.from({length:8},(_,i)=>sidePin(i+1,0,.75+.5*i,'W')),
  ...[.75,1.25,1.75,2.75,3.25,3.75,4.25].map((x,i)=>sidePin(i+9,x,5,'S')),
  ...Array.from({length:8},(_,i)=>sidePin(i+16,5,4.25-.5*i,'E')),
  ...Array.from({length:8},(_,i)=>sidePin(i+24,4.25-.5*i,0,'N'))
 ]
}
const lands=terminals().map(({n,x,y,side,facing})=>[n,x,y,facing])
// Exposed pads in the manufacturer's top-transparent reference. The
// rounded corners have no nominal radius so the supplied profile uses a
// small radius within the printed contour. Metal is continuous on the combs.
function contour(f,tag,points){
 const path=loop(points)
 const g=new ExtrudeGeometry(path,{depth:.181,bevelEnabled:true,bevelSize:.008,bevelThickness:.008,bevelSegments:2,curveSegments:8,steps:1})
 f.add(tag,g.translate(0,0,.008),tin)
}
function roundedPad(f,x,y,w,h,r=.056){
 const s=new Shape()
 s.moveTo(x+r,-y)
 s.lineTo(x+w-r,-y);s.quadraticCurveTo(x+w,-y,x+w,-y-r)
 s.lineTo(x+w,-y-h+r);s.quadraticCurveTo(x+w,-y-h,x+w-r,-y-h)
 s.lineTo(x+r,-y-h);s.quadraticCurveTo(x,-y-h,x,-y-h+r)
 s.lineTo(x,-y-r);s.quadraticCurveTo(x,-y,x+r,-y)
 s.closePath()
 f.solid('tin thermal pad',s,.197,.0985,tin)
}
export async function mlp55(){
 const f=solids()
 const body=loop([[.032,0],[4.968,0],[5,.032],[5,4.968],[4.968,5],[.032,5],[0,4.968],[0,.032]])
 const index=new Path()
 index.absarc(.531,-.482,.165,0,Math.PI*2,true)
 body.holes.push(index)
 const g=new ExtrudeGeometry(body,{depth:.527,bevelEnabled:true,bevelThickness:.012,bevelSize:.012,bevelSegments:3,curveSegments:15,steps:1})
 // Preserve the 5 mm nominal envelope while micro-bevelling the mould only.
 const a=g.attributes.position
 for(let i=0;i<a.count;i++)a.setXY(i,(a.getX(i)+.012)*5/5.024,(a.getY(i)-.012)*5/5.024)
 f.add('mould compound',g.translate(0,0,.211),mould)
 f.rect('mould compound',2.5,2.5,.116,4.969,4.969,.174,.009,mould)
 f.circle('mould compound',.541,.492,.465,.326,.526,[[.058,.051,.048],.039,.547])
 for(const p of terminals()){
  const {n,xy}=p
  const shared=n>=9&&n<=26
  const d=shared?n>=16&&n<=23?.143:n>=24?.195:.398:.4
  const points=[[-.096,0],[.096,0],[.096,.055],[.121,.093],[.121,d-.067],[.106,d-.03],[.067,d],[0,d+.004],[-.067,d],[-.106,d-.03],[-.121,d-.067],[-.121,.093],[-.096,.055]]
  f.solid('tin terminal',loop(points.map(([s,t])=>xy(s,t))),.2,.1,tin)
 }
 // 32, 33, 34 and 35 are exposed contacts in addition to 31 edge pins.
 roundedPad(f,.80,.80,1.03,1.32,.062)
 roundedPad(f,2.45,.80,.30,.45,.014)
 roundedPad(f,.80,2.62,1.03,1.98,.063)
 contour(f,'tin thermal pad',[[2.288,1.74],[2.368,1.658],[3.027,1.658],[3.108,1.58],[3.108,.89],[3.188,.808],[4.114,.808],[4.192,.89],
  [4.192,4.511],[4.11,4.592],[2.37,4.592],[2.288,4.51]])
 // Comb shoulders are raised above the exposed surface. The fine
 // individual fingers remain distinguishable at the cut edge.
 roundedPad(f,4.60,.626,.252,3.748,.055)
 roundedPad(f,3.15,.20,1.225,.20,.042)
 for(const p of terminals().filter(p=>p.n>=9&&p.n<=15)){
  const x=p.x,u=Math.max(p.n<12?.855:2.345,Math.min(p.n<12?1.775:4.145,x))
  const w=Math.abs(x-u)+.212
  f.rect('tin common output',(x+u)/2,4.60,.101,w,.238,.19,.022,tin)
 }
 // A narrow heel links each edge land to the rail without adding pins.
 for(const p of terminals().filter(p=>p.n>=16&&p.n<=26)){
  const [x,y]=p.xy(0,p.n<24?.153:.199)
  f.rect('tin common output',x,y,.101,p.side?.157:.186,p.side?.186:.157,.19,.018,tin)
 }
 const result=await f.write(),{doc}=await readGLB(result.bytes)
 await doc.transform(weld())
 return {...result,bytes:Buffer.from(await io().writeBinary(doc))}
}
export const mlp55Standard={
 id:'vishay-mlp55-31l',group:'semiconductor',mount:'smd',title:'Vishay PowerPAK MLP55-31L · 5 × 5 × 0.75 mm',
 footprint:'Vishay_PowerPAK_MLP55_31L',mpn:['SiC639','SiC639A'],size:[5,5,.75],pins:31,pitch:.5,
 sources:[{title:'SiC639 · 顶视、底视与引脚定义',url:source,page:2},{title:'PowerPAK MLP55-31L · DWG 6025',url:source,page:15},
 {title:'PowerPAK MLP55-31L · K1–K13',url:source,page:16},{title:'MLP55-31L · 推荐焊盘',url:source,page:17}],
 fit:{lands,exposed:4,pin1:[.54,.49],body:[5,5,.75],termination:[.25,.20,.4],omitted:[2.25,5],seating:0},
 note:'外周引脚 1–31，底面另有 32–35 四块裸露接点。9–15 之间含一个空位，底面轮廓按顶视翻转，焊端切口和小圆角为外观近似。省略不可见的内部键合。',make:mlp55
}
