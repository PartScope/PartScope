// Fictional, deterministic calibration article. These are the ONLY sources
// the transport in this test can return. Neither the digital article nor
// its measurements belong to a commercial SKU or a production library.
import sharp from 'sharp'
import assert from 'node:assert/strict'
export const sku='PS-TJ47-880'
export const query='PartScope Offline CPU Coupon '+sku
const base='https://parts.example.org/fixture/'+sku.toLowerCase()
export const url=base+'/drawing.html',survey=base+'/board-index.html'
export const imageUrl=view=>'https://optics.example.org/fixture/'+sku.toLowerCase()+'/'+view+'.png'
export const views=['front','bare','back','side','angle','detail']
export const identity={category:'cpu',name:query,manufacturer:'PartScope Offline Coupon',sku,variant:'Synthetic QA specimen 47',batch:'',
 url,scopeNote:'虚构校验样件，仅供本地工作流测试。图纸、照片和厂商目录均为静态测试数据。'}
export const size=[88,54,8.7]
export const measurements='Outline 88 x 54 x 8.7 mm.'
export const facts=[
 ['插座','TP3','Fixture socket TP3.'],
 ['核心数','1','CPU cores 1.'],
 ['封装尺寸','88 x 54 x 8.7 mm','Envelope 88 x 54 x 8.7 mm.'],
 ['缓存','0 KB','Cache 0 KB.']
]
export const holes=[[5,5],[83,5],[83,49],[5,49],[28,27],[60,27]]
export function article(board=false){
 const id=board?'PS-JB47-882':sku
 const name=board?'PartScope Offline Board Coupon '+id:query
 const path=val=>board?val.replace(sku.toLowerCase(),id.toLowerCase()):val
 return {board,sku:id,query:name,url:path(url),survey:path(survey),imageUrl:view=>path(imageUrl(view)),
  identity:{...identity,name,sku:id,url:path(url),category:board?'board':'cpu'},
  facts:board?[
   ['板型','JB47','Board outline JB47.'],
   ['芯片组','MUX47','On-chip control MUX47.'],
   ['CPU 插座','Soldered FK48','Soldered FK48 CPU.'],
   ['内存槽','2 serial headers','2 serial headers on J1 and J2.'],
   ['存储接口','None','Storage connectors None.']
  ]:facts}
}
function sheets({board,query,sku,facts,url,survey}){
 const extra=board?'U1 processor and U2 single-pole memory switch are both FK48. U2 at 60.2 x 11.5 mm feeds J1 or J2 exclusively. J2 at 72 x 10 mm. Two identical three-pin serial memory sockets share one channel. No chipset package, PEG, M.2, SATA, USB4, LAN or Wi-Fi. Logic description only.':''
 const doc=Buffer.from('<html><head><meta charset="utf-8"><title>'+query+'</title></head><body><h1>'+query+
 '</h1> <p>OFFLINE TEST FIXTURE. NOT A COMMERCIAL PRODUCT.</p> <p>'+measurements+'</p>'+
 facts.map(([,,line])=>' <p>'+line+'</p> ').join('')+
 '<p>Laminate 1.60 mm. Four corner holes at 5/83 and 5/49 mm. Centre holes at (28,27) and (60,27). Aperture radius 1.85 mm.</p>'+
 '<p>'+extra+'</p><p>Test CPU carrier, FK48 LQFP, filter capacitor, folded choke, 3-contact header. Rear T47-PCB identifier, plated annuli and five test pads. Centre cooler T47. Calibration article only. See fixture drawings.</p></body></html>')
const index=Buffer.from('<html><head><title>QA reference list</title></head><body>'+sku+' has no boardview, CAD or netlist. Placement drawings only.</body></html>')
 return new Map([[url,[doc,'text/html']],[survey,[index,'text/html']]])
}
const metal='#acb0b6',plastic='#292b32'
const rect=(x,y,w,h,fill,r=.12)=>'<rect x="'+(x-w/2)+'" y="'+(y-h/2)+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'"/>'
const dot=(x,y,r,fill)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'"/>'
const cross=(x,y)=>rect(x,y,.38,2.8,'#38383d',0)+rect(x,y,2.8,.38,'#38383d',0)
function chip(){
 let out=rect(44,27,7,7,plastic,.18)+dot(41.35,24.35,.35,'#68676c')
 for(let i=0;i<12;i++)for(const s of [-1,1]){
  const n=(i-5.5)*.5
  out+=rect(44+n,27+s*4,.26,1,metal,.03)+rect(44+s*4,27+n,1,.26,metal,.03)
 }
 return out
}
function cooler(){
 let out=rect(44,27,22,22,'#737d87',.6)
 for(let i=0;i<5;i++)for(const s of [-1,1])out+=rect(44+s*(4.2+i*1.4),27,.69,20.5,'#c5cbd4')
 out+=rect(44,27,4.6,20.5,'#b0b6c2')
 return out+'<text x="44" y="27.57" font-family="monospace" font-size="1.85" text-anchor="middle" fill="#172534">T47</text>'
}
function plan(view,board){
 const blank='#eef2f4'
 let out=rect(44,27,88,54,'#18454c',1.5)
 for(const [x,y] of holes)out+=dot(x,y,1.85,blank)
 if(view==='back'){
  for(const [x,y] of holes)out+=dot(x,y,3.05,'#e2b244')+dot(x,y,1.97,'#18454c')+dot(x,y,1.85,blank)
  for(let j=0;j<5;j++)out+=rect(36+j*4,36,2.1,2.1,'#deb849')
  return '<g transform="translate(88 0) scale(-1 1)">'+out+'</g><text x="44" y="27.8" font-family="monospace" font-size="3.3" text-anchor="middle" fill="#eeeeee">T47-PCB</text>'
 }
 out+=rect(17,17,6.3,6.3,plastic,.48)+dot(17,17,3.04,metal)+rect(17,15.13,3.75,.45,'#45464b')
 out+=rect(17,34,13,7.34,'#474854',.48)+rect(11.2,34,1.38,4,'#bb8b6b')+rect(22.8,34,1.38,4,'#bb8b6b')
 out+=rect(72,20,9.31,4.355,'#e6dfcf')+rect(72,20,8.36,3.4,'#777a72')+
  [-2,0,2].map(v=>rect(72+v,20,.52,.52,'#e4c178')).join('')
 out+=dot(72,37,3,'#a1a6a9')+dot(72,37,2.34,'#c4cacc')+cross(72,37)
 out+=chip()
 if(board)out+='<g transform="translate(16.2 -15.5)">'+chip()+'</g>'+rect(72,10,9.31,4.355,'#e6dfcf')+rect(72,10,8.36,3.4,'#777a72')+
  [-2,0,2].map(v=>rect(72+v,10,.52,.52,'#e4c178')).join('')
 if(!['bare','detail'].includes(view))out+=cooler()
 return view==='angle'?'<g transform="matrix(.84 -.13 .17 .78 2 11)">'+out+'</g>':out
}
async function drawing(view,{sku,board}){
 const side=view==='side',detail=view==='detail'
 const vb=side?'-6 -8 100 24':detail?'36 19 16 16':'-6 -5 100 64'
 let content=plan(view,board)
 if(side)content=rect(44,7.9,88,1.6,'#18454c')+rect(44,6.35,9,1.5,plastic)+rect(44,2.8,22,5.6,metal)+
  rect(17,3.55,6.3,7.1,metal)+rect(17,4.822,13,4.556,'#454853')+rect(72,4.115,9.31,5.97,'#dbddcf')
 const badge=detail?'':('<text font-family="sans-serif" font-size="1.26" x="0" y="-1.7" fill="#1f444b">QA / '+sku+' / '+view.toUpperCase()+' / SYNTHETIC</text>')
 return sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="'+(side?432:detail?1800:1152)+'" viewBox="'+vb+'">'+
  rect(44,27,180,120,'#eef2f4')+content+badge+'</svg>')).png().toBuffer()
}
export async function offlineSources(product=article()){
 const source=sheets(product)
 for(const view of views)source.set(product.imageUrl(view),[await drawing(view,product),'image/png'])
 const log=[]
 const request=async raw=>{
  const key=String(raw)
  assert.ok(source.has(key),'Outbound requests are forbidden in fixture '+key)
  const [bytes,mime]=source.get(key)
  log.push(key)
  return {url:key,bytes:Buffer.from(bytes),mime,chain:[key]}
 }
 return {request,log}
}
// Known points read independently from this article's dimensional drawing.
export const fiducials=back=>holes.map(([x,y],i)=>({px:[(6+(back?88-x:x))*18,(5+y)*18],mm:[x,y],check:i>=4}))
export const windowOf=(x,y,w,h)=>[(6+x-w/2)*18,(5+y-h/2)*18,w*18,h*18]

