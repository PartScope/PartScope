// Optional interchangeable metalwork, in the same fixture as product.glb.
// Each plate belongs to one measured body revision, never to an entire brand.
import {createHash} from 'node:crypto'
import {existsSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {readHeader} from '../../engine/glb.mjs'
import {need} from '../../engine/util.mjs'

const hash=b=>createHash('sha256').update(b).digest('hex')
const vec=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)
const ids=h=>new Set(h.desc.nodes.map(n=>n.extras?.partscopeId||n.name).filter(Boolean))
export function bindBrackets(dir,info,data,source,put) {
 const variants={}
 for(const key of ['low','full']){
  const name='variants/bracket-'+key
  const path=resolve(dir,name+'.json')
  if(!existsSync(path))continue
  const spec=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
  const {id,label,detail,profile,grade,evidenceKind,geometry,min,max,hide,replaces}=spec
  need(info&&data&&key!==info.profile&&key===profile&&id==='bracket-'+key&&spec.file===id+'.glb','挡片规格错误')
  need(spec.units==='mm'&&spec.baseSHA256===hash(source),'备选挡片与主卡版本不符')
  need(vec(min)&&vec(max)&&max.every((v,i)=>v>min[i])&&vec(geometry?.holdDown)&&vec(geometry?.axis)&&
   Math.abs(Math.hypot(...geometry.axis)-1)<1e-5&&geometry.sheet>0&&geometry.holdSlotWidth>0,'挡片边界或锁点数据无效')
  const base=ids(readHeader(source))
  need(!base.has(id)&&Array.isArray(hide)&&hide.includes(replaces)&&hide.every(i=>base.has(i))&&
   data.components.some(c=>c.id===replaces),'备选挡片的替换关系不成立')
  const bytes=readFileSync(resolve(dir,name+'.glb'))
  need(spec.sha256===hash(bytes)&&ids(readHeader(bytes)).has(id),'备选挡片文件或分件 ID 不匹配')
  variants[key]={id,label,detail,profile,grade,evidenceKind,geometry,min,max,hide,replaces,url:put(name+'.glb',bytes)}
 }
 if(Object.keys(variants).length)info.brackets=data.brackets=variants
}
