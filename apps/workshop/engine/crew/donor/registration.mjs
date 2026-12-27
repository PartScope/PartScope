// Coordinates are on the *donor PCB*, seen from the pin-1 side. The
// landing edge has a 0.5 mm step. Its deepest point, not a mounting hole,
// heatsink edge, gold pad or key crown, defines the zero-height datum.
import {calibrate,project,dist} from '../../../lib/spatial.js'
import {policy} from '../../../rules/contract.mjs'
import {hash,need,sha,round} from '../../util.mjs'
import {readUDIMMTable,measureUDIMM} from '../../production/dram/mechanical.mjs'
import {standards} from '../../production/dram/standards.mjs'
import {photograph} from './optical.mjs'
import {findRef} from './refs.mjs'
const prefix='local.standard-d5-udimm@'
const nominalX=68.10
const fixed=[1,30,41,56,90,109,127,144]
const RMS=a=>Math.sqrt(a.reduce((n,e)=>n+e*e,0)/a.length)
const asMM=a=>a.map(x=>round(x,5))
async function stock(lib,table,pinned){
 const row=lib.db.prepare('SELECT key,record,digest FROM stock WHERE key=?')
 const versions=['1.1.0','1.0.0']
 need(!pinned||versions.some(v=>pinned===prefix+v),'限定使用已核准的 288 针 DDR5 UDIMM 公共件')
 const s=need(pinned?row.get(pinned):versions.map(v=>row.get(prefix+v)).find(Boolean),'缺少 DDR5 UDIMM 公共件，请在公共库工作流完成标准件验收')
 const r=JSON.parse(s.record)
 const profile=need(standards.find(v=>v.id==='d5-udimm'&&v.version===r.version),'未登记的 UDIMM 公库版次')
 const {make,validate,...meta}=profile
 need(hash(r)===s.digest&&r.key===s.key&&r.key===prefix+r.version&&r.id==='local.standard-d5-udimm'&&
  r.license==='author'&&r.review&&r.revision==='PartScope/standard/1 '+hash(meta),'公库标准件签名或来源不符')
 const bytes=lib.get(r.model)
 need(sha(bytes)===r.model,'实装公库件已变化')
 const g=await measureUDIMM(bytes,{mode:'insert',face:'pin1',version:r.version,mechanics:table})
 need(g.contacts===288&&g.pitch===.85&&g.cross===5.95&&g.banks.join()==='75,69'&&g.key.x===nominalX,
  '独立 288 触点量规与防呆键方向不符')
 return {stock:{key:s.key,sha256:r.model,version:r.version,record:s.digest,contacts:g.contacts,
  rays:g.rays,pitch:g.pitch,cross:g.cross,pins:hash(g.pins)},pins:g.pins.filter(q=>q.face===1)}
}
// Innodisk M5UZ §8 p.10, Sides A/B. Latch lands are 2.10 mm from
// the edge at 14.60 + 1.50 and 8.00 + 1.50. The lower hole centres are
// 1.75 mm from either side and 1.75 mm above the 0.50 mm raised edge.
// Checkpoints and the optical key are *never* part of the fit.
function solve(obs,pins,width){
 const {holes,upper,lower,key,pads}=obs
 need(pads.length===144,'原片单面独立触点应有 144 枚，实际检出 '+pads.length+'。请核对两端圆孔')
 const points=[]
 const add=(name,feature,mm,check=false)=>points.push({name,px:feature.px,contrast:feature.contrast,mm,check})
 add('upper-left',upper[0],[2.10,16.10])
 add('upper-right',upper[1],[width-2.10,16.10])
 add('hole-left',holes[0],[1.75,2.25])
 add('hole-right',holes[1],[width-1.75,2.25])
 add('lower-left',lower[0],[2.10,9.50],true)
 add('lower-right',lower[1],[width-2.10,9.50],true)
 const rough=calibrate(points,'back',width,31.25)
 need(rough.mirrored&&rough.maxCheck<=policy.maxCheckMM,'独立卡扣位置未通过，检查左右顺序与孔心')
 const tips=pads.map((p,i)=>({name:'terminal-'+pins[i].number,px:p.px,mm:[pins[i].center,2.6],
  check:!fixed.includes(pins[i].number)}))
 const spot=(H,t)=>dist(project(H,t.px),t.mm)
 const coarse=tips.map(t=>spot(rough.H,t))
 need(Math.max(...coarse)<=policy.maxCheckMM&&RMS(coarse)<=policy.maxRmsMM,'实拍四点投影与独立触点不符，请核实卡扣、圆孔与真实键方向')
 const subset=[...points,...tips.filter(t=>!t.check)]
 const fit=calibrate(subset,'back',width,31.25)
 const {H,inverse}=fit
 const [kx,ky]=project(H,key.px),walls=key.walls.map(p=>project(H,p)[0])
 const left=tips.filter(t=>project(H,t.px)[0]<kx).length
 need(left===75&&tips.length-left===69,'照片实测触点分组与 1 脚面不符，不允许镜像倒置')
 need(walls[0]<kx&&kx<walls[1]&&Math.abs(walls[1]-walls[0]-1.5)<=2/obs.scale&&
  ky>.45&&ky<2.7&&Math.abs(kx-nominalX)<=.20,'光学键槽中心、宽度或方向与 75 + 69 针标准不符')
 const row=tips.map((t,i)=>({number:pins[i].number,px:t.px,at:asMM(project(H,t.px)),error:round(spot(H,t),5),check:t.check}))
 const intervals=row.slice(1).map((t,i)=>t.at[0]-row[i].at[0])
 const cross=intervals[74],pitch=(intervals.reduce((n,v)=>n+v,0)-cross)/142
 const residual=intervals.map((dx,i)=>Math.abs(dx-(i===74?5.95:.85)))
 need(Math.max(...residual)<=1.65/obs.scale&&Math.abs(pitch-.85)<=.01&&
  pads.every(t=>Math.abs(t.width-.60)<=1.5/obs.scale),'光学端子节距、宽度或跨槽中心距偏离公库量规')
 const hold=[...row.filter(t=>t.check).map(t=>t.error),...points.filter(t=>t.check).map(t=>spot(H,t)),Math.abs(kx-nominalX)]
 const maxCheck=Math.max(...hold)
 const rms=RMS([...hold,...subset.filter(t=>!t.check).map(t=>spot(H,t))])
 need(fit.mirrored&&rms<=policy.maxRmsMM&&maxCheck<=policy.maxCheckMM,'独立检查点偏差超过工位公差')
 return {schema:'PartScope/donor-plane/1',unit:'mm',origin:'lower-left',x:'right',y:'up',width,face:'pin1',
  pxToMM:H,mmToPX:inverse,rms:round(rms,5),maxCheck:round(maxCheck,5),
  banks:[left,tips.length-left],keyX:nominalX,points:subset,contactFit:fixed,
  evidence:{observed:row.length,checks:hold.length,coarse:round(Math.max(...coarse),5),pitch:round(pitch,5),cross:round(cross,5),
   key:asMM([kx,ky]),keyPixel:key.px,keyRims:key.walls,apparentWidth:round(walls[1]-walls[0],5),
   checkRMS:round(RMS(hold),5),terminals:hash(row),luminosity:obs.threshold},
  spanY:[2.25,16.1],limit:'仅适用物料所在的同侧 PCB 平面，16.10 mm 以上属投影外推。异高件有视差，不能用作封装精密尺寸或其他面的实测证据。'}
}
export async function register(lib,id,record,bytes,marks,stockKey){
 const ref=findRef(marks.id)
 need(record.id===ref.id&&record.sku===ref.sku&&sha(bytes)===record.hash&&ref.files[record.hash]===record.mime,'未授权原件或像素源已变化')
 const {doc}=lib.read(id),table=readUDIMMTable(lib,doc)
 const {stock:proof,pins}=await stock(lib,table,stockKey)
 const obs=await photograph(bytes,record,marks)
 const fit=solve(obs,pins,table.width)
 return {...fit,source:record.hash,mechanics:table.digest,drawings:table.sources.map(s=>({source:s.id,page:s.page,hash:s.hash})),
  stock:proof,level:'inferred',usage:ref.role}
}
