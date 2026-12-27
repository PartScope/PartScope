// Device ends only. All dimensions are mm in keyed-face local coordinates.
// The mating tip is x=0, the photo Y axis points down. The physical assembly
// flips Y and Z together to mount an SFF-8639 / SATA plug on the underside.
import {solids} from '../solids.mjs'
import {need} from '../../util.mjs'

const core=[[.181,.114,.048],.13,.54]
const mask=[[.012,.04,.038],.1,.4]
const dark=[[.011,.013,.018],.05,.46]
const gold=[[.9,.552,.166],.93,.214]
function sweep(s,name,style,levels,capStart=true,capEnd=true){
 // Sections proceed left-to-right. A +Y,+Z profile in image space winds
 // toward -X in object space. The first and last caps are convex.
 const n=levels[0][1].length,idx=Array.from({length:n},(_,j)=>j)
 const v=levels.flatMap(([x,section])=>section.map(([y,z])=>[x,-y,z]))
 const faces=capStart?[idx]:[]
 for(let i=0;i<v.length-n;i+=n)for(let j=0;j<n;j++){
  const a=i+j,b=i+(j+1)%n
  faces.push([a,a+n,b+n,b])
 }
 if(capEnd)faces.push(idx.map(j=>v.length-1-j))
 s.poly(name,v,faces,style)
}
const yz=(a,b,c,d)=>[[a,c],[b,c],[b,d],[a,d]]
function pad(s,y,width,face,z,height,start,end,bevel){
 const a=y-width/2,b=y+width/2,back=z-face*height
 const section=(t,dy)=>yz(a+dy,b-dy,Math.min(back,t),Math.max(back,t))
 const full=section(z,0),tip=section(z-face*bevel,bevel)
 sweep(s,'gold',gold,[[start,tip],[start+bevel,full],[end-bevel,full],[end,tip]])
}

// SFF-TA-1002 1.6a, figures 5-35, 5-36, 5-40. SFF-TA-1009 4.1a
// table 5-3 assigns levels to the pads. No imaginary "M-key" in a 1C.
export async function edge1C(){
 const s=solids(),end=.75-.62*Math.tan(Math.PI/6)
 const base=yz(-9.24,9.24,-.75,.75),lip=yz(-9.11,9.11,-.75,.75)
 sweep(s,'FR-4',core,[[-7.5,base],[-.75,base],[-.62,lip]],true,false)
 sweep(s,'edge chamfer',core,[[-.62,lip],[0,yz(-8.49,8.49,-end,end)]],false)
 for(const face of [1,-1]){
  s.rect('solder resist',-5.31,0,.757*face,4.38,18.48,.014,.005,mask)
  for(let i=1;i<=28;i++){
   const early=face===1&&i<=6||i>=13&&(i-13)%3===0
   pad(s,-8.015+(i-1)*.6,.38,face,.785*face,.035,-3,early?-.88:-1.28,.01)
  }
 }
 return s.write()
}

// C-guide lips and core are separate surfaces. Their openings remain clear
// through the insertion path. These are mating subassemblies, not a claim
// about solder-tail geometry or the exact housing vendor inside a drive.
function guides(s){
 s.rect('LCP shoulder',-6,0,0,2.2,42.73,5.05,.105,dark)
 for(const k of [-1,1]){
  s.rect('LCP guides',-2.45,k*20.965,0,4.9,.80,5.05,.07,dark)
  for(const t of [-1,1]){
   s.rect('LCP guides',-2.45,k*19.81,t*2.125,4.9,1.65,.8,.065,dark)
   s.rect('LCP guides',-2.45,k*19.135,t*1.385,4.9,.30,.71,.055,dark)
  }
 }
}
function tongue(s,a,b,floor,top,bevel=.3){
 const base=yz(a,b,floor,top)
 sweep(s,'LCP blade',dark,[[-4.9,base],[-bevel,base],[0,yz(a+bevel,b-bevel,floor+bevel,top-bevel)]])
}
function sharedContacts(s){
 // Mating lengths are measured from Datum C, never from the rear of the
 // component. 0.08 mm proud of the insulator, 0.84 mm stamped width.
 for(let j=1;j<=15;j++)pad(s,1.905-(j-1)*1.27,.84,1,.65,.08,-4.9,
   [3,4,5,6,7,10,12,13].includes(j)?-.5:-1,.026)
 for(let j=1;j<=7;j++)pad(s,15.875-(j-1)*1.27,.84,1,.65,.08,-4.9,
   j%3===1?-.5:-1,.026)
}
// SFF-TA-8639 2.2, figures 5-1..5-4 and 6-1, table 6-1. The second
// face is not a mirrored copy: its 40 contacts use 0.80 mm throughout.
export async function sff8639(){
 const s=solids()
 guides(s)
 tongue(s,-16.715,16.715,-.50,.57)
 const rib=yz(2.655,7.505,.57,1.59)
 sweep(s,'LCP key',dark,[[-4.9,rib],[-.4,rib],[0,yz(3.055,7.105,.23,1.19)]])
 sharedContacts(s)
 for(let i=0;i<6;i++)pad(s,3.08+i*.8,.45,1,1.67,.08,-4.9,-1,.022)
 const long=new Set(['E9','E12','E15','S8','S11','S14','S16','S19','S22','S25','S28','E19','E22'])
 for(let i=0;i<40;i++){
  const id=i<9?'E'+(25-i):i<30?'S'+(37-i):'E'+(46-i)
  pad(s,-15.72+i*.8,.45,-1,-.58,.08,-4.9,long.has(id)?-.5:-1,.022)
 }
 return s.write()
}
// FIT LD1122F-S07L6 sheet 1. Only the standard 7+15 device interface.
// In particular, no centre bridge and no conductor on the reverse face.
export async function sata22(){
 const s=solids()
 guides(s)
 tongue(s,-16.695,3.875,-.58,.57)
 tongue(s,6.285,16.695,-.58,.57)
 for(const [a,b] of [[2.725,3.875],[6.285,7.435]]){
  const key=yz(a,b,.57,1.67)
  sweep(s,'LCP keys',dark,[[-4.9,key],[-.3,key],[0,yz(a+.3,b-.3,.27,1.37)]])
 }
 sharedContacts(s)
 return s.write()
}
const plugs={
 'sff-ta-1002-1c':{pins:56,pitch:.6,make:edge1C},
 'sff-8639':{pins:68,pitch:1.27,make:sff8639},
 'sata-22':{pins:22,pitch:1.27,make:sata22}
}
export async function connector({ctx,f,p}){
 const spec=plugs[p.design],g=ctx.plan.gauges.find(t=>t.type===p.design&&ctx.parts.get(t.owner)?.family===f.id)
 need(spec&&g&&g.contacts===spec.pins&&g.pitch===spec.pitch,'设备端接口的独立量规或规格不符')
 need(f.scope==='common'&&['contact','socket'].includes(f.kind)&&f.group==='connector'&&
      f.pins===spec.pins&&f.pitch===spec.pitch,'设备端接口必须是公用库中针数与节距相符的连接器')
 need(!p.enterprise,'标准连接器不接受外壳或用户自定义形状参数')
 return spec.make()
}
