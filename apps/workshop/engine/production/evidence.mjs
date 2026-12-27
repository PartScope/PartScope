import {calibrate,project,dist} from '../../lib/spatial.js'
import {policy} from '../../rules/contract.mjs'
import {need,hash,exactKey,round,Problem} from '../util.mjs'
import {planType} from './contract.mjs'

const index=(list,title)=>{
 const items=new Map()
 for(const entry of list){
  need(!items.has(entry.id),title+'编号重复 '+entry.id)
  items.set(entry.id,entry)
 }
 return items
}
const inImage=([x,y,w,h],s)=>x>=0&&y>=0&&w>0&&h>0&&x+w<=s.width+.01&&y+h<=s.height+.01
const picture=['front','back','exterior','detail','die','logo']
const batchRoles=['front','back','exterior','detail','identification','boardview','report']
const verifyBox=(box,s,title)=>{
 need(s.format==='image'&&inImage(box,s),title+' 超出原图，坐标按原始像素填写',422,'SOURCE_REGION')
}
const sourceFields=({hash,format,revision,boardNo,batch,owner,url,terms,origin,view,role,quarantine,originalWidth,originalHeight,frame})=>
 ({hash,format,revision,boardNo,batch,owner,url,terms,origin,view,role,quarantine,originalWidth,originalHeight,frame})
export function checkEvidence(lib,doc,input,{blobs=true}={}){
 const plan=planType.parse(input)
 const {identity}=doc
 need(!doc.sandbox,'演练工程不能进入产品装配流程')
 need(doc.id===plan.id&&identity.sku&&exactKey(identity.sku)===exactKey(plan.sku)&&
   identity.batch&&exactKey(identity.batch)===exactKey(plan.variant),'检查工程、SKU、样品批次，禁止套用另一版的清单',409,'SAMPLE_CHANGED')
 const [width,height]=plan.size
 // An exactly-on-limit point can land a few floating-point units to either
 // side after homography projection. Keep the test on unrounded millimetres.
 const projectionEpsilon=4*Number.EPSILON*Math.max(1,width,height)
 const src=index(plan.sources,'资料'),photos=new Map(),hashes=new Set(),align={},origin=new Map()
 const family=index(plan.families,'模型要求'),parts=index(plan.parts,'零件'),areas=index(plan.areas,'分区')
 const byHash=new Map(doc.sources.map(s=>[s.hash,s]))
 for(const a of src.values()){
  const s=need(byHash.get(a.hash),'缺少已归档原件 '+a.id+'，链接或生成记录不能证明点位',422,'MISSING_SOURCE')
  need(!hashes.has(a.hash),'同一资料不能重复充当独立证据 '+a.id)
  hashes.add(a.hash)
  need(!s.quarantine&&s.owner!=='fixture'&&s.role!=='other'&&!(s.format==='text'&&s.owner==='own')&&
    !s.productionLog&&!/^PartScope\s*·\s*(?:离线建模|程序|组装)/.test(s.origin||''),'不能将生成记录、隔离文件或演练件作证 '+a.id,422,'SELF_REFERENCE')
  if(blobs)lib.get(a.hash)
  if(batchRoles.includes(a.role))need(exactKey(s.batch)===exactKey(plan.variant),'批次与资料不一致 '+a.id,422,'BATCH')
  if(picture.includes(a.role))need(s.format==='image',a.id+' 需要已保存的原始图像')
  if(a.role==='report')need(s.format==='report','识别报告需先通过字段清洗')
  if(a.role==='boardview')need(s.format==='board'&&doc.board.mode==='bound'&&doc.board.source===s.id,'点位图尚未绑定同一板号和版本')
  if(a.role==='drawing'||a.role==='datasheet')need(['pdf','image'].includes(s.format),'尺寸依据需要尺寸图或 PDF')
  if(a.page!=null)need(s.format==='pdf'&&a.page<=s.pages,'无效页码 '+a.id)
  if(a.registration){
   need(s.format==='image'&&['front','back','exterior','detail'].includes(a.role),'配准仅接受本批次实物照片')
   const {points,side}=a.registration
   need(Math.max(s.originalWidth,s.originalHeight)>=policy.viewMinPx,'原始照片过小，不能单独定位 '+a.id)
   for(const {px:[x,y],mm:[u,v]} of points)need(x>=0&&x<s.width&&y>=0&&y<s.height&&u>=0&&u<=width&&v>=0&&v<=height,'配准点越界 '+a.id)
   let fit
   try{fit=calibrate(points,side,width,height)}catch(error){throw new Problem(a.id+' '+error.message)}
   need(fit.rms<=policy.maxRmsMM&&fit.maxCheck!=null&&fit.maxCheck<=policy.maxCheckMM&&fit.mirrored===fit.expected&&fit.coverage>=.35,
     a.id+' 配准失败，检查独立点、方向和覆盖。RMS '+round(fit.rms,3)+' mm，最大检查误差 '+(fit.maxCheck??'未测'),422,'ALIGNMENT')
   align[s.id]={...fit,width,height,side,points,hash:s.hash}
   photos.set(a.id,{...s,fit,side})
  }
  origin.set(a.id,s)
 }
 const front=photos.get(plan.frontPhoto),back=photos.get(plan.backPhoto)
 if(plan.coverage==='front-envelope'){
  const cut=(ok,note)=>need(ok,note,422,'EXTERIOR_ONLY')
  cut(doc.category==='ssd'&&plan.assemblyDatum==='envelope'&&plan.backPhoto===null&&front?.side==='front'&&src.get(plan.frontPhoto).role==='front','单面预览只用于有已配准正面的存储器外壳')
  cut(plan.sources.some(s=>s.role==='detail'&&s.id!==plan.frontPhoto&&origin.get(s.id)?.format==='image'),'请提供同一样品的独立局部照片')
  cut(plan.sources.some(s=>['drawing','datasheet'].includes(s.role)&&origin.get(s.id)?.format==='pdf'&&origin.get(s.id)?.owner==='maker'),'单面装配需要归档原厂或标准机构的尺寸 PDF')
  cut(plan.families.every(f=>['base','contact','fastener','label'].includes(f.kind))&&plan.parts.every(p=>p.side==='front'),'只能装配正面可见的壳体、铭牌、螺丝和连接器')
  cut(!plan.microscopy.length&&!plan.zones.length&&!plan.sources.some(s=>['die','back','boardview'].includes(s.role)),'只有外观依据，不能申报背面、内部区域或光学显微图')
  cut(plan.missing.some(s=>/背面|反面|背板|reverse|back side/i.test(s.name+' '+s.reason)),'请在缺失清单明示背面未核实')
 }else need(front?.side==='front'&&back?.side==='back'&&front.hash!==back.hash,'正背面分别配准，至少各一张原件')
 const cite=(e,title,technical=false)=>{
  const s=need(origin.get(e.source),title+' 没有引用已导入资料 '+e.source)
  if(s.format==='pdf')need((e.page||src.get(e.source).page||0)>0&&(e.page||src.get(e.source).page)<=s.pages,title+' 需指定有效图纸或手册页码')
  if(e.box)verifyBox(e.box,s,title)
  if(technical)need(['drawing','datasheet'].includes(src.get(e.source).role)&&['maker','measurement','community'].includes(s.owner),
   title+' 需明确到机械图或规格书，不能由产品外形推断',422,'MECHANICAL_SOURCE')
 }
 cite(plan.basis,'外形尺寸',true)
 for(const f of family.values()){
  for(const q of f.evidence)cite(q,f.id)
  if(['passive','ic','power','socket','contact','fastener','bearing'].includes(f.kind))
   need(f.scope==='common','标准件不可声明为产品专用 '+f.id)
  if(f.kind==='socket'||f.kind==='contact')need(f.pins&&f.pitch,'连接件须核定物理接触位数和节距 '+f.id)
  if(f.scope==='product')need(f.footprint.toLowerCase().includes(plan.id.toLowerCase()),'产品专用资产必须按项目隔离')
 }
 const registered=need(parts.get(plan.base),'基体不在装配清单中')
 need(family.get(registered.family)?.kind==='base'&&registered.side==='front'&&registered.angle==='0','基体必须定义毫米坐标系')
 if(plan.assemblyDatum!=='envelope')need(dist([registered.x,registered.y],[width/2,height/2])<.02,'基板与产品坐标原点不一致')
 const counts=new Map(),positions=new Set(),residuals=[],areaCount=new Map()
 for(const p of parts.values()){
  const f=need(family.get(p.family),'缺少库件要求 '+p.family)
  counts.set(p.family,(counts.get(p.family)||0)+1)
  const a=need(areas.get(p.area),'缺少分区 '+p.area)
  areaCount.set(a.id,(areaCount.get(a.id)||0)+1)
  need(p.phase<plan.phases.length,p.id+' 没有对应装配阶段')
  if(p.parent)need(parts.has(p.parent)&&p.parent!==p.id,p.id+' 父件不存在')
  const pos=[p.x,p.y,p.side,p.z??p.lift].join('/')
  need(!positions.has(pos),'同一位置重复安装 '+p.id)
  positions.add(pos)
  if(p.marking)need(p.identity==='marked'&&f.evidence.some(q=>q.box&&origin.get(q.source)?.format==='image'),
    '丝印需要可核对的原始照片区域 '+p.id,422,'NO_MARKING')
  const photo=need(photos.get(p.proof),p.id+' 缺少已配准的位置依据。遮挡件应放入待补资料',422,'NO_POSITION')
  need(p.side===photo.side,'不能用另一面照片定位 '+p.id,422,'WRONG_SIDE')
  verifyBox(p.box,photo,p.id)
  const [x,y,w,h]=p.box
  const corners=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(q=>project(photo.fit.H,q))
  // The camera may be in portrait orientation even when the calibrated
  // product is landscape. Use the fitted edge directions, not image axes.
  const span=(a,b,c,d)=>(dist(corners[a],corners[b])+dist(corners[c],corners[d]))*.5
  const dx=Math.abs(corners[1][0]-corners[0][0]+corners[2][0]-corners[3][0])
  const dy=Math.abs(corners[1][1]-corners[0][1]+corners[2][1]-corners[3][1])
  const u=span(0,1,2,3),v=span(0,3,1,2)
  const [W,H]=dy>dx?[v,u]:[u,v]
  const center=project(photo.fit.H,[x+w/2,y+h/2])
  const error=dist(center,[p.x,p.y])
  need(error<=policy.maxCenterErrorMM+projectionEpsilon,p.id+' 中心偏离照片 '+round(error,3)+' mm',422,'MOVED_SITE')
  const rotated=Number(p.angle)%180!==0
  const [fw,fh]=rotated?[f.size[1],f.size[0]]:f.size
  // Pixel boxes include small perspective skew and solder tails. A tiny
  // point, a general board crop or the entire image is never a chip ROI.
  need(Math.abs(W-fw)<=Math.max(.25,fw*.23)&&Math.abs(H-fh)<=Math.max(.25,fh*.23),p.id+' 照片区域与封装外形不符',422,'BAD_FOOTPRINT')
  need(p.x-fw/2>=-.21&&p.x+fw/2<=width+.21&&p.y-fh/2>=-.21&&p.y+fh/2<=height+.21,'器件超出基准外形 '+p.id)
  residuals.push({id:p.id,source:p.proof,center:round(error,4)})
 }
 need(counts.size===family.size,'清单中有未使用的模型要求')
 for(const a of areas.values()){
  need(parts.has(a.part),a.id+' 缺少可选中实体')
  for(const h of a.hide)need(areas.has(h)&&h!==a.id,'遮挡清单无效 '+h)
 }
 index(plan.gauges,'接口检查')
 for(const g of plan.gauges){
  need(parts.has(g.owner),'接口没有关联实体 '+g.id)
  cite(g.basis,'接口 '+g.id,true)
  if(g.type==='probe')need(g.lines.length&&g.lines.some(l=>l.expect==='free')&&
   new Set(g.lines.filter(l=>l.expect==='conductor').map(l=>l.number).filter(Boolean)).size===g.contacts,
   '接插件须验证全部接触点及插入空间 '+g.id,422,'GAUGE_INCOMPLETE')
 }
 for(const p of parts.values()){
  const f=family.get(p.family)
  if(['socket','contact'].includes(f.kind))need(plan.gauges.some(g=>g.owner===p.id&&g.contacts===f.pins&&Math.abs(g.pitch-f.pitch)<.001),'接口缺少独立量规 '+p.id,422,'GAUGE_INCOMPLETE')
 }
 for(const z of plan.zones)need(origin.has(z.proof),'禁布区缺少原件 '+z.id)
 index(plan.microscopy,'裸片')
 for(const die of plan.microscopy){
  cite(die.proof,die.id)
  need(family.has(die.family)&&areas.has(die.area)&&parts.get(areas.get(die.area).part).family===die.family,'裸片与器件型号不对应 '+die.id)
  index(die.layers,'显微图层')
  for(const layer of die.layers){
   const photo=need(origin.get(layer.source),'缺少显微照片 '+layer.source)
   const role=src.get(layer.source).role
   const allowed=layer.kind==='package'?['detail']:layer.kind==='architecture'?['drawing']:['die']
   need(allowed.includes(role)&&photo.format==='image',layer.kind==='package'?'封装微距只接受样品细节实拍':layer.kind==='architecture'?'架构图需要单独的图纸来源':'实物显微图不可由框图或绘图代替')
   verifyBox(layer.crop,photo,layer.id)
   index(layer.regions,'功能区')
   for(const f of layer.regions){
    need(origin.has(f.source),'功能区需要来源 '+f.id)
    const area=f.points.reduce((v,[x,y],i,q)=>{const [a,b]=q[(i+1)%q.length];return v+x*b-y*a},0)
    need(Math.abs(area)>.000001,'无效的功能区边界 '+f.id)
   }
  }
 }
 return {plan,family,parts,areas,origin,counts,align,residuals,sourceStamp:hash([...origin].map(([id,s])=>[id,sourceFields(s)]))}
}
