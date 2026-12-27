export function busPorts({rect,arc}){
const both=[-1,1]
function usbA(p,x,y,deep=14.52){
 p.plate('steel',rect(x,y,14.42,6.47,.35),-deep,deep+.209,.081,[rect(x,y,13.35,5.73,.264)])
 p.box('shadow',x,y,-deep,13.58,5.82,deep-10.61,.29)
 p.box('usbRed',x,y-.74,-11.49,11.95,1.46,10.44,.119)
 p.box('hard',x,y,-10.73,12.79,4.95,1.07,.124)
 for(let i=0;i<4;i++){
  const u=x+[-3.5,-1,1,3.5][i]
  p.box('contact',u,y+.009,-9.55,.908,.136,6.68,.044)
  p.box('gold',u,y+.126,-6.57,.792,.094,1.53,.03)
 }
 for(let i=0;i<5;i++)p.box('gold',x+(i-2)*1.99,y+.097,-2.46,.578,.142,1.29,.046)
 for(const s of both){
  p.box('gunmetal',x+s*5.98,y+1.38,-7.53,.371,.37,7.28,.066)
  for(const j of both){
   p.box('titan',x+s*3.72,y+j*2.88,-8.2,2.49,.158,7.67,.047)
   p.box('silver',x+s*3.72,y+j*2.71,-6.63,2.32,.353,2.31,.113)
  }
  p.box('nickel',x+s*7.166,y-.1,-12,.125,2.26,9.28,.049)
 }
}
function stackABlock(p,x,ys,d,t,margin=.953){
 const y=(ys[0]+ys[1])*.5
 p.plate('mill',rect(x,y,14.63,15.46,.49),-d,d-margin,.11,ys.map(v=>rect(x,v,13.92,6.02,.34)))
 for(const v of ys)usbA(p,x,v,d)
 p.box('resin',x,y,-d-1.89,14.16,15.4,2.1,.275)
 for(const j of both){
  p.box('nickel',x+3.81*j,y-7.751,-12.49,2.51,.178,10.11,.049)
  p.box('titan',x+3.81*j,y-7.868,-8.93,1.52,.15,4.28,.061)
  p.box('steel',x+6.97*j,y+7.414,-10.76,.512,.495,3.61,.069)
 }
 if(t)for(let j=0;j<9;j++)p.box('tin',x+(j-4)*1.4,y+5.6,-d-2.67,.56,2.67,2.47,.069)
}
function usbc(p,x,y){
 p.plate('nickel',rect(x,y,10.19,5.01,1.97,6),-10.37,10.21,.094,[rect(x,y,8.77,3.37,1.68,7)])
 p.plate('steel',rect(x,y,9.14,3.62,1.8,7),-6.5,6.82,.084,[rect(x,y,8.37,2.84,1.42,7)])
 p.box('shadow',x,y,-10.54,9.44,4.21,3.84,.52)
 p.plate('carbon',rect(x,y,6.96,.75,.33),-7.23,6.01,.125)
 p.plate('steel',rect(x,y,6.56,.191,.089),-5.12,3.985,.04)
 for(let j=0;j<12;j++)for(const s of both)p.box('gold',x+(j-5.5)*.5,y+s*.376,-6.66,.263,.067,4.97,.018)
 for(const s of both){
  p.box('tin',x+s*4.63,y+3,-9.27,.83,1.13,3.34,.155)
  for(let j=0;j<6;j++)p.box('tin',x+(j-2.5)*.77+s*2.33,y+3.28,-11.39,.36,.36,1.44,.06)
 }
}
const lead=(p,x,y,z,w,d,m='gold')=>{
 p.box(m,x,y,z,w,w,d-w*.47,.027)
 const neck=rect(x,y,w,w),tip=rect(x,y,w*.62,w*.62),a=z+d-w*.59,b=z+d
 for(let j=0;j<4;j++){
  const k=(j+1)%4
  p.mesh(m).quad([...neck[j],a],[...neck[k],a],[...tip[k],b],[...tip[j],b])
 }
 p.mesh(m).quad(...tip.map(q=>[...q,b]))
}
function typeE(c){
  c.box('shadow',0,0,-11.17,13.95,6.75,3.23,.25)
  c.plate('mill',rect(0,0,14.29,6.83,.52),-10.98,10.98,.087,[rect(0,0,13.68,6.21,.36)])
  c.plate('hard',rect(0,0,13.71,6.24,.34),-9.27,8.68,.134,[rect(0,0,11.63,4.45,.21)])
  c.box('hard',0,0,-8.04,10.29,1.07,6.4,.24)
  for(let i=0;i<10;i++)for(const j of both)c.box('gold',.83*(i-4.5),.538*j,-7.55,.399,.114,5.44,.054)
  for(const u of both)c.box('steel',u*3.31,-3.36,-7.94,2.31,.26,4.69,.119)
}
function usb19(p,{key='top-right'}={}){
   // Key position as viewed from the front of the board. Some connector
   // families use the same notch with the opposite corner unpopulated.
   if(key!=='top-right'&&key!=='bottom-left')throw Error('Unknown USB19 key corner')
   const slot=[[-10.34,3.14],[-10.34,-3.14],[-1.56,-3.14],[-1.56,-4.71],[1.56,-4.71],[1.56,-3.14],[10.34,-3.14],[10.34,3.14]]
   p.box('nylon',0,0,-12.25,23.41,8.83,3.15,.209)
   p.plate('carbon',rect(0,0,23.41,8.83,.39),-9.2,2.46,.171,[rect(0,0,20.68,6.28)])
   const aperture=[[-11.703,4.415],[-11.703,-4.415],[-1.56,-4.415],[-1.56,-3.14],[-10.34,-3.14],[-10.34,3.14],[10.34,3.14],[10.34,-3.14],[1.56,-3.14],[1.56,-4.415],[11.703,-4.415],[11.703,4.415]]
   p.plate('nylon',aperture,-6.77,6.77,.184)
   for(const u of both)p.box('nylon',10.36*u,1.01,-8.73,.55,1.14,6.96,.068)
   for(let i=0;i<10;i++)for(const j of both){
    if(key==='bottom-left'?i===0&&j===1:i===9&&j===-1)continue
    lead(p,(i-4.5)*2,j,-9.13,.49,7.1)
   }
}
function sata7(s,notches,y=0){
   notches.push(rect(0,y,13.97,5.04,.36))
   s.box('shadow',0,y,-14.38,14.34,5.21,4.76,.17)
   s.plate('nylon',[[-5.83,y-1.16],[-4.8,y-1.16],[-4.8,y+.36],[5.77,y+.36],[5.77,y+1.46],[-5.83,y+1.46]],-10.18,8.89,.112)
   for(let i=0;i<7;i++){
    const x=(i-3)*1.27+.25
    s.box('contact',x,y+.299,-8.44,.618,.145,i%3===0?6.75:6.12,.049)
   }
   for(const k of both)s.box('hard',k*7,y,-8.95,.44,3.01,7.35,.155)
}
return {usbA,stackABlock,usbc,lead,typeE,usb19,sata7}
}
