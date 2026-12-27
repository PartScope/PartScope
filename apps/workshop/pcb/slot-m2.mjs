// +X is the vector from the tongue tip to the hold-down screw. Local Y
// increases down the board. Rotating a card by pi exchanges BOTH XY signs.
// Key, mouth and pin field: LOTES AP-APCI0359 pp. 1,3. Raised body and
// shield envelopes depend on board photos. No claim on connector MPN.
export const mSocket={pitch:.5,key:-6.125,keyWidth:1.1,mouth:20.15,mid:3.47,slotHeight:.9}
export const mContacts=Array.from({length:75},(_,k)=>k+1).filter(i=>i<59||i>66).map(pin=>{
 const top=pin%2===1
 return {pin,face:top?1:-1,y:(38-pin)*.25,x:top?.65:1.45}
})
function spring(p,y,path,half=.096){
 // Formed strip rising to the wiping crown then returning to the cage.
 const mesh=p.mesh('gold'),r=.054
 for(let i=1;i<path.length;i++){
  const [x,z]=path[i-1],[X,Z]=path[i]
  const n=Math.hypot(X-x,Z-z),nx=(z-Z)/n,nz=(X-x)/n
  const a=[x,y-half,z-r],b=[X,y-half,Z-r],c=[X,y+half,Z-r],d=[x,y+half,z-r]
  const e=[x,y-half,z+r],f=[X,y-half,Z+r],g=[X,y+half,Z+r],h=[x,y+half,z+r]
  mesh.quad(a,b,c,d,[-nx,0,-nz]);mesh.quad(e,f,g,h,[nx,0,nz])
  mesh.quad(a,e,f,b,[0,-1,0]);mesh.quad(c,g,h,d,[0,1,0])
  if(i===path.length-1)mesh.quad(b,f,g,c,[1,0,0])
 }
}
export function buildM2(p,{rect,arc},type=1,metal=true){
 const {key,keyWidth,mid,mouth}=mSocket
 const body=[1,2,5].includes(type)?'nylon':'hard'
 const outer=21.85,d=(outer-mouth)*.5
 p.box(body,-.92,0,.115,6.94,outer,2.755,.125)
 p.box('shadow',-2.32,0,2.69,4.36,20.19,1.62,.056)
 p.box(body,-.98,0,4.07,6.84,outer,1.44,.18)
 for(const s of [-1,1]){
  p.box('nylon',-.94,(mouth+d)*.5*s,.22,6.94,d,5.21,.095)
  p.box('steel',-2.2,10.99*s,.126,4.23,.62,1.46,.055)
  p.box('nickel',-3.65,9.57*s,.122,2.31,1.63,.34,.052)
 }
 p.box('nylon',1.06,key,2.72,2.78,keyWidth,1.55,.07)
 for(const {x,y,face:s} of mContacts){
  const crown=mid+s*.454
  const path=[[-.28,.237],[x-.285,.087],[x-.11,.016],[x,0],[x+.09,.009],[x+.275,.074],[x+.59,.22]]
  spring(p,y,path.map(([u,v])=>[u,crown+s*v]))
  // Staggered SMT tails on the two sides of the insulator.
  const t=s===1?2.6:-4.47
  p.box('tin',t,y,.025,1.07,.275,.177,.036)
  p.box('contact',t,y,.151,.86,.196,.143,.029)
 }
 if(metal){
  p.plate('steel',rect(-1.15,0,5.84,20.5,.44),5.51,.32,.073,[-1,1].map(t=>arc(-1.12,6.93*t,.73,16)))
  for(const t of [-1,1]){
   p.cyl('nickel',-1.12,6.93*t,5.78,1.02,.28,17,.093)
   p.cyl('silver',-1.12,6.93*t,6.05,.53,.18,15,.069)
   p.box('titan',-1.26,10.42*t,2.14,5.75,.37,3.62,.07)
  }
 }
}
