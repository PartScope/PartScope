import {z} from 'zod'
import {hash,need} from '../../util.mjs'
import {sourceBox,interference} from './annotation-frame.mjs'
import {category,componentID,mark,mappedPart} from './annotation-geometry.mjs'
import {evidence,audit,problems} from './annotation-survey.mjs'

const boxId=z.string().regex(/^R[0-9]{3}$/)
const reason=z.enum(['unclear','solder','reflection','silkscreen','clipped','debris','substrate'])
const exclusion=z.strictObject({regions:z.array(boxId).min(1).max(32),reason})
const pick=z.strictObject({category,groups:z.array(z.string().regex(/^R[0-9]{3}(\+R[0-9]{3}){0,3}$/)).min(1).max(64)})
export const editSchema=z.strictObject({
 expected:z.string().regex(/^[a-f0-9]{16}$/).describe('最新 stamp'),
 parts:z.array(mark).max(48).optional(),
 remove:z.array(componentID).max(64).optional(),
 picks:z.array(pick).max(10).optional().describe('仅供逐个看过的小件采用。groups 每个元素是独立器件，可合并同一件的两端 R003+R008。位号为首个光斑编号前加 X'),
 exclusions:z.array(exclusion).max(16).optional().describe('无法辨认处据实保留，禁止补齐或忽略明显结构'),
 restore:z.array(boxId).max(96).optional().describe('撤回疑点说明，不删除实测实物')
})
const itemFor=(specimen,raw)=>{
 const part=mappedPart(specimen.basis,raw)
 return {...part,optical:evidence(specimen,part)}
}
const byID=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
const letters={unclear:'像素不足以辨认独立器件',solder:'疑似焊点或端子反光',reflection:'表面反射',silkscreen:'表面印刷或标记',clipped:'边缘受遮挡',debris:'局部残留物',substrate:'仅见基板表面'}
const codeFor=v=>v.region
function deferred(specimen,region,reason){
 const r=need(specimen.regions.find(s=>s.id===region),'该观测点不存在 '+region)
 const {source}=specimen.basis
 return {region,reason,detail:letters[reason],proof:source.id,sourceHash:source.hash,sourceBox:r.box,level:'unknown'}
}
function materialize(specimen,inputs,unknown){
 need(inputs.length<=420&&unknown.length<=420,'记录数超限')
 const parts=inputs.map(raw=>itemFor(specimen,raw))
 need(new Set(parts.map(p=>p.id.toLowerCase())).size===parts.length,'存在重复器件位号')
 const unresolved=unknown.map(u=>deferred(specimen,boxId.parse(u.region),reason.parse(u.reason)))
 const {inventory,issues}=audit(specimen,parts,unresolved)
 return {inputs,parts,unresolved,inventory,issues,survey:specimen.digest}
}
export function recompute(specimen,state){
 const inputs=state.inputs.map(v=>mark.parse(v)).sort(byID)
 const r=materialize(specimen,inputs,state.unresolved.map(({region,reason})=>({region,reason})).sort((a,b)=>byID({id:a.region},{id:b.region})))
 for(const key of Object.keys(r))need(hash(r[key])===hash(state[key]),'标注重放与实物凭据不同 '+key)
 return r
}
export function patch(specimen,state,edit){
 const options=editSchema.parse(edit)
 const map=new Map(state.inputs.map(p=>[p.id.toUpperCase(),p]))
 const unknown=new Map(state.unresolved.map(p=>[p.region,p]))
 const changed=new Set(),failed=[],saved=[]
 const candidates=new Map(specimen.regions.map(r=>[r.id,r]))
 for(const id of options.remove||[])need(map.delete(id.toUpperCase()),'没有该位号 '+id)
 for(const k of options.restore||[])need(unknown.delete(k),'没有该待核区 '+k)
 function add(p){
  const k=p.id.toUpperCase()
  need(!changed.has(k),'同一批重复位号 '+p.id)
  const part=itemFor(specimen,p)
  const invalid=problems(part,part.optical)
  need(!invalid.length,invalid.join('、'))
  changed.add(k)
  map.set(k,p)
  saved.push(p.id)
 }
 for(const p of options.parts||[]){
  try{add(p)}catch(e){failed.push({id:p.id,issue:e.message})}
 }
 for(const {category,groups} of options.picks||[])for(const group of groups){
  try{
   const ids=group.split('+')
   need(ids.length===new Set(ids).size,'请勿重复指定同一光斑')
   const points=ids.flatMap(k=>{
    const [x,y,w,h]=need(candidates.get(k),'没有此光斑 '+k).box
    return [[x,y],[x+w,y+h]]
   })
   const box=sourceBox(points)
   need(Math.max(...box.slice(2))<=38,'大封装及发光件须手工读取原片框或四角')
   need(!['led','dram','ic','pmic'].includes(category),'请用原片框实测深色封装和透镜件')
   add({id:'X'+ids[0].slice(1),category,sourceBox:box})
  }catch(e){failed.push({id:group,issue:e.message})}
 }
 for(const issue of options.exclusions||[])for(const r of issue.regions)
  unknown.set(r,deferred(specimen,r,issue.reason))
 need(changed.size+failed.length+(options.exclusions||[]).length+(options.remove||[]).length+(options.restore||[]).length>0,'未提交改动')
 const next=materialize(specimen,[...map.values()].sort(byID),[...unknown.values()].sort((a,b)=>byID({id:a.region},{id:b.region})))
 return {next,saved,failed}
}
export function blank(){
 return {inputs:[],parts:[],unresolved:[],inventory:{parts:0,counts:{}},issues:['请先读取全幅原片，按实拍逐件测量'],survey:null}
}
