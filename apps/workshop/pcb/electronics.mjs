// One factory instance per board. No project shares geometry, material atlases or stock placements.

export function components(solids,surfaces){
 const {rect,plane,rot2,deg,arc,PI}=solids
 const {letter}=surfaces
 const sides=[-1,1]
 function ceramic(p,x,y,w=1.6,h=.8,angle=0,style='ceramic',base=.09){
  p.at(plane(x,y,base,angle),()=>{
   const z=style==='resin'?.23:Math.min(h*.74,1.32),end=w*.205
   const b=w/2-end/2
   p.box(style,0,0,.072,w*.88,h*.957,z,.058)
   for(const s of sides){
    p.box('tin',s*b,0,.036,end,h,z+.055,.05)
    p.box('nickel',s*(b+.05),0,0,end+.26,h+.15,.15,.045)
   }
  })
 }
 function row(p,x,y,count,pitch,direction=0,w=1.44,h=.72,angle=0,style='ceramic',base=.09){
  for(let j=0;j<count;j++){
   const [u,v]=rot2([pitch*j,0],direction,x,y)
   ceramic(p,u,v,w,h,angle,style,base)
  }
 }
 function qfn(p,x,y,w,h=w,z=1.07,leads=0,code='',base=.104,body='resin'){
  p.plate(body,rect(x,y,w,h,Math.min(.28,w*.06),2),base+.066,z,.076)
  if(w>2.18)p.cyl('carbon',x-w*.37,y-h*.35,base+z+.067,Math.min(w*.048,.32),.023,14)
  if(leads){
   for(const s of sides){
    for(let j=0;j<leads;j++){
     const u=(j-(leads-1)*.5)*.87/leads
     p.box('tin',x+w*u,y+s*h/2,base,.43*w/leads,.46,.235)
     p.box('tin',x+s*w/2,y+h*u,base,.46,.43*h/leads,.235)
    }
   }
  }
  if(code)for(const [i,line] of code.split('|').entries()){
   const lines=code.split('|').length,fh=Math.min(w*1.16/Math.max(3,line.length),h*.24)
   if(surfaces.swatch?.etch){
    const q=Math.min(h*.144,w/(Math.max(6,line.length)*1.041)),width=Math.min(.736*w,q*line.length*.69)
    p.print(line,x-.27*w+width/2,y+h*.165*(i-(lines-1)*.5),base+z+.09,width,q,{ink:'etch',bold:400,spread:.04})
   }else p.print(line,x,y+h*.23*(i-(lines-1)*.5),base+z+.09,w*.72,fh,{ink:'legendGrey',bold:i?600:700})
  }
 }
 function sop(p,x,y,w,h,leads,code,z=1.36){
  p.box('resin',x,y,.185,w,h,z,.175)
  p.cyl('carbon',x-w*.33,y-h*.32,.195+z,.245,.027,13)
  const pitch=h/(leads+.35)
  for(const s of sides)for(let i=0;i<leads;i++){
   const Y=y+(i-(leads-1)*.5)*pitch
   p.box('tin',x+s*(w/2+.29),Y,.09,1.2,pitch*.59,.13,.04)
   p.box('nickel',x+s*(w/2+.11),Y,.65,.56,pitch*.48,.18,.056)
   p.box('steel',x+s*(w/2+.33),Y,.17,.19,pitch*.48,.6,.055)
   p.box('silver',x+s*(w/2+.63),Y,.18,.65,pitch*.48,.196,.054)
  }
  if(code){
   const [a,b]=code.split('|')
   p.print(a,x,y-.55,z+.202,w*.8,.84,{ink:'legendGrey',italic:true})
   if(b)p.print(b,x,y+.54,z+.202,w*.84,.64,{ink:'legendGrey'})
  }
 }
 function choke(p,x,y,w=6.8,h=7.8,d=6.22,mark=''){
  p.box('ferrite',x,y,.126,w-.13,h-.12,d-.34,.33)
  p.box('choke',x,y,.38,w,h,d-.3,.28)
  for(const s of sides)p.box('tin',x+s*w*.42,y,.11,w*.216,h*.9,.98,.102)
  if(mark)p.print(mark,x,y,d+.105,w*.62,h*.25,{ink:'legendDark',bold:500})
 }
 function can(p,x,y,d=6.35,h=7.85,type='black',rating='561'){
  const r=d*.5
  if(type==='audio')p.cyl('mill',x,y,.136,r+.071,.36,40,.074)
  else p.plate('hard',rect(x,y,d+.12,d+.12,.96,3),.1,.45,.12)
  p.turn(type==='black'?'gunmetal':'amberWrap',x,y,[[0,.46],[r*.89,.46],[r-.08,.62],[r,.81],[r,1.26],[r-.17,1.43],[r-.14,1.54],[r,1.78],[r,h-.28],[r-.13,h-.1],[r-.41,h-.04],[r-.49,h-.16],[0,h-.16]],type==='audio'?44:22)
  p.cyl(type==='black'?'carbon':'gold2',x,y,h-.18,r-.38,.155,22,.024)
  if(type==='black'&&rating){
   const w=d*.57
   for(const [i,line]of [rating,'6.3 FP'].entries())p.print(line,x,y+(i?1:-1)*r*.199,h+.003,w,i?d*.14:d*.22,{ink:'legendGrey',bold:700})
  }
  if(type==='audio'){
   const {m,uv}=letter('85°C',{ink:'legendDark'})
   const span=1.267,center=PI+.89*Math.sin(y*.74),n=18
   const pt=(u,v)=>[x+(r+.014)*Math.cos(center+(u-.5)*span),y+(r+.014)*Math.sin(center+(u-.5)*span),h*.536+(.5-v)*1.09]
   const st=(u,v)=>[uv[0][0]+(uv[1][0]-uv[0][0])*(1-u),uv[0][1]+(uv[2][1]-uv[0][1])*v]
   for(let i=0;i<n;i++){
    const l=i/n,b=(i+1)/n
    p.graphic(m,[pt(b,0),pt(l,0),pt(l,1),pt(b,1)],[st(b,0),st(l,0),st(l,1),st(b,1)])
   }
   p.cyl('mill',x,y,h-.09,r-.51,.1,16,.024)
   for(let j=0;j<3;j++){
    const [x1,y1]=rot2([r*.57,0],j*2*PI/3,x,y)
    p.strip('titan',x,y,x1,y1,h+.016,.089)
   }
  }
 }
 function pair(p,x,y,pitch=2.54,r=.66,top=.64){
  for(const s of sides){
   p.cyl('tin',x+s*pitch/2,y,0,r,top,12,.149)
   p.box('nickel',x+s*pitch/2,y,top-.06,.48,.48,.323,.059)
  }
 }
 function solder(p,x,y,diameter=1.62,z=.072,sq=.62){
  const r=diameter*.5
  p.turn('tin',x,y,[[0,z],[r,z],[r*.98,z+.1],[r*.87,z+.234],[r*.55,z+.392],[r*.31,z+.45],[0,z+.45]],10)
  p.box('nickel',x,y,z+.29,sq,sq,.52,.068)
 }
 function hull(p,x,y,w,h,z=.067,l=.7){
  for(const s of sides)for(const t of sides){
   p.box('ink',x+w/2*s,y+t*(h/2-l*.5),z,.122,l,.014)
   p.box('ink',x+s*(w/2-l*.5),y+t*h/2,z,l,.122,.014)
  }
 }
 return {ceramic,row,qfn,sop,choke,can,pair,solder,hull}
}
