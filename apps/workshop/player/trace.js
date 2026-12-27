import {badges,banks,drives,mm,names,pathways,palette} from './routing.js'
import {compatible,bores} from './scene.js'

// Logical corridors. A trace in this layer corresponds to one PCIe lane, not one differential pair.
// Hand-routed in registered board coordinates. Endpoints are component anchors; inner layers are unknown.
const channels={
 PCI_E1:[[119,113],[119,130],[104,145],[104,163],[86,181]],
 PCI_E2:[[134,113],[134,145],[145,156],[145,187],[101,231],[101,243]],
 M2_1:[[155,85],[167,85],[187,105],[197,105],[215.3,123.3]],
 M2_2:[[108,108],[89,127],[89,139],[64.3,163.7],[59.3,163.7]],
 DIMMA2:[[155,77],[169,77],[179,67],[187.6,67]],
 DIMMB2:[[155,96],[168,96],[188,116],[195.9,116]],
 HDMI:[[114,68],[114,54],[71,11],[1,11]],
 ASM4242:[[105,83],[95,83],[52.1,40.1],[26.2,40.1]],
 USB_C1:[[26.2,37],[16.6,27.4],[.6,27.4]],
 USB_C2:[[26.2,40.2],[.6,40.2]],
 USB_C3:[[105,91],[84,91],[49.8,56.8],[.6,56.8]],
 PCH1:[[148,112],[159,123],[159,180],[181.4,202.4],[181.4,209]],
 PCH2:[[181.4,228],[181.4,238],[194,250.6]],
 M2_3:[[172,216],[162,216],[146.5,200.5],[125.8,200.5]],
 SATA_P34:[[191,218.6],[209,218.6],[225.8,201.8],[237.7,201.8]],
 RTL8126:[[174,211],[143,180],[130,180],[124.4,174.4],[20.9,174.4]],
 RJ45:[[20.9,174.4],[20.9,151],[8,138.1],[8,107.4]],
 WIFI:[[176,209],[141,174],[74,174],[24,124],[16.8,124]],
 ALC4080:[[172,222],[143,222],[133.7,231.3],[14.7,231.3]],
 JAUD1:[[14.7,231.3],[14.7,290.5],[23.2,299]],
 IO_AUDIO:[[14.7,231.3],[7,223.6],[7,135.5]],
 IO_USB1:[[182,209],[182,193],[134,145],[78,145],[39,106],[39,31],[16.3,8.3],[2.5,8.3]],
 LAN_USB:[[179,209],[149,179],[76,179],[13,116],[13,107.4],[5,107.4]],
 RTS5420:[[185,209],[185,197],[137,149],[73,149],[34,110],[34,78],[15.5,59.5]],
 IO_USB2:[[15.4,59.5],[15.4,37.8],[2.5,24.9]],
 IO_USB3:[[15.4,59.5],[2.5,46.6],[2.5,41.5]],
 M2_4:[[191,249],[166,224],[138,224]],
 M2_5:[[191,258],[171,258],[165,264],[89.7,264]],
 PCI_E3:[[191,262],[180,273],[87,273],[78,264],[60.6,264]],
 PCI_E4:[[198,266],[179.7,284.3],[60.6,284.3]],
 JUSBC1:[[207,247],[217,237],[217,202.5],[239.4,180.1]],
 JUSB1:[[210,251],[238.5,222.5]],
 JUSB2:[[210,255],[238.8,255]],
 JUSB3:[[201,266],[201,275],[177,299],[153.3,299]],
 JUSB4:[[194,266],[194,273],[168,299],[138.7,299]]
}
const ns='http://www.w3.org/2000/svg'
const svg=(tag,attrs,parent)=>{
 const n=document.createElementNS(ns,tag)
 for(const [key,value] of Object.entries(attrs))n.setAttribute(key,value)
 parent.appendChild(n)
 return n
}
const pos=(a,off=0)=>a.map(([x,y],i)=>{
 const first=a[Math.max(i-1,0)],last=a[Math.min(i+1,a.length-1)]
 const normal=([ax,ay],[bx,by])=>{
  const d=Math.hypot(bx-ax,by-ay)||1
  return [(ay-by)/d,(bx-ax)/d]
 }
 const p=normal(first,[x,y]),q=normal([x,y],last)
 const m=1+p[0]*q[0]+p[1]*q[1]
 return mm([x+off*(p[0]+q[0])/m,y+off*(p[1]+q[1])/m,1.25])
})
export function lanePaths(top,id){
 const p=channels[id],link=top[id]
 if(!p||!link||!link.on)return []
 const n=link.lanes||1,pitch=n>=8?1.18:1.44
 return Array.from({length:n},(_,a)=>pos(p,(a-(n-1)/2)*pitch))
}
const fmt=a=>a.map(v=>v.toFixed(2)).join(',')
const path=(points,project,owner)=>{
 let a=''
 for(const p of points){
  const v=project(p,owner)
  if(!v)return ''
  a+=(a?'L':'M')+fmt(v)
 }
 return a
}
const labelFor=id=>({DIMMA2:'通道 A',DIMMB2:'通道 B',PCH1:'芯片组 1',PCH2:'芯片组 2',USB_C1:'USB4 ①',USB_C2:'USB4 ②',USB_C3:'USB-C',SATA_P34:'SATA',AM5:'AM5',LAN_USB:'USB-A',IO_USB1:'USB-A',WIFI:'Wi-Fi 7'}[id]||id)
export function drawOverlay(root,stage,index,state,top,choose,axis){
 if(!root||!stage)return
 const {mode,part,length,lines,tags,cam}=state
 const trace=mode==='trace'
 const active=pathways(top,part||'AM5')
 const marked=part==='M2'||!!drives[part]
 const local=part&&lines&&mode!=='explode'&&part!=='M2'
 const todo=[],pins=[],labelNodes=[],zones=[]
 root.replaceChildren()
 const swatches=svg('g',{class:'areas'},root)
 const wires=svg('g',{class:'circuits'},root)
 const texts=svg('g',{class:'notations'},root)
 const button=(point,text,id,ink,options={})=>{
  const g=svg('g',{class:'callout '+(options.className||''),role:'button','aria-label':text,'data-tag':id,tabindex:-1},texts)
  const badgeWidth=(options.width||Array.from(text).reduce((a,t)=>a+(t.codePointAt(0)>255?12:7.6),17))
  const w=badgeWidth/2,h=options.small?9.4:12.5
  if(options.anchor){
   svg('circle',{r:10,fill:ink,'fill-opacity':'.27'},g)
   svg('circle',{r:4.6,fill:ink,stroke:'#1a1c20','stroke-width':'1.7'},g)
  }
  const box=svg('g',{},g)
  svg('rect',{x:-w,y:-h,width:w*2,height:h*2,rx:options.small?4:5,fill:'#15171b',stroke:ink,'stroke-opacity':'.74','stroke-width':.85},box)
  const t=svg('text',{x:0,y:.75,'text-anchor':'middle','dominant-baseline':'central',fill:ink,'font-size':options.small?10.6:11.65},box)
  t.textContent=text
  g.addEventListener('click',e=>{e.stopPropagation();choose(id)})
  labelNodes.push({g,point,id,h,w,box,options})
 }
 if(part==='ATX'){
  for(const [i,[x,y]]of bores.entries()){
   if(state.hole&&state.hole!==i+1)continue
   const circle=svg('circle',{fill:'none',stroke:'#ffc466','stroke-width':1.5,'stroke-dasharray':'5 3'},texts)
   const pt=mm([x,y,0]),edge=mm([x+5.7,y,0])
   if(!state.hole)button(pt,'0'+(i+1),'ATX'+(i+1),'#ffc466',{small:true,anchor:true,className:'bore'})
   todo.push(project=>{
    const c=project(pt),b=project(edge)
    circle.style.display=c&&b?'':'none'
    if(!c||!b)return
    circle.setAttribute('cx',c[0]);circle.setAttribute('cy',c[1])
    circle.setAttribute('r',Math.max(9.5,Math.hypot(c[0]-b[0],c[1]-b[1])))
   })
  }
 }
 if(marked&&mode!=='explode'&&(!trace||part!=='M2')){
  const visible=compatible(length)
  const ds=part==='M2'?banks.M2:[part]
  for(const id of ds){
   const d=drives[id],valid=visible.includes(id)
   const [x,y]=d.p,[a,b]=d.axis,z=d.z
   const linked=top[id].on
   const len=valid&&length?+length:Math.max(...d.sizes)
   const c=valid?(linked?'#ffbd52':'#e79479'):'#777d86'
   const at=(u,v,z2=z)=>mm([x+a*u-b*v,y+b*u+a*v,z2])
   const field=svg('g',{'data-drive':id,'data-length':len,class:valid?'compatible':'noFit'},swatches)
   const strip=svg('path',{class:'driveMask',fill:c,'fill-opacity':valid?.28:.075,stroke:c,'stroke-width':valid?1.55:1,'stroke-dasharray':valid?'':'4 3'},field)
   const box=[at(0,-11),at(len,-11),at(len,11),at(0,11)]
   if(valid){
    strip.addEventListener('click',()=>choose(id))
    zones.push({id,box})
   }
   todo.push(project=>{const a=path(box,project);strip.setAttribute('d',a?a+'Z':'')})
   for(const n of d.sizes.filter(n=>valid&&(!length||+length===n))){
    const h=svg('g',{},field)
    svg('circle',{r:4.5,stroke:c,'stroke-width':1.55,fill:'#101318'},h)
    svg('circle',{r:1.45,fill:c},h)
    pins.push({g:h,point:at(n,0)})
   }
   if(valid){
    const label=part==='M2'?id:id+'  ·  22'+len
    button(at(Math.min(len*.46,43),0),label,id,c,{small:part==='M2'})
   }
  }
  if(part==='M2'){
   for(const [id,k]of [['COVER1','1'],['COVER2','2'],['COVER34','3 + 4'],['COVER5','5']]){
    const lid=index[id],pt=lid.center
    const guide=svg('path',{class:'lift-guide',fill:'none',stroke:'#c7c8cb','stroke-width':.85,'stroke-dasharray':'3 5',opacity:'.43'},swatches)
    todo.push(project=>{
     const a=project(pt),b=project(pt,id)
     guide.setAttribute('d',a&&b?'M'+fmt(a)+'L'+fmt(b):'')
    })
   }
  }
 }
 if(trace||local){
  const lineOnly=!trace
  const parent=top[part]?.parent
  const ids=[...active].filter(id=>channels[id]&&top[id]?.on)
  const hubs=['AM5','PCH1','PCH2','RTS5420','ASM4242','RTL8126','ALC4080']
  for(const id of ids){
   const link=top[id],c=palette[link.tag]
   const wire=svg('g',{'data-bus':id,'data-lanes':link.lanes??'bus','data-speed':link.tag},wires)
   const tracks=lanePaths(top,id)
   const back=svg('path',{class:'wirebed',stroke:'#101218','stroke-opacity':lineOnly?.44:.75,fill:'none','stroke-linecap':'round','stroke-linejoin':'round'},wire)
   const routes=tracks.map(pts=>{
    const line=svg('path',{class:'channel',stroke:c,'stroke-opacity':lineOnly?.8:.98,'stroke-width':1.43,fill:'none','stroke-linejoin':'round','stroke-linecap':'round'},wire)
    return {pts,line}
   })
   const end=svg('circle',{r:3.1,stroke:'#101216','stroke-width':1.35,fill:c},wire)
   const center=pos(channels[id])
   todo.push((project,w,h)=>{
    const first=project(center[0]),far=project(center[1])
    let pitch=1
    if(first&&far) pitch=Math.hypot(first[0]-far[0],first[1]-far[1])/Math.hypot(center[0][0]-center[1][0],center[0][1]-center[1][1])
    const thick=link.lanes?Math.max(.69,Math.min(2.1,pitch*.57)):1.85
    back.setAttribute('stroke-width',Math.max(thick+2,(tracks.length-1)*(tracks.length>=8?1.18:1.44)*pitch+thick+1.3))
    back.setAttribute('d',path(center,project))
    for(const {pts,line} of routes){line.setAttribute('d',path(pts,project));line.setAttribute('stroke-width',thick)}
    const dst=project(center.at(-1));end.style.display=dst?'':'none'
    if(dst)end.setAttribute('transform','translate('+fmt(dst)+')')
   })
  }
  const showLabels=trace?[...active]:part==='PCH'?['PCH1','PCH2']:part==='DDR5'?banks.DDR5:part==='PCIE'?banks.PCIE:[]
  const selected=banks[part]||[part]
  for(const id of [...showLabels].sort((a,b)=>Number(selected.includes(b))-Number(selected.includes(a)))){
   const p=index[id],link=top[id]
   if(!p||!link||marked&&drives[id])continue
   if(trace&&active.size>6&&!hubs.includes(id)&&!selected.includes(id)&&!link.lanes&&!['WIFI','DIMMA2','DIMMB2'].includes(id))continue
   let point=p.center
   if(/^DIMM/.test(id))point=mm(id==='DIMMA2'?[186,63,18]:[196,121,18])
   const name=labelFor(id)+(!link.on?' · 停用':link.lanes&&link.tag!=='up'?' ×'+link.lanes:'')
   button(point,name,id,id==='AM5'?'#f3f2ed':palette[link.tag],{small:true,anchor:trace})
  }
 }
 if(tags&&!part&&!trace&&mode!=='explode'&&cam!=='side'){
  const targets=cam==='back'?[['REAR_PLATE','金属背板',57,178,-6],['SOCKET_BACK','背面扣具',130,91,-5],['NCT6687','Super I/O',115,231,-6]]:badges
  for(const [id,t,x,y,z]of targets)button(mm([x,y,z]),t,id,'#ffc466',{anchor:true})
 }
 let last=''
 stage.overlay((project,w,h,direction)=>{
  if(axis)drawAxis(axis,direction)
  const flipped=direction.z<-.16&&cam!=='back'&&mode!=='explode'
  const value=flipped?'hidden':'visible'
  if(last!==value){root.style.visibility=value;last=value}
  if(flipped)return
  for(const fn of todo)fn(project,w,h)
  for(const {g,point}of pins){
   const p=project(point)
   g.style.display=p?'':'none'
   if(p)g.setAttribute('transform','translate('+fmt(p)+')')
  }
  const used=[]
  for(const {g,point,id,h:halfH,w:halfW,options,box}of labelNodes){
   const loc=project(point,index[id]?id:undefined)
   if(!loc||loc[0]<1||loc[0]>w||loc[1]<1||loc[1]>h){
    g.style.display='none';continue
   }
   g.style.display=''
   g.setAttribute('transform','translate('+fmt(loc)+')')
   const dir=loc[0]<w*.5?-1:1
   const delta=options.anchor?dir*(halfW+11):0
   let left=Math.max(halfW+3,Math.min(w-halfW-3,loc[0]+delta))
   let y=loc[1],valid=false
   for(const off of [0,-24,24,-49,49,-74,74]){
    const u=loc[1]+off
    if(u>halfH+2&&u<h-halfH-2&&!used.some(([x0,y0,size])=>Math.abs(u-y0)<2*halfH+2&&Math.abs(left-x0)<size+halfW+4)){
     valid=true;y=u;break
    }
   }
   if(!valid&&options.anchor){box.style.display='none';continue}
   box.style.display=''
   box.setAttribute('transform','translate('+fmt([left-loc[0],y-loc[1]])+')')
   used.push([left,y,halfW])
  }
 })
 return ()=>stage.overlay(null)
}
function drawAxis(root,direction){
 const {x,y,z}=direction
 const m=Math.max(.00001,Math.hypot(x,z))
 const vals=[[z/m,x*y/m],[0,-m],[-x/m,z*y/m]]
 for(const [i,g] of Array.from(root.children).entries()){
  const [u,v]=vals[i]||[0,0]
  const dot=g.children[1],line=g.children[0],tag=g.children[2]
  line.setAttribute('x2',u*18);line.setAttribute('y2',v*18)
  dot.setAttribute('cx',u*18);dot.setAttribute('cy',v*18)
  tag.setAttribute('x',u*28);tag.setAttribute('y',v*28)
  tag.style.opacity=Math.hypot(u,v)>.38?'1':'0'
 }
}
