import {z} from 'zod'
import {designs,requests} from './extensions.mjs'
import sharp from 'sharp'
import {need,hash} from '../util.mjs'
import {object,ident} from './contract.mjs'
import {inputs} from './flow.mjs'
import {readGLB,io} from '../stock/shape.mjs'
import {importShape} from '../stock/registry.mjs'
import {searchParts,conflicts} from './resolve.mjs'
import {solderMask} from './mask-art.mjs'
import {moduleCard,packageBody} from './solids.mjs'

export const patternInput=object({
 rev:z.number().int().positive(),family:ident,
 design:z.enum(['m2-m','m2-bm','fbga','mould','choke','ceramic','resistor','jumper','foil',...designs.keys()]),
 ...requests,
 artwork:z.boolean().default(false),
 mask:z.enum(['black','blue','green']).optional(),
 substrate:z.number().positive().max(2).optional(),band:z.number().positive().max(6).optional(),
 dot:z.enum(['tl','tr','br','bl','none']).optional(),
 // Optional face texture is always a source crop from a previously
 // verified image in the evidence list, never a path, URL or generated logo.
 print:object({evidence:z.number().int().min(0).max(11),rotate:z.enum(['0','90','180','270']).default('0')}).optional(),
 version:z.string().regex(/^\d+\.\d+\.\d+$/).default('1.0.0'),
 reason:z.string().trim().min(12).max(300)
})
export async function imprint(lib,source,box,turn,model,name){
 const [x,y,w,h]=box
 need(source?.format==='image'&&[w,h].every(n=>n>=10),'请提供能辨认丝印的清晰局部照片')
 const original=lib.get(source.hash)
 const meta=await sharp(original).metadata()
 const swap=[5,6,7,8].includes(meta.orientation)
 const a=(swap?meta.height:meta.width)/source.width,b=(swap?meta.width:meta.height)/source.height
 const rotated=Number(turn)%180!==0
 const aspect=rotated?h/w:w/h,ratio=model.size[0]/model.size[1]
 need(Math.abs(aspect/ratio-1)<.19,'丝印照片与封装长宽或旋转方向不符')
 const left=Math.round(x*a),top=Math.round(y*b)
 const crop=await sharp(original).autoOrient().extract({left,top,width:Math.round((x+w)*a)-left,height:Math.round((y+h)*b)-top}).png().toBuffer()
 const bytes=await sharp(crop).rotate(Number(turn)).resize({width:3072,height:3072,fit:'inside',withoutEnlargement:true}).removeAlpha().png().toBuffer()
 const {doc,scene}=await readGLB(model.bytes)
 const mesh=scene.listChildren()[0].getMesh()
 const layer=need(mesh.listPrimitives().find(p=>p.getMaterial().getName()===name),'没有找到可印刷的表面')
 const texture=doc.createTexture('reference art').setImage(bytes).setMimeType('image/png')
 const face=layer.clone(),buffer=doc.getRoot().listBuffers()[0]
 const material=layer.getMaterial().clone().setName('surface artwork').setBaseColorTexture(texture).setBaseColorFactor([1,1,1,1])
 const idx=layer.getIndices().getArray(),pos=layer.getAttribute('POSITION').getArray(),n=layer.getAttribute('NORMAL').getArray()
 const front=[],rest=[],uv=new Float32Array(pos.length/3*2)
 for(let i=0;i<pos.length/3;i++){
  uv[i*2]=Math.max(0,Math.min(1,.5+pos[3*i]*1000/model.size[0]))
  uv[2*i+1]=Math.max(0,Math.min(1,.5-pos[3*i+1]*1000/model.size[1]))
 }
 for(let i=0;i<idx.length;i+=3){
  const j=idx[i],k=idx[i+1],l=idx[i+2]
  const select=n[3*j+2]+n[3*k+2]+n[3*l+2]>2.70
  ;(select?front:rest).push(j,k,l)
 }
 need(front.length&&rest.length,'贴标面不完整')
 const indices=arr=>doc.createAccessor().setType('SCALAR').setBuffer(buffer).setArray(idx.constructor.from(arr))
 const old=layer.getIndices()
 layer.setIndices(indices(rest))
 face.setIndices(indices(front)).setMaterial(material).setAttribute('TEXCOORD_0',doc.createAccessor().setType('VEC2').setBuffer(buffer).setArray(uv))
 mesh.addPrimitive(face);old.dispose()
 return Buffer.from(await io().writeBinary(doc))
}
export async function authorMissing(lib,job,id,p){
 lib.compare(id,p.rev)
 const {doc}=lib.read(id)
 need(!doc.approval&&!doc.factory?.freeze,'只能为尚未锁定的清单补齐缺件')
 const ctx=inputs(lib,doc)
 const f=need(ctx.family.get(p.family),'清单中不存在该封装')
 const row=searchParts(lib,ctx).rows.find(r=>r.family===p.family)
 need(!row.matches.length,'已有尺寸和封装均符合的器件，请直接复用 '+row.matches.map(t=>t.key).join('、'),409,'REUSE')
 const {design,mask,substrate,band,dot}=p
 let body
 const service=designs.get(design)
 need(!Object.keys(requests).some(k=>p[k]!==undefined&&k!==service?.name),'不应混用其它工艺的参数')
 if(service){
  need(!p.print,'专用结构不能使用通用封装印刷')
  body=await service.make({ctx,f,p,lib})
 }else if(design.startsWith('m2-')){
  const g=ctx.plan.gauges.find(g=>g.type===design),base=ctx.parts.get(ctx.plan.base)
  const contact=ctx.parts.get(g?.owner),separate=contact!==base,isPad=separate&&contact?.family===f.id
  const edge=ctx.family.get(contact?.family)
  need(g&&(base.family===f.id||isPad)&&edge?.pins===g.contacts&&edge?.pitch===g.pitch,'没有相符的独立 M.2 机械图与触点量规')
  need(!p.print&&(!p.artwork||!isPad&&f.scope==='product'),'板面工艺仅应用于已分离实体的产品专用 PCB')
  const drills=ctx.plan.zones.filter(z=>z.kind==='bore'&&z.x>z.r&&z.x<ctx.plan.size[0]-4-z.r)
  const asset=await moduleCard(ctx.plan.size[0],design==='m2-m'?'M':'BM',mask,{drills,separate})
  body=separate?isPad?asset.contacts:asset.board:asset
  if(p.artwork)body.bytes=await solderMask(lib,ctx,body)
 }else{
  need(!p.artwork,'丝印投影仅支持产品专用基板')
  need(!['socket','contact','base'].includes(f.kind)&&!['connector','pinHeader'].includes(f.group),'不能用外壳代替连接器')
  need(design==='foil'?['guard','label','spreader'].includes(f.kind):
   design==='fbga'||design==='mould'?['ic','power','other'].includes(f.kind):
   ['passive','power'].includes(f.kind),'模板与器件用途不符')
  body=await packageBody(f.size,{style:design,substrate,band,dot})
 }
 let bytes=body.bytes
 const proof=p.print&&f.evidence[p.print.evidence]
 if(p.print){
  need(proof?.box&&['fbga','mould','foil'].includes(design),'须指向已核对的封装或标签局部，不能映射整板图片')
  bytes=await imprint(lib,ctx.origin.get(proof.source),proof.box,p.print.rotate,body,({fbga:'mould compound',mould:'charcoal',foil:'coated foil'})[design])
 }
 lib.compare(id,p.rev)
 const sig=hash({carrier:f.kind==='base'?[ctx.plan.zones,p.artwork&&doc.factory.plan]:null,footprint:f.footprint,mpn:f.mpn,size:f.size,pins:f.pins,pitch:f.pitch,design,mask,substrate,band,dot,
    ...(service?{[service.name]:p[service.name]}:{}),
    // Projected labels on secondary boards depend on all the positions
    // that form the occlusion mask. A single pre-registered DRAM die crop
    // already signs its own hash and window and never reads neighbours.
    ...(p.artwork&&f.kind!=='base'&&!(service?.name==='dram'&&p.dram?.face?.hash)?{artPlan:doc.factory.plan}:{}),
    image:proof&&[ctx.origin.get(proof.source).hash,proof.box,p.print.rotate]})
 const revise=f.exclude?.find(e=>e.key.startsWith('local.mesh-'+design+'-')&&/^[^.]+\.mesh-[a-z0-9-]+-[a-f0-9]{18}@\d+\.\d+\.\d+$/.test(e.key)&&(
  row.rejected.some(x=>x.key===e.key&&x.why.some(w=>w.startsWith('excluded:')))||
  !lib.db.prepare('SELECT 1 FROM stock WHERE key=?').get(e.key)))
 if(revise)need(p.version!==revise.key.split('@')[1],'修正件应指定新版本，保留原来版本的指纹')
 const meta={format:'glb',id:revise?revise.key.split('@')[0]:'mesh-'+design+'-'+sig.slice(0,18),version:p.version,title:f.name,group:f.group,mount:f.mount,
   footprint:f.footprint,pins:f.pins??null,pitch:f.pitch??null,mpn:f.mpn?[f.mpn]:[],note:[p.reason,f.limitations].filter(Boolean).join(' ').slice(0,495),
   license:p.print||p.artwork?'private':'author',credit:p.print||p.artwork?'本机实物标识，仅用于核对原批次':'PartScope · 按证据尺寸制作',
   revision:'ps-solid/2 '+sig,datum:[0,0,0]}
 const r=await importShape(lib,job,meta,bytes)
 need(!conflicts(f,r).length,'成品不能满足已登记的封装条件')
 return {family:f.id,ticket:r.ticket,key:r.key,footprint:r.footprint,sha256:r.model,size:r.size,pins:r.pins,pitch:r.pitch,
  license:r.license,limitations:r.note,triangles:r.triangles,images:r.images}
}
