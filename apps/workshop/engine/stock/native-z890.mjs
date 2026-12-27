// Sole geometry recipe shared by the original motherboard and the stock tool.
// A caller may finish the in-place board part, never the shared package.
export function z890Package(p,{material,plane,die,ceramic,PI,signs},finish){
 material('organic','064046',.215,.454,{coat:.248})
 material('viaGreen','0a5356',.318,.451)
 material('mirrorDie','25242d',.623,.158,{coat:.75})
 p.at(plane(...die),()=>{
  const pins=[[[-10.05,-8.35],[-8.31,-8.2],[-6.52,-9.09],[-5.41,-9.3],[-4.09,-9.27],[-2.88,-9.27],[-1.69,-9.27],[-.64,-9.27],[1.49,-8.88],[3.51,-8.88],[5.01,-8.88],[6.45,-8.88]],[[-6.2,7.11],[-5.38,7.11],[-4.2,7.11],[-2.51,7.19],[-.72,9.74],[2.2,9.25],[4.13,9.25],[6.65,9.25],[7.8,7.12],[8.58,6.51]],[[-11.01,-7.12],[-10.62,-3.75],[-9.52,-1.26],[-9.02,-.14],[-8.79,1.37],[-9.41,2.78],[-9.41,4.14]],[[9.7,-7.56],[9.04,-6.03],[9.04,-4.12],[10.01,-4.64],[9.01,-1.98],[9.18,-.42],[9.21,1.05],[9.13,2.58],[9.11,4.12]]]
  p.box('shadow',0,0,.101,27.3,22.78,.345,.083)
  p.box('organic',0,0,.384,28,23.5,.735,.111)
  p.box('jade',0,0,1.121,13.654,10.161,.221,.099)
  p.box('silver',0,0,1.326,12.99,9.739,.582,.181)
  p.box('mirrorDie',0,0,1.905,12.758,9.497,.086,.042)
  for(const [i,row] of pins.entries())for(const [j,[x,y]] of row.entries()){
   const vertical=i<2,side=i%2===0?-1:1
   ceramic(p,x,y,.73,.346,vertical?PI/2:0,'ceramic',1.135)
   // Fine lines on the substrate follow the reference fan-out. These are
   // texture-scale surface features only, not electrical pin assignments.
   const u=vertical?x:y,v=vertical?y:x,m=vertical?4.96:6.67
   let q=Math.max(0,Math.abs(v)-m-.71)
   if(q<.34)continue
   for(const a of [-1,1]){
    const z=u+.188*a,r=(i===1?.79:.73)*z,x0=z-Math.sign(z)*Math.min(Math.abs(z-r),q*.552)
    const route=[[z,v-.441*side],[z,v-side*(.481+q*.16)],[x0,v-side*(.481+q*.16+Math.abs(z-x0))],[x0,m*side]]
    const f=([u,v])=>vertical?[u,v]:[v,u]
    for(let k=1;k<route.length;k++)p.strip('viaGreen',...f(route[k-1]),...f(route[k]),1.121,.061,.012)
   }
  }
  for(const u of signs)for(const v of signs)p.cyl('gold2',13.491*u,11.125*v,1.122,.19,.024,12)
  p.plate('tin',[[-13.38,-11.106],[-12.589,-11.106],[-13.38,-10.34]],1.122,.022)
  if(finish)finish()
 })
}
