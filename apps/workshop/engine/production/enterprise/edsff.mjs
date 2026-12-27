import {Shape,Path} from 'three'
import {solids} from '../solids.mjs'
import {need} from '../../util.mjs'
import {rounded,bore,extrusion,ring} from './chassis.mjs'

// Device-side sections, in millimetres. No package, controller, inner PCB
// or visible copper is inferred from a closed enterprise storage module.
const satin=[[.485,.506,.548],.86,.365]
const face=[[.587,.614,.646],.76,.405]
const milled=[[.661,.674,.703],.94,.284]
const seam=[[.029,.03,.033],.37,.58]
const black=[[.059,.049,.047],.76,.32]
const dark=[[.018,.013,.012],.53,.44]
function cap(l,w,d){
 need(l===w&&l>=2.1&&l<=4.5&&d>=.42&&d<=1.25,'十字帽须按照片标定外径和深度')
 const s=solids(),r=l/2
 s.circle('recess bottom',0,0,-d*.25,l*.965,d*.50,dark)
 const q=new Shape()
 q.absarc(0,0,r-.045,0,2*Math.PI,true)
 const slot=new Path(),a=r*.124,b=r*.53
 slot.moveTo(-a,-b)
 for(const [x,y] of [[a,-b],[a,-a],[b,-a],[b,a],[a,a],[a,b],[-a,b],[-a,a],[-b,a],[-b,-a],[-a,-a]])slot.lineTo(x,y)
 slot.closePath();q.holes.push(slot)
 s.add('black oxide cross head',extrusion(q,d*.5,d*.25,.045,16),black)
 return s.write()
}
// SFF-TA-1006 rev 2.0, figs 5-3/5-4. The E11 through-holes and E12
// counterbores are stepped from the cooling side, never from the label.
function tabs(s,W,near,far,z){
 for(const [thick,center,r] of [[1.2,z+.6,2.35],[1,z+1.7,1.35]]){
  const q=rounded(0,0,6.25,W,.33)
  for(const y of [near,far])bore(q,3.25,y,r)
  // Keep the separate axial ranges for the production obstruction test.
  s.add(r>2?'counterbore flange':'latch shoulder',extrusion(q,thick,center,0,16),satin)
 }
}
function metricBox(s,label,x1,x2,y1,y2,z1,z2,r,m){
 s.rect(label,(x1+x2)/2,(y1+y2)/2,(z1+z2)/2,x2-x1,y2-y1,z2-z1,r,m)
}
// A fin cross-section with a small root fillet, 0.51 mm web and rounded
// tip. Extrusion along +X instead of instanced rectangular strips.
function fin(s,y,x0,x1,z,height){
 const q=new Shape(),h=height-.145
 q.moveTo(0,-.61)
 q.quadraticCurveTo(.015,-.332,.29,-.332);q.lineTo(h,-.26)
 q.quadraticCurveTo(height,-.26,height,-.111);q.lineTo(height,.111)
 q.quadraticCurveTo(height,.26,h,.26);q.lineTo(.29,.332)
 q.quadraticCurveTo(.015,.332,0,.61);q.closePath()
 const g=extrusion(q,x1-x0,(x1+x0)/2)
 s.add('extrusion web',g.rotateY(Math.PI/2).translate(0,-y,z),satin)
}
function ruler(l,w,d,p){
 need(l===111.25&&w===33.75&&d===15,'鳍片外壳仅接受 15 mm E1.S 工艺')
 const s=solids(),x=6.25,low=-2,top=7.5,span=(p.finCount-1)*p.finPitch
 need(span<=24.4&&p.finPitch>=1.32,'鳍片间隙不足或超过散热区域')
 tabs(s,w,3.55,30.05,low)
 metricBox(s,'heat spreader',x,l,0,w,low,1.41,.19,satin)
 for(let j=0;j<p.finCount;j++)fin(s,w/2-span/2+j*p.finPitch,12,l,low,5.5)
 // Recess the edge of the cover about the mating card instead of passing
 // a false edge-to-edge seam through the FR4 tongue.
 metricBox(s,'body',x+.04,l-.57,.11,w-.11,1.41,6.69,.21,satin)
 metricBox(s,'inner return',l-.57,l,.18,w-.18,3.69,6.69,.10,face)
 metricBox(s,'upper shoulder',l-.57,l,.12,3.06,1.41,3.69,.10,satin)
 metricBox(s,'lower shoulder',l-.57,l,21.77,w-.12,1.41,3.69,.10,satin)
 metricBox(s,'card root shadow',l-.57,l-.02,3.06,21.77,1.41,3.69,.04,seam)
 metricBox(s,'perimeter gasket',x+.09,l-.09,.14,w-.14,6.69,6.85,.06,seam)
 const [[xa,ya],[xb,yb]]=[...p.bosses].sort(([a],[b])=>a-b)
 need(xa>x+1.76&&xa<x+6&&xb>l-6&&xb<l-1.9&&ya>2.2&&ya<4&&yb>w-4&&yb<w-2.2,'盖板孔位超出边界')
 const panel=new Shape(),r=2.08
 panel.moveTo(x+.215,-ya-r)
 panel.lineTo(xa,-ya-r)
 panel.absarc(xa,-ya,r,-Math.PI/2,0,false)
 panel.lineTo(xa+r,-.255)
 panel.lineTo(l-5.7,-.255);panel.lineTo(l-5.7,-4.14)
 panel.quadraticCurveTo(l-5.7,-4.83,l-5.01,-4.83)
 panel.lineTo(l-.215,-4.83);panel.lineTo(l-.215,r-yb)
 panel.lineTo(xb,r-yb);panel.absarc(xb,-yb,r,Math.PI/2,Math.PI,false)
 panel.lineTo(xb-r,.255-w);panel.lineTo(x+5.7,.255-w);panel.lineTo(x+5.7,4.14-w)
 panel.quadraticCurveTo(x+5.7,4.83-w,x+5.01,4.83-w)
 panel.lineTo(x+.215,4.83-w);panel.closePath()
 for(const [a,b] of [[x+2.88,w-2.5],[l-2.88,2.5]])s.rect('folded tab',a,b,7.175,5.14,4.33,.65,.104,satin)
 for(const [a,b] of p.bosses){
  ring(s,'turned seat',milled,a,b,6.945,1.74,1.52,.18)
  s.circle('seat floor',a,b,6.88,3,.06,dark)
 }
 s.add('brushed face',extrusion(panel,top-6.85,(top+6.85)*.5,.077,20),face)
 return s.write()
}
export function edsff({ctx,f,p,lib}){
 const spec=p.enterprise,[l,w,d]=f.size
 if(spec.profile==='compliance-foil')return (import('./foil.mjs')).then(q=>q.foil({ctx,f,p,lib}))
 need(!p.artwork,'EDSFF 机械件不接受商品投影')
 if(spec.profile==='cross-recess-head'){
  need(f.kind==='fastener'&&f.scope==='common','螺丝帽必须从公共库调用')
  return cap(l,w,d)
 }
 need(f.kind==='base'&&f.scope==='product'&&f.material==='aluminium','外壳须绑定对应型号')
 if(spec.profile==='ruler-fins')return ruler(l,w,d,spec)
 if(spec.profile==='ruler-flat')return longRuler(l,w,d,spec)
 if(['flat-e3','flat-e3l'].includes(spec.profile))return flat(l,w,d,spec)
 need(false,'缺少该型号的外壳断面')
}

const blue=[[.159,.223,.31],.71,.48]
const graphite=[[.015,.015,.018],.68,.5]
const slotMetal=[[.393,.301,.174],.85,.31]
const green=[[.008,.089,.051],.20,.41]
const padFinish=[[.812,.502,.213],.94,.277]
const leds=[[.105,.142,.153],.06,.175]
function windowSlot(q,x,y,w,h,r){
 const cut=rounded(x-w/2,y-h/2,w,h,r)
 q.holes.push(cut)
}
// SFF-TA-1008, figs 5-1, 5-2, 5-3 and 5-5. Datum B is on the
// opposite side when the card edge points right. The holes have two
// different axial ranges and the lead-in is larger than the bore.
function frame(s,l,w,d,long,skin){
 const lo=-d/2+.66,hi=d/2-.66
 const side=3.62,stop=3.66,lead=.315
 const y0=w-27.7
 for(const [r,start,end] of [[1.625,0,lead],[1.29,lead,side]]){
  const t=end-start
  for(const y of [(start+end)/2,w-(start+end)/2]){
   const panel=rounded(stop+.038,lo+.038,l-stop-.076,hi-lo-.076,.23)
   bore(panel,l-7.45,0,r+.038)
   s.add('side M3 bore '+r,extrusion(panel,t,0,.038,15).rotateX(Math.PI/2).translate(0,-y,0),skin)
  }
 }
 for(const [r,start,end] of [[1.625,0,lead],[1.29,lead,stop]]){
  const q=rounded(.042,lo+.04,w-.084,hi-lo-.08,.255),t=end-start
  // q.x = increasing device Y and q.y = -Z. Rotate the extrusion so that
  // q.x follows world -Y, q.y is world +Z and the opening faces -X.
  for(const y of [w-5,w-73])bore(q,y,0,r+.04)
  for(const y of [w-27.07,w-35.07])bore(q,y,-1.18,.712)
  if(long)for(const y of [w-16.5,w-45.85,w-53.78,w-61.69])windowSlot(q,y,.25,6.29,3.32,.56)
  const g=extrusion(q,t,0,.04,16).rotateX(Math.PI/2).rotateZ(-Math.PI/2)
  s.add('front M3 bore '+r,g.translate((start+end)/2,0,0),skin)
 }
 for(const y of [w-27.07,w-35.07]){
  const q=new Shape();q.absarc(0,0,.65,0,2*Math.PI)
  s.add('status lens',extrusion(q,1.1,0,.07,16).rotateY(Math.PI/2).translate(.868,-y,1.18),leds)
 }
 metricBox(s,'core shadow',stop,l-.71,side,w-side,lo,hi,.18,skin)
 for(const [a,b] of [[side,y0-9.82],[y0+9.82,w-side]])metricBox(s,'end flange',l-.71,l,a,b,lo,hi,.13,skin)
 for(const [a,b] of [[lo,-1.03],[1.03,hi]])metricBox(s,'port bezel',l-.71,l,y0-9.82,y0+9.82,a,b,.07,skin)
 if(long)for(const y of [w-16.5,w-45.85,w-53.78,w-61.69]){
  metricBox(s,'vent shadow',2.52,stop,y-3.02,y+3.02,-1.78,1.28,.17,dark)
  metricBox(s,'vent lip',.92,2.52,y-2.98,y+2.98,-1.45,-1.17,.069,skin)
 }
}
// Rectangular spring contact photographed in the E3.S underside cutout.
// Two cut windows and two raised cantilevers. No electrical identity implied.
function springPlate(s,x,y,z){
 const q=rounded(x-4.17,y-3.19,8.34,6.38,.21)
 for(const yc of [y-1.42,y+1.42]){
  windowSlot(q,x+2.32,yc,1.51,1.73,.32)
  windowSlot(q,x-1.65,yc,3.85,1.76,.38)
  s.rect('folded spring',x+2.41,yc,z,1.23,1.24,.22,.06,slotMetal)
  for(const [dx,dz,len,slope] of [[-2.65,-.055,1.72,.115],[-.835,-.131,1.96,-.144]]){
   const g=extrusion(rounded(-len/2,-.633,len,1.266,.12),.17,0,.027)
   s.add('spring arm',g.rotateY(slope).translate(x+dx,-yc,z+dz),slotMetal)
  }
 }
 s.add('spring stamp',extrusion(q,.22,z+.05,.042),slotMetal)
}
// Visible auxiliary copper is independently counted from the sample. It
// is not the x4 device edge and has no claimed function or hidden pads.
function copperStrip(s,p){
 const [x,y]=p.fingers
 need(x>2.4&&x<4.55&&y>56&&y<63,'辅助露铜位置与端部观察窗偏离')
 s.rect('edge window resist',x+1.11,y,3.2875,6.66,12.05,.235,.035,green)
 for(let i=0;i<p.pads;i++)s.rect('exposed test lands',x,y+(i-(p.pads-1)/2)*p.pitch,3.4225,3.62,.46,.035,.015,padFinish)
}
function flat(l,w,d,p){
 const long=p.profile==='flat-e3l',skin=long?graphite:blue
 need(w===76&&d===7.5&&Math.abs(l-(long?135.2:105.75))<.005,'仅支持 E3 1T 实测外壳')
 const s=solids()
 frame(s,l,w,d,long,skin)
 const vent=long?p.fingers:p.spring
 const [x,y]=vent
 need(x>2&&x<6.1&&y>53&&y<65,'端面窗口无法定位')
 for(const side of [1,-1]){
  const hasCut=(side===1)===long,winW=long?14.2:6.97,winL=long?9.39:9.18
  const q=new Shape(),t=.102,r=.45
  if(side===1&&!long){
   q.moveTo(.986,-1.77)
   q.lineTo(.986,-8.86);q.lineTo(.10,-8.86)
   q.lineTo(.10,8.86-w);q.lineTo(.986,8.86-w);q.lineTo(.986,1.77-w)
   q.quadraticCurveTo(.986,.99-w,1.78,.99-w)
   q.lineTo(15.32,.99-w);q.lineTo(15.32,t-w)
   q.lineTo(l-15.04,t-w);q.lineTo(l-15.04,.99-w)
   q.lineTo(l-.12,.99-w);q.lineTo(l-.12,-.99)
   q.lineTo(l-15.04,-.99);q.lineTo(l-15.04,-t)
   q.lineTo(15.32,-t);q.lineTo(15.32,-.99)
   q.lineTo(1.77,-.99);q.quadraticCurveTo(.986,-.99,.986,-1.77);q.closePath()
   for(const f of [0,1]){
    const a=f?w-.822:.052,b=f?w-.052:.822
    metricBox(s,'folded frame',.05,15.14,a,b,3.17,3.716,.09,skin)
    metricBox(s,'folded frame',l-14.86,l-.05,a,b,3.17,3.716,.09,skin)
    metricBox(s,'end return',.05,.812,f?w-8.68:.82,f?w-.82:8.68,3.17,3.716,.09,skin)
   }
  }else if(side===1&&long){
   const a=p.bosses.filter(([x])=>x<l-13),seat=3.23
   need(a.length===4&&a.filter(([,y])=>y<w/2).length===2,'E3.L 前排及中排沉台位置错误')
   for(const v of [0,w-2.08])metricBox(s,'flanged rail',.065,l-.066,v,v+2.08,3.17,3.74,.088,skin)
   const upper=a.filter(([,y])=>y<w/2).sort(([a],[b])=>a-b)
   const lower=a.filter(([,y])=>y>w/2).sort(([a],[b])=>b-a)
   q.moveTo(.44,-2.32)
   for(const [x,y] of upper){
    q.lineTo(x-seat,-2.32);q.lineTo(x-seat,-y)
    q.absarc(x,-y,seat,Math.PI,2*Math.PI,false)
    q.lineTo(x+seat,-2.32)
   }
   q.lineTo(l-.48,-2.32)
   q.lineTo(l-.48,2.32-w)
   for(const [x,y] of lower){
    q.lineTo(x+seat,2.32-w);q.lineTo(x+seat,-y)
    q.absarc(x,-y,seat,0,Math.PI,false)
    q.lineTo(x-seat,2.32-w)
   }
   q.lineTo(.44,2.32-w)
   q.lineTo(.44,-y-winW/2);q.lineTo(winL-r,-y-winW/2)
   q.quadraticCurveTo(winL,-y-winW/2,winL,r-y-winW/2)
   q.lineTo(winL,winW/2-y-r);q.quadraticCurveTo(winL,winW/2-y,winL-r,winW/2-y)
   q.lineTo(.44,winW/2-y);q.closePath()
   for(const [x,y] of p.bosses){
    const end=x>l-13
    if(end)windowSlot(q,x+1.27,y,9.04,6.5,3.23)
    // Separate cast boss, black perimeter gasket and bright removable cap.
    const pad=end?rounded(x-2.999,y-3,8.49,6,2.95):rounded(x-3,y-3,6,6,2.985)
    bore(pad,x,y,2.275)
    s.add('mounting saddle',extrusion(pad,.473,3.4065,.053,18),graphite)
   }
  }else{
  q.moveTo(t+r,-t)
  q.lineTo(l-t-r,-t);q.quadraticCurveTo(l-t,-t,l-t,-t-r)
  q.lineTo(l-t,t-w+r);q.quadraticCurveTo(l-t,t-w,l-t-r,t-w)
  q.lineTo(t+r,t-w);q.quadraticCurveTo(t,t-w,t,t-w+r)
  if(hasCut){
   q.lineTo(t,-y-winW/2);q.lineTo(winL-r,-y-winW/2)
   q.quadraticCurveTo(winL,-y-winW/2,winL,r-y-winW/2)
   q.lineTo(winL,winW/2-y-r);q.quadraticCurveTo(winL,winW/2-y,winL-r,winW/2-y)
   q.lineTo(t,winW/2-y)
  }
  q.lineTo(t,-r-t);q.quadraticCurveTo(t,-t,t+r,-t);q.closePath()
  }
  if(side===1)for(const [a,b] of p.bosses){
   const radius=long?2.24:1.88
   need(a>radius+.2&&a<l-radius-.2&&b>radius+.2&&b<w-radius-.2,'螺帽落在面板之外')
   if(hasCut)need(a>winL+radius||Math.abs(b-y)>winW/2+radius,'螺孔占用边沿开口')
   if(!long)bore(q,a,b,radius)
   ring(s,'countersink',black,a,b,3.28,radius-.08,long?2.028:1.545,.135)
   s.circle('countersink shadow',a,b,3.213,long?4.02:3.1,.066,dark)
  }
  s.add(side===1?'top pan':'bottom pan',extrusion(q,.58,side*3.46,.055,18),skin)
  metricBox(s,'panel return',.145,l-.145,.148,w-.148,side>0?3.09:-3.17,side>0?3.17:-3.09,.029,dark)
 }
 if(long)copperStrip(s,p)
 else springPlate(s,x,y,-3.371)
 return s.write()
}


// 9.5 mm E1.L, primary face only. The external carrier is detachable
// and outside C1 (318.75 mm). Only the standardized two-step latch land
// belongs to this model. No label, openings or artwork on the blind side.
function longRuler(l,w,d,p){
 need(l===311.25&&w===38.4&&d===9.5,'只接受 E1.L 对称 9.5 mm 机身')
 const s=solids()
 tabs(s,w,4.1,34.3,2.55)
 const top=rounded(6.365,1.035,l-6.485,w-2.07,.33)
 const [foot,deck]=[2.27,3.57],sleeve=rounded(6.35,.86,l-9.23,w-1.72,.338)
 for(const [x,y] of p.bosses){
  need(x>9&&x<l-4&&y>2.75&&y<w-2.75,'开孔不在上盖的实测范围')
  // The six features in the near-edge macro are open female recesses,
  // not bright Phillips heads. Model the two visible steps only.
  bore(top,x,y,1.374)
  bore(sleeve,x,y,1.046)
  ring(s,'turned recess',milled,x,y,3.893,1.276,.985,.646)
  ring(s,'exposed lip',satin,x,y,4.284,1.298,1.133,.136)
  s.circle('blind bore',x,y,2.475,2.01,.361,seam)
 }
 s.add('plate seat',extrusion(sleeve,deck-foot,(foot+deck)/2,.04,19),satin)
 s.add('satin lid',extrusion(top,4.75-deck,(4.75+deck)/2,.072,17),face)
 for(const c of [0,w-.833])metricBox(s,'rolled rail',6.25,l,c,c+.833,-4.68,4.738,.109,satin)
 metricBox(s,'unobserved base',6.25,l,.825,w-.825,-4.75,-3.63,.083,satin)
 metricBox(s,'reveal',6.25,l-2.88,.842,w-.842,-3.63,foot,.093,seam)
 // End-face macro: the exposed glass fibre edge and green mask are
 // visible within the 1C mouth. Stop at the edge of the library part.
 metricBox(s,'exposed laminate',l-2.88,l-.737,1.03,w-1.03,-.785,.73,.037,[[.176,.095,.052],.13,.525])
 metricBox(s,'mask return',l-2.88,l-.737,1.03,w-1.03,.73,.785,.018,green)
 metricBox(s,'edge root',l-.737,l,3.175,21.655,-.785,.785,.026,green)
 return s.write()
}

