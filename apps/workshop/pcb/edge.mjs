// Dimensions in mm. +X runs along the connector for edge cards and DDR5.
// Local +X points toward the drive for the M-key socket.
import {buildX16,pciContact,pciGrid,pciSpring} from './slot-x16.mjs'
import {buildM2} from './slot-m2.mjs'
export function edgeConnectors({rect,arc}){
 const SS=[-1,1]
 const socketM2=(p,type,metal)=>buildM2(p,{rect,arc},type,metal)
function slotSpring(p,u,a,top,small){
 // Pressed contacts sit below the lip. Recessed combs cast a physical shadow on each side.
 const t=small?.38:.5
 const m=p.mesh('gold2')
 const h=top-2.27,w=small?.106:.148
 const curve=[[(a*1.28),h-4.71],[a*.82,h-1.03],[a*.79,h-.51],[a*1.2,h+.83]]
 for(let i=0;i<3;i++){
  const [y,z]=curve[i],[Y,Z]=curve[i+1],a1=Z-z,b1=Y-y,d=Math.hypot(a1,b1)
  m.quad([u-w,y,z],[u+w,y,z],[u+w,Y,Z],[u-w,Y,Z],[0,-a*a1/d,a*b1/d])
 }
 p.box('gunmetal',u,a*1.36,top-2.66,t+.13,.63,2.04)
 p.box('tin',u,a*(small?3.18:3.67),.107,t,.95,.22)
}
function ddr5(p){
  const length=132.9
  p.box('nylon',0,0,.089,length,6.24,3.06,.19)
  p.box('shadow',0,0,3.11,length-1.9,3.59,.18)
  for(const s of SS){
   p.box('hard',0,s*2.34,2.96,length,1.64,8.47,.166)
   p.box('carbon',0,s*2.95,10.45,length-1,.47,.96,.069)
   p.box('nylon',0,s*1.76,9.24,length-1,.43,2.22,.064)
   for(let i=0;i<144;i++){
    const u=(i-71.5)*.85+(i<68?-1.6:1.6)
    slotSpring(p,u,s,11.94,true)
    if(i%3===0)p.box('carbon',u,s*2.99,2.54,.26,.55,7.45)
   }
  }
  p.box('nylon',-3.4,0,3.03,2.34,4,8.68,.179)
  for(const s of SS){
   const x=s*67.62
   p.box('nylon',x,0,.09,5.59,6.82,11.75,.29)
   p.box('hard',s*66.42,0,10.65,3.44,3.2,1.21,.081)
   for(const j of SS)p.box('nylon',x,s*2.49*j,6.5,7.22,1.67,9.55,.231)
  }
  p.box('nylon',-69.67,0,10.36,4.85,5.53,5.44,.28)
  p.box('carbon',-66.26,0,14.55,5.22,4.42,1.244,.201)
  p.box('hard',68.45,0,10.6,5.33,5.95,6.22,.33)
  p.box('carbon',69.12,0,15.65,7.4,6.16,1.34,.18)
  for(let i=0;i<4;i++)p.box('nylon',67.71+i*1.24,0,16.95,.48,5.4,.53,.11)
  p.tube('gunmetal',[[68.44,-3.6,6],[68.44,3.6,6]],.84,10)
}
function pciHousing(p,{full=true,N=full?82:32,len=full?89:40.6,steel=full,ways=N,openEnd=false}={}){
  if(full&&N===82)return buildX16(p,{len,steel,ways})
  const t=full?11.06:10.25
  // The 58.82 mm x8 housing has a 1.41 mm longer tail. Its key
  // shares the left-end datum of the 89 mm connector.
  const key=(len-(N-1)-2)/2+11.5-(N===49?1.41:0)
  const grid=pciGrid(key,N),stamped=p.mesh('gold2')
  p.box('nylon',len/2,0,.126,len,7.26,2.86,.215)
  p.box('shadow',len/2,0,2.93,len-1,4.63,pciContact.floor-2.93,.089)
  for(const s of SS){
   p.box('nylon',len/2,s*2.68,2.85,len,1.99,t-2.92,.167)
   p.box('hard',len/2,s*1.62,3.2,len-.4,.48,t-3.44,.069)
   if(steel){
    p.box('titan',len/2,s*3.65,.21,len,.39,t-.31,.083)
    p.box('steel',len/2,s*2.93,t-.5,len,2.16,.65,.122)
    p.box('silver',len/2,s*2.06,t+.09,len-.08,.32,.091,.039)
   }
   for(let [i,pos] of grid.entries()){
    if(i<ways){
      pciSpring(stamped,pos,s)
      p.box('gunmetal',pos,s*1.36,t-2.66,.63,.63,2.04)
      p.box('tin',pos,s*3.67,.107,.5,.95,.22)
    }
    p.box('hard',pos+.497,s*1.43,t-3.72,.193,1.02,3.32)
   }
  }
  for(const x of [.67,len-.67,key]){
   if(openEnd&&x===len-.67){
    if(full||steel||N!==32)throw Error('Open-end dimensions require a verified short unplated socket')
    const inner=1.62-.48/2
    for(const s of SS){
     p.box('nylon',x,s*(3.225+inner)/2,2.85,1.35,3.225-inner,t-2.99,.18)
     p.box('carbon',x,s*(3.575+inner)/2,t-.29,1.33,3.575-inner,.42,.1)
    }
    continue
   }
   p.box('nylon',x,0,2.85,1.35,6.45,t-2.99,.18)
   p.box(steel?'steel':'carbon',x,0,t-.29,1.33,7.15,.42,.1)
  }
}
return {socketM2,slotSpring,ddr5,pciHousing}
}
