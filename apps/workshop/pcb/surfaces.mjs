// One factory instance per board. No project shares geometry, material atlases or stock placements.
import {createCanvas,GlobalFonts,Path2D} from '@napi-rs/canvas'
import sharp from 'sharp'
import {readFileSync} from 'node:fs'
export function surfacePalette(){
 const swatch={},textures=new Map()
 const rgb=h=>h.match(/../g).map(x=>{const v=parseInt(x,16)/255;return v>.04045?((v+.055)/1.055)**2.4:v/12.92})
 function material(k,hex,metal,rough,extra={}){
  const mat={name:k,base:rgb(hex),metal,rough,...extra};swatch[k]=mat;return mat
 }
 const grain=(name,repeat=11,strength=.36)=>({detail:name,repeat,strength})
 material('pcb','181b22',.19,.46,{...grain('matte',12,.11),coat:.34})
 material('core','605138',.08,.66)
 material('laminate','302f2c',.3,.62)
 material('lacquer','1f2128',.32,.39,{coat:.5})
 material('track','33353a',.23,.42)
 material('metal','36383c',.76,.33,grain('satin',18,.22))
 material('alloy','414247',.81,.32,grain('satin',18,.33))
 material('ceram','4d5055',.76,.39,grain('satin',18,.26))
 material('anodized','242529',.7,.36,grain('brushed',17,.3))
 material('basalt','26272a',.71,.36,grain('satin',14,.33))
 material('brushed','515357',.81,.33,grain('brushed',19,.34))
 material('mill','868991',.84,.26,grain('brushed',21,.35))
 material('shimmer','a8adb6',.83,.23,grain('brushed',23,.26))
 material('mirror','ced0d1',.86,.28,grain('brushed',25,.27))
 material('pearl','e5e6e8',.65,.31,grain('brushed',28,.22))
 material('pearlshade','a6aaaf',.71,.42,grain('satin',21,.3))
 material('titan','555963',.85,.26)
 material('steel','b0b3b4',.85,.31)
 material('silver','dad8ce',.92,.24)
 material('gunmetal','393d43',.82,.31)
 material('blackmetal','17181b',.73,.29)
 material('bolt','16181d',.78,.37)
 material('tin','bfc1bb',.81,.35)
 material('nickel','929799',.84,.28)
 material('copper','b87648',.86,.34)
 material('gold','edb85c',.9,.255)
 material('gold2','c29956',.87,.32)
 material('amberWrap','c98229',.47,.31,{coat:.38})
 material('contact','ffe1a0',.83,.31)
 material('nylon','17181b',.025,.52)
 material('resin','1d1e23',.03,.58,grain('matte',9,.14))
 material('carbon','333439',.07,.55)
 material('hard','101217',.04,.48)
 material('shadow','07080b',.025,.8)
 material('ceramic','bba181',.1,.52)
 material('coffee','77634f',.11,.5)
 material('choke','484a4f',.39,.52,grain('matte',8,.15))
 material('ferrite','393b43',.23,.57)
 material('rubber','242428',.005,.72)
 material('white','d9d9d5',.04,.42)
 material('ivory','f0ece2',.16,.4)
 material('ink','aeafb0',.1,.46)
 material('marker','727678',.35,.39)
 material('glass','171b23',.34,.17,{coat:.88})
 material('lens','272931',.25,.18,{coat:.95})
 material('silicon','252631',.72,.17,{coat:.35})
 material('jade','195146',.2,.43,{coat:.34})
 material('die','303147',.74,.15,{coat:.35})
 material('thermal','9b9ca0',.07,.78)
 material('sepia','473731',.23,.54)
 material('usbRed','a81522',.035,.46)
 material('usbGreen','14a676',.03,.55)
 material('usbPurple','7768ba',.03,.46)
 material('olive','6b7429',.16,.6)
 material('amber','da813c',.2,.46)
 material('led','f7f5e0',.2,.19,{lit:[2.5,1.26,.43],coat:.5})
 material('rgb1','fbe4a5',.1,.22,{lit:[3.95,2.44,.43],coat:.4})
 material('rgb2','faecd1',.14,.24,{lit:[4.1,1.43,.18],coat:.45})
 material('rgb3','fbf5c8',.18,.19,{lit:[3.18,3.3,.32],coat:.45})
 material('lightpipe','e9e3bf',.18,.27,{lit:[1.2,1.05,.34],coat:.5})
 material('display','bdbec2',.15,.27,{lit:[.45,.51,.56]})
 material('displayOff','53565c',.18,.26)
 material('biosRed','d13032',.15,.32)
 material('rgbDot','f5dba6',.19,.25)
 material('legend','fcfcfa',.14,.51,{baseMap:'marks',mask:.32})
 material('legendDark','34363a',.16,.45,{baseMap:'marks',mask:.4})
 material('legendGrey','96999c',.17,.5,{baseMap:'marks',mask:.32})
 function texcoord(m,p,n){
  const a=swatch[m]
  if(a.map)return a.map(p,n)
  if(!a.detail)return
  const val=n.map(Math.abs),t=val.indexOf(Math.max(...val))
  return [p[t===0?1:0]/a.repeat,p[t===2?1:2]/a.repeat]
 }
 const S=4096
 const marks=createCanvas(S,S),ctx=marks.getContext('2d')
 const glyphs=new Map()
 let X=6,Y=6,line=0
 const findCell=(width,height)=>{
  if(X+width+6>S){X=6;Y+=line+10;line=0}
  if(Y+height+6>S)throw Error('Text atlas full')
  const l=X,t=Y
  line=Math.max(line,height);X+=width+10
  return [l,t,width,height]
 }
 function region([x,y,w,h]){
  const l=x/S,t=y/S,r=(x+w)/S,b=(y+h)/S
  return [[l,t],[r,t],[r,b],[l,b]]
 }
 function symbol(key,ratio,draw,height=128,m='legend'){
  if(!glyphs.has(key)){
   const h=Math.min(500,height),w=Math.ceil(Math.min(1900,h*ratio))
   const rect=findCell(w,h)
   ctx.save();ctx.translate(rect[0],rect[1]);ctx.fillStyle='white';ctx.strokeStyle='white'
   draw(ctx,w,h);ctx.restore()
   glyphs.set(key,region(rect))
  }
  return {m,uv:glyphs.get(key)}
 }
 function letter(text,opts={}){
  const {ink='legend',font='Arial',bold=600,italic=false,spread=0,large=false}=opts
  // Skia's CSS parser can treat an intermediate font weight as a font size.
   // Keep atlas writes inside their cells by selecting one of the installed weights.
   const weight=100*Math.min(9,Math.max(1,Math.round(bold/100)))
   const h=large?113:50
  return symbol(text+'|'+font+'|'+weight+'|'+spread+'|'+italic+'|'+h,Math.min(28,.86*text.length+1),(g,w,H)=>{
   g.font=(italic?'italic ':'')+weight+' '+Math.floor(H*.98)+'px "'+font+'"'
   g.textAlign='left';g.textBaseline='middle'
   const width=g.measureText(text).width+Math.max(0,text.length-1)*spread*H
   g.translate(w*.025,H*.53);g.scale(.95*w/Math.max(1,width),1.18)
   if(!spread)g.fillText(text,0,0)
   else for(const c of text){g.fillText(c,0,0);g.translate(g.measureText(c).width+spread*H,0)}
  },h,ink)
 }
 async function prep(used){
  const need=new Set(Array.from(used).map(m=>swatch[m].detail))
  const size=512
  for(const key of ['brushed','satin','matte']){
   if(!need.has(key))continue
   const normal=Buffer.alloc(size*size*3),orm=Buffer.alloc(size*size*3)
   let state=519
   const rng=()=>((state=state*16807%2147483647)/2147483647-.5)
   for(let y=0;y<size;y++){
    const stripe=key==='brushed'?rng():0
    for(let x=0;x<size;x++){
     const i=(y*size+x)*3,dust=rng(),coat=rng()
     const nx=dust*(key==='brushed'?9:22),ny=coat*19+stripe*24
     normal[i]=128+nx;normal[i+1]=128+ny;normal[i+2]=Math.sqrt(127**2-nx**2-ny**2)+128
     orm[i]=255;orm[i+1]=235+(dust*.33+stripe*.6+coat*.07)*37;orm[i+2]=255
    }
   }
   for(const [k,b] of [['n',normal],['r',orm]])textures.set(key+'-'+k,await sharp(b,{raw:{width:size,height:size,channels:3}}).png({compressionLevel:6}).toBuffer())
  }
  if([...used].some(k=>swatch[k].baseMap==='marks')){
   const h=Y+line+6
   console.log('Marking atlas · '+glyphs.size+' items / '+h+' px')
   textures.set('marks',await marks.encode('png'))
  }
 }
 return {swatch,textures,material,texcoord,symbol,letter,prep}
}
