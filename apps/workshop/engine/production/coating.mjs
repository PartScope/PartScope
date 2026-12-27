import {finishTable} from './finish-map.mjs'
import {need} from '../util.mjs'
import {finishes} from '../../lib/finishes.js'

const linear=c=>{
 const x=c/255
 return x<=.04045?x/12.92:((x+.055)/1.055)**2.4
}
const rgb=hex=>[1,3,5].map(i=>linear(parseInt(hex.slice(i,i+2),16)))

// The locked manufacturing mesh deliberately uses a split primitive to UV
// map inscriptions. The split is not a physical seam. Only the shell and
// its marked face share a coating. Never tint the substrate, solder or leads.
export function coatPackages(lib,doc,plan,scene,work){
 // A reprint always starts from the uncoated assembly. An earlier imprint
 // has already replaced the ink role on its own derivative, never on this mesh.
 const assignments=finishTable(lib,doc,{base:true})
 const families=new Map(plan.parts.map(p=>[p.id,p.family]))
 const requireCoat=new Set([...work.values()].filter(s=>s.wrap))
 const visited=new Set(),records=[]
 scene.traverse(node=>{
  const mesh=node.getMesh(),{stockModel,partscopeId}=node.getExtras()
  const roles=assignments[stockModel]
  if(!mesh||!roles||visited.has(mesh))return
  visited.add(mesh)
  const family=families.get(partscopeId)
  const primitives=mesh.listPrimitives()
  const face=primitives.findIndex((p,i)=>roles[i]==='ink'&&work.has(p.getMaterial().getBaseColorTexture()))
  if(face<0)return
  const s=work.get(primitives[face].getMaterial().getBaseColorTexture())
  const body=primitives.map((p,i)=>i).filter(i=>roles[i]==='mould'||roles[i]==='lid')
  if(!body.length)return
  const material=s.wrap||(body.some(i=>roles[i]==='lid')?'lid':'mould')
  const chosen=body.filter(i=>roles[i]===material||!roles.includes(material))
  const f=finishes[material]
  need(s.stock&&f&&chosen.length,'封装重绘应明确指定壳体底色 '+family)
  const components=[face,...chosen]
  for(const i of components){
   const primitive=primitives[i],previous=primitive.getMaterial()
   need(i===face||!previous.getBaseColorTexture(),'不能覆盖另一块有独立表面证据的封装 '+family)
   const next=previous.clone().setName('PartScope.'+material+'.'+(face===i?'face':'shell'))
   next.setBaseColorFactor(i===face?[1,1,1,1]:[...rgb(s.stock),1]).setMetallicFactor(f.metalness).setRoughnessFactor(f.roughness)
   primitive.setMaterial(next)
   if(!previous.listParents().some(p=>p.propertyType==='Primitive'))previous.dispose()
  }
  requireCoat.delete(s)
  records.push({family,stockModel,material,stock:s.stock,front:face,shell:chosen})
 })
 need(!requireCoat.size,'未找到与指定封装匹配的印刷面 '+[...requireCoat].map(s=>s.family).join('、'))
 return records
}

export function checkCoatings(scene,records){
 const seen=new Set(),byKey=new Map(records.map(x=>[x.stockModel,x]))
 scene.traverse(node=>{
  const rec=byKey.get(node.getExtras().stockModel),mesh=node.getMesh()
  if(!rec||!mesh)return
  const primitives=mesh.listPrimitives()
  const front=primitives[rec.front].getMaterial()
  need(front.getBaseColorTexture(),'缺少丝印表面')
  for(const i of rec.shell){
   const shell=primitives[i].getMaterial()
   need(!shell.getBaseColorTexture()&&rgb(rec.stock).every((x,c)=>Math.abs(x-shell.getBaseColorFactor()[c])<.00001)
    &&front.getRoughnessFactor()===shell.getRoughnessFactor()&&front.getMetallicFactor()===shell.getMetallicFactor(),
    '封装正侧面拼接处光学属性不一致 '+rec.family)
  }
  seen.add(rec.stockModel)
 })
 need(seen.size===byKey.size,'未能回读所有封装')
}
