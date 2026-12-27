// Reverse DIP acceptance, dimensions from Intel 613768 Figures 5-7 and
// 5-9, with measured reverse DIP drilling offsets. No generator constants.
import {need,round} from '../../util.mjs'
import {inspectStock} from './pcie-gauge.mjs'
const check=(v,m)=>need(v,'12V-2x6 H++ · '+m,422,'GAUGE')
const approx=(v,n,d,msg)=>check(Number.isFinite(v)&&Math.abs(v-n)<=d+1e-5,msg+'，实测 '+round(v,4)+' mm，要求 '+n+' ± '+d+' mm')
export function powerGauge(io,g,plan,offset=0){
 const part=plan.parts.find(p=>p.id===g.owner)
 const begin=io.total()
 check(g.contacts===16&&g.pitch===3,'功率侧 3.00 mm 节距，12 + 4 共 16 位')
 check(part?.side==='front'&&String(part.angle??0)==='0','应采用正面、板顶朝外的反向板座')
 const profile=g.type.endsWith('-covered')?'covered':g.type.endsWith('-open')?'open':undefined
 const X=part.x,Y=part.y-7.895,Z=(part.z??0)-4.035
 const local=(x,s,z)=>[X+x,Y+s,Z+z]
 const ray=(x,z,s=-.21,end=7.63)=>io.segment(local(x,s,z),local(x,end,z))
 const shell=(x,z,depth,reason)=>{
  const hit=ray(x,z)
  check(hit?.id===g.owner&&!hit.metal,reason+' 外壳缺失或侵入端子')
  approx(hit.depth-.21,depth,.054,reason)
 }
 const metal=(hit,why)=>check(hit?.id===g.owner&&hit.metal,why)
 const pins=[],keys=[]
 for(let n=1;n<=16;n++){
  const sense=n>12,name=sense?'S'+(n-12):String(n)
  const x=sense?3-2*(n-13):7.5-3*((n-1)%6)
  const z=sense?8.85:n<=6?6.4:3.4
  const hole=sense?15.64:n<=6?13:10
  const h=sense?.15:.32,start=sense?1.70:2.15,root=sense?4.45:6.60
  const tip=ray(x,z)
  metal(tip,name+' 端子缺失')
  approx(tip.depth-.21,start,.025,name+' 针尖位置')
  for(const sign of [-1,1]){
   for(const [u,v] of [[sign,0],[0,sign]]){
    const a=ray(x+u*(h-.011),z+v*(h-.011))
    metal(a,name+' 端子截面不足')
    check(a.depth>tip.depth+.16&&a.depth<tip.depth+.67,name+' 针尖倒角错误')
    shell(x+u*(h+.016),z+v*(h+.016),root,name+' 截面过大')
    // Fully plated, straight pin, then folded through the board at the
    // correct drilling. No PCB interference is allowed at the drill centre.
    const p=local(x+u*(h-.012),hole+v*(h-.012),-3.40)
    const end=io.segment(p,[p[0],p[1],Z+1.2])
    metal(end,name+' 缺少插入 PCB 的焊尾')
    const q=local(x+u*(h+.024),hole+v*(h+.024),-2.33)
    check(!io.segment(q,[q[0],q[1],Z-2.01]),name+' 焊脚超过插孔包络')
   }
   if(!sense){
    for(const [u,v] of [[sign,0],[0,sign]]){
     shell(x+u*1.24,z+v*1.24,6.60,name+' 功率孔小于 2.54 mm')
     shell(x+u*1.30,z+v*1.30,0,name+' 功率孔大于 2.54 mm')
    }
    const slot=n===9?0:n===2||n===8?-1:1
    shell(x+sign*.902,z+.902,6.6,name+' 斜切过深')
    shell(x+sign*.988,z+.988,slot===sign?0:6.60,name+' 防呆角朝向不符')
    shell(x+sign*1.045,z-1.045,6.6,name+' 下沿不应有防呆切角')
   }
  }
  const lead=io.segment(local(x,hole,-3.6),local(x,hole,.12))
  metal(lead,name+' 焊尾不完整')
  approx(lead.depth,.42,.03,name+' 焊尾长度')
  // Inspect continuity of the orthogonal through-pin and elbow at several
  // depths. Inside the housing inspect each conductor in its own section.
  for(const s of [root+.34,hole-1.19]){
   const q=io.segment(local(x-h-.18,s,z),local(x+h+.18,s,z))
   metal(q,name+' 缺少后部折弯端子')
   approx(q.depth,.18,.017,name+' 折针错位')
  }
  if(!sense)keys.push({pin:n,cut:n===9?'square':n===2||n===8?'upper-right':'upper-left'})
  pins.push({pin:name,x,z,width:h*2,tip:round(tip.depth-.21,4),engagement:round(root-start,4),tail:round(hole-10,4)})
 }
 for(const sign of [-1,1]){
  shell(sign*4.67,9.15,4.45,'辅助槽宽度')
  shell(sign*4.73,9.15,0,'辅助槽侧壁')
  shell(0,9.15+sign*.844,4.45,'辅助槽高度')
  shell(0,9.15+sign*.906,0,'辅助槽边界')
  shell(sign*9.395,3.93,0,'外壁宽度')
  const tab=io.segment(local(6.70*sign,5.68,-3.1),local(6.70*sign,5.68,-1.71))
  metal(tab,'长圆孔固持脚缺失')
  approx(tab.depth,.49,.025,'固持脚长度')
 }
 shell(0,.28,2.08-(.28-.10)*(2.08-.41)/1.40,'下置锁扣导入坡')
 for(const x of [-2.38,2.38])shell(x,.68,6.6,'锁扣两侧开口')
 const cap=io.segment(local(1.87,10.6,11.6),local(1.87,10.6,10.39))
 check(!cap||cap.id===g.owner&&!cap.metal,'电源盖干涉')
 const variant=cap?'covered':'open'
 if(profile)check(variant===profile,'反向座后盖版型不符')
 return {id:g.id,type:g.type,owner:g.owner,profile:variant,contacts:16,pitch:3,sidePitch:2,pins,keys,rays:io.total()-begin,
  cavities:[2.54,2.54],slot:[9.40,1.75],mount:[13.40,4.32],thickness:14.43,
  standard:'PCI Express CEM 5.1 12V-2x6 · Intel 613768, Figs 5-7 ... 5-10 · reverse DIP'}
}
export const validatePower12v2x6=(bytes,version)=>inspectStock(bytes,[18.85,15.79,14.43],{type:'power-12v2x6-'+version,contacts:16,pitch:3})
