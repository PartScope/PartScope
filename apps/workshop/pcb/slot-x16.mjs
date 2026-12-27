// PCB millimetres. CEM 4.0 v0.9 figs. 33/35 dimension the stop from the
// mounting plane and the wipe point from that stop. The nearby 4.05 mm
// dimension measures the retention ridge, not an installed card datum.
// Figure 37 defines 11 positions before the key and two skipped pitches.
// The free spring curvature, root and relief are construction estimates.
export const pciContact = Object.freeze({
  floor:3.40,wipe:4.40,pitch:1,halfPad:.785,stockSeat:4.173
})
export function pciGrid(key,n){
  if(![18,32,49,82].includes(n))throw Error('PCIe contact count '+n)
  return Array.from({length:n},(_,j)=>key-11.5+j+(j<11?0:2))
}
export function x16ContactGrid(len=89) {
 const x0=(len-84.3)*.5
 if(x0<1.65)throw Error('PCIe shell too short for x16')
 const key=x0+12.15
 return {x0,key,grid:pciGrid(key,82)}
}
// Also used by the workbench migration. Emit a closed, 0.324 mm wide
// strip with a rounded nose, a visible spring return and a buried root.
// A nominal 1.57 mm card touches the two noses exactly. The drawing
// shows the datum, it does not certify preload or predict spring travel.
export function pciSpring(m,x,s){
 const z=pciContact.floor+pciContact.wipe
 const yz=[[1.755,1.321],[1.474,4.325],[1.237,5.755],[.867,z-.458],
   [.807,z-.208],[pciContact.halfPad,z],[.811,z+.184],[1.117,8.418],[1.372,8.862]]
 const point=(u,i,h=0)=>[x+u,s*(yz[i][0]+h),yz[i][1]]
 for(let i=1;i<yz.length;i++){
  const [u,v]=yz[i-1],[U,V]=yz[i],d=Math.hypot(U-u,V-v)
  const n=[0,-s*(V-v)/d,(U-u)/d]
  const a=point(-.162,i-1),b=point(.162,i-1),c=point(.162,i),e=point(-.162,i)
  const A=point(-.162,i-1,.085),B=point(.162,i-1,.085),C=point(.162,i,.085),E=point(-.162,i,.085)
  m.quad(a,b,c,e,n);m.quad(A,B,C,E,n.map(t=>-t))
  m.quad(a,A,E,e,[-1,0,0]);m.quad(b,B,C,c,[1,0,0])
  if(i===1)m.quad(a,A,B,b,[0,0,-1])
  if(i===yz.length-1)m.quad(e,E,C,c,[0,0,1])
 }
}
export function buildX16(p,{len=89,steel=true,ways=82}={}){
 const {x0,key,grid}=x16ContactGrid(len)
 const t=11.06,stamped=p.mesh('gold2')
 p.box('nylon',len/2,0,.126,len,7.26,2.86,.215)
 p.box('shadow',len/2,0,2.93,len-1,4.63,pciContact.floor-2.93,.089)
 for(const s of [-1,1]){
  p.box('nylon',len/2,s*2.68,2.85,len,1.99,t-2.92,.167)
  p.box('hard',len/2,s*1.62,3.2,len-.4,.48,t-3.44,.069)
  if(steel){
   p.box('titan',len/2,s*3.65,.21,len,.39,t-.31,.083)
   p.box('steel',len/2,s*2.93,t-.5,len,2.16,.65,.122)
   p.box('silver',len/2,s*2.06,t+.09,len-.08,.32,.091,.039)
  }
  for(const [i,x]of grid.entries()){
   if(i<ways){
    pciSpring(stamped,x,s)
    p.box('nickel',x,s*1.477,8.1,.31,.46,2.26,.046)
    p.box('tin',x,s*3.689,.095,.492,1.09,.214,.04)
   }
   p.box('hard',x+.497,s*1.43,4.14,.156,1.01,6.742,.05)
  }
 }
 for(const [x,w]of [[(x0-.28)/2,x0-.28],[len-(x0-.28)/2,x0-.28],[key,1.492]]){
  p.box('nylon',x,0,2.85,w,6.45,t-2.99,.129)
  p.box(steel?'steel':'carbon',x,0,t-.29,w,7.15,.42,.089)
 }
 return {key,grid,x0,seat:pciContact.stockSeat}
}
