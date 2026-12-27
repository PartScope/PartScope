import {modelJSON} from '@partscope/renderer/remote'
import {microscope} from '@partscope/renderer/microscopy'
import {replaceCatalog} from '../../platform/data.js'
export async function refreshAssemblies(signal){
 const {loadCatalog}=await import('../../platform/http.ts')
 replaceCatalog((await loadCatalog(signal)).products)
 return true
}
export function opticsSources(p,study,studio=import.meta.env?.MODE==='studio'){
 if(!study?.microscopy||!study?.sources)throw Error('当前型号没有可用的显微分区资料')
 return {...study,sources:study.sources.map(source=>{
  const ref=source.localRef
  if(studio&&ref&&/^ink-[0-9a-f]{14}$/.test(ref.sheet)&&Number.isSafeInteger(ref.index)&&ref.index>=0){
   const image=p.ink?.[ref.sheet+'-'+ref.index]
   if(image)return {...source,image}
   if(p._bundle)return source
   return {...source,image:'/api/crew/'+encodeURIComponent(p.id)+'/ink?sheet='+ref.sheet+'&image='+ref.index}
  }
  return source
 })}
}
export async function readAssembly(p,signal){
 if(p.scripted&&p.study)return opticsSources(p,p.study)
 if(p.scripted&&p.viewerUrl){
  const {study}=await modelJSON(p.viewerUrl,signal)
  if(!study)throw Error('当前模型未附显微资料')
  return opticsSources(p,study)
 }
 const local=microscope(p)===p.optics
 const api=!local?'factory/'+p.id+'?rev='+p.assembly.rev:'optics/'+p.optics.id+'?rev='+p.optics.rev
 const url=local?p.opticsUrl:p.assemblyUrl
 const d=url?await modelJSON(url,signal):await fetch('/api/'+api,{signal,cache:'no-store'}).then(r=>{if(!r.ok)throw Error('工坊数据已更新，请刷新后重试');return r.json()})
 if(local){
  if(d.sku!==p.sku||d.product!==p.id)throw Error('研究型号已变更，请核对产品批次')
  return d
 }
 if(!d.ready||d.receipt?.asset!==p.assembly.hash)throw Error(d.issues?.[0]||'装配证明已变化，请从工坊重新检入')
 return d
}
