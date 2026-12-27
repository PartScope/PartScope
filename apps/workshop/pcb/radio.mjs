// Dimensions in mm. M.2 E-key has two staggered rows, positions
// 1–23 and 32–75. 24–31 are the notch. No claim about driven pins.
// https://www.mouser.com/catalog/additional/Embedded_Artists_M2_Primer.pdf
// https://files.icp-deutschland.de/produkte/KC004918/web/uATX-W48EA-manual-01.pdf#page=35
export function m2Radio({rect,arc,PI,frame}){
 const pins=Array.from({length:75},(_,i)=>i+1).filter(a=>a<24||a>31).map(i=>[(i-38)*.25,i%2?1:-1])
 const slot=-2.625
 const shell=(p,x,y)=>{
  p.plate('nylon',rect(x,y,24.54,5.567,.39),.112,4.451,.134,[rect(x,y,22.25,1.663,.188)])
  p.box('hard',x,y,.135,22.569,2.49,1.584,.184)
  p.box('nylon',x+slot,y,1.672,1.31,2.218,2.827,.116)
  for(const [u,d] of pins){
   p.box('land',x+u,y+d*.733,1.441,.262,.421,2.678)
   p.box('gold',x+u,y+d*.678,3.483,.289,.393,.331,.048)
   p.box('tin',x+u,y+d*2.751,.141,.316,1.175,.328,.057)
  }
  for(const s of [-1,1]){
   p.box('titan',x+s*11.752,y,.164,1.04,6.053,1.579,.096)
   p.box('titan',x+s*11.753,y,1.25,.218,2.953,3.253,.061)
  }
 }
 const card=(p,x,y,label,model,face='jade')=>{
  p.at(frame([x,y+.404,32.05],[1,0,0],[0,0,-1],[0,1,0]),()=>{
   const shape=[[-11,.454],[-10.551,0],[-2,0],...arc(0,0,2,18,PI,0,false),[10.472,0],[11,.491],[11,26.423],[10.023,26.423],[10.023,29.953],[slot+.841,29.953],[slot+.841,26.201],[slot-.841,26.201],[slot-.841,29.953],[-10.02,29.953],[-10.02,26.423],[-11,26.423]]
   p.plate(face,shape,-.807,.807,.027)
   p.plate('gold2',arc(0,.154,2.736,16,0,PI,false).concat(arc(0,.154,2.065,16,PI,0,false)),.01,.02)
   for(const [u,d] of pins)p.box('gold',u,28.137,d>0?.003:-.844,.284,3.118,.033)
   p.plate('steel',rect(.133,15.663,20.359,19.117,.945),.075,1.741,.22)
   p.plate('paper',rect(.071,15.579,18.77,16.789,.59),1.823,.042,.016)
   for(const s of [-1,1]){
    p.cyl('gold',s*8.24,3.01,.069,1.257,1.215,21,.164)
    p.cyl('tin',s*8.24,3.01,1.177,.895,.828,20,.135,.315)
    p.cyl('gold',s*8.24,3.01,1.472,.229,.538,17,.056)
    p.print(s===-1?'1':'2',6.204*s,3.17,.04,1.32,1.739,{ink:'legend'})
   }
   for(const [str,y,h] of [[label,10.278,2.751],[model,13.736,1.969],['WLAN  +  BLUETOOTH',16.237,1.013],['M.2   2230   E-KEY',18.531,1.213]]){
    p.print(str,0,y,1.881,14.426,h,{ink:'legendDark',bold:y<13?800:500})
   }
   for(const v of [-1,1])p.strip('gun',-7.249,15.53+v*6.364,7.249,15.53+v*6.364,1.872,.112,.033)
  })
 }
 return {shell,card,pins}
}
