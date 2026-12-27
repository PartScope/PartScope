// A clipped nickel package is different from a bare square overmould.
// Empty areas below the laminate are intentional. No hidden BGA array is
// populated from an unrelated Samsung packaging drawing.
import {Shape} from 'three'
import sharp from 'sharp'
import {readGLB,io} from '../../stock/shape.mjs'
import {need} from '../../util.mjs'
import {solids,packageBody} from '../solids.mjs'
import {extrusion} from './chassis.mjs'

async function print(lib,ctx,f,p,surface,base){
 const photo=f.evidence[0]
 need(p.artwork&&photo?.box&&ctx.origin.get(photo.source)?.format==='image','有刷刻的封装需要指向实物局部')
 const {imprint}=await import('../patterns.mjs')
 const bytes=await imprint(lib,ctx.origin.get(photo.source),photo.box,'0',base,surface)
 return {...base,bytes}
}
async function nickel({ctx,f,p,lib}){
 const [w,h,d]=f.size
 need(f.kind==='ic'&&f.group==='semiconductor'&&f.scope==='common'&&f.mpn==='S4LV008'&&
  Math.abs(w-h)<.05&&w>=13.4&&w<=14.5&&d>=1&&d<=1.32,'Pascal 封装实测范围或标签不符')
 const s=solids()
 const plating=[[.544,.50,.453],.78,.39]
 const substrate=[[.011,.013,.016],.117,.53]
 s.rect('laminate',0,0,-d/2+.101,w,h,.202,.033,substrate)
 s.rect('mould compound',0,0,-d/2+.278,w-.67,h-.67,.152,.039)
 // From the top macro the plate is 95–97% of the dark carrier. Three
 // shallow clipped corners, with a larger diagonal adjacent to pin 1.
 const x=w*.478,y=h*.478,cut=w*.073,b=.061,r=.216
 const q=new Shape()
 q.moveTo(-x,cut-y);q.lineTo(-x,y-r)
 q.quadraticCurveTo(-x,y,r-x,y)
 q.lineTo(x-r,y);q.quadraticCurveTo(x,y,x,y-r)
 q.lineTo(x,r-y);q.quadraticCurveTo(x,-y,x-r,-y)
 q.lineTo(cut-x,-y);q.closePath()
 s.add('stamped lid',extrusion(q,d-.35,.175,b,9),plating)
 return print(lib,ctx,f,p,'stamped lid',await s.write())
}

async function negativeLabel({ctx,f,p,lib}){
 const [w,h,d]=f.size
 need(f.kind==='label'&&f.scope==='product'&&w<79&&h<21&&d<=.12&&d>.021,'仅支持单面 M.2 产品标贴')
 const base=await packageBody(f.size,{style:'foil'})
 const painted=await print(lib,ctx,f,p,'coated foil',base)
 const {doc}=await readGLB(painted.bytes)
 const tex=doc.getRoot().listTextures()[0]
 const [x,y,W,H]=f.evidence[0].box
 need(W<1800&&H<500,'请选择标贴本身')
 // Keep only the approved bands of the paper stock. The data strips
 // (PSID, serial, EUI and machine-readable marks) never enter the GLB.
 const layers=[]
 let total=0
 for(const n of p.enterprise.windows){
  const e=f.evidence[n]
  need(e?.source===f.evidence[0].source&&e?.box,'印刷窗口缺少实物框定')
  const [a,b,width,height]=e.box,left=a-x,top=b-y
  need([left,top,width,height].every(Number.isInteger)&&left>0&&top>0&&left+width<W&&top+height<H,'窗口不能超出本件标签')
  total+=width*height
  layers.push({left,top,input:await sharp(tex.getImage()).extract({left,top,width,height}).png().toBuffer()})
 }
 need(total>500&&total<.62*W*H,'产品标贴需要为设备唯一信息留出未采集区')
 const art=await sharp({create:{width:W,height:H,channels:3,background:'#202431'}}).composite(layers).removeAlpha().png().toBuffer()
 tex.setImage(art).setMimeType('image/png')
 return {...base,bytes:Buffer.from(await io().writeBinary(doc))}
}

async function flank({f,p,lib,ctx}){
 const [w,h,d]=f.size
 need(f.kind==='power'&&f.pins===10&&f.pitch===.5&&f.scope==='common'&&w===3&&h===3&&d<1.1&&d>.52,'仅限图示方形十处电极封装外观')
 const s=solids()
 s.rect('mould compound',0,0,.021,w,h-.06,d-.042,.059)
 for(const side of [-1,1])for(let i=0;i<5;i++){
  s.rect('tin terminal',(i-2)*.5,side*1.38,-d/2+.076,.22,.24,.152,.009,[[.641,.611,.572],.84,.337])
 }
 return print(lib,ctx,f,p,'mould compound',await s.write())
}

async function miniature({ctx,f,p,lib}){
 const s=solids()
 need(f.mount==='smd'&&f.scope==='common'&&f.kind==='other','微型器件仅限贴片外形')
 if(p.enterprise.profile==='mini-three'){
  need(!p.artwork&&f.pins===3&&f.size.join(',')==='1.3,1.05,0.51','仅支持图示三端封装')
  s.rect('mould compound',0,0,.028,.712,1.05,.454,.037)
  for(const [side,y] of [[-1,-.396],[-1,.396],[1,0]]){
   s.rect('tin terminal',.405*side,y,-.116,.178,.178,.181,.019,[[.636,.61,.589],.82,.345])
   s.rect('tin terminal',.531*side,y,-.209,.238,.18,.092,.023,[[.636,.61,.589],.82,.345])
  }
  return s.write()
 }
 need(f.size.join(',')==='1.62,1.22,0.51','金属小封装尺寸错误')
 s.rect('ceramic base',0,0,-.083,1.62,1.22,.344,.045,[[.085,.065,.055],.07,.576])
 s.rect('stamped lid',0,0,.17,1.57,1.169,.17,.075,[[.61,.588,.555],.73,.352])
 return print(lib,ctx,f,p,'stamped lid',await s.write())
}

export function m2Detail(input){
 switch(input.p.enterprise.profile){
  case 'pascal-nickel': return nickel(input)
  case 'masked-stock': return negativeLabel(input)
  case 'ten-end-square': return flank(input)
  case 'cap-16': case 'mini-three': return miniature(input)
  default: need(false,'未知的 M.2 工艺')
 }
}
