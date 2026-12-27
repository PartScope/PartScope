// Rebind pictures to an already reviewed edition without replacing the
// approved model, publishing a candidate, or copying private evidence out.
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {library,args,readJSON,output,run} from './ps/common.mjs'
import {fixedSlots,slotDir,stateOf} from '../engine/skill-slots.mjs'
import {need} from '../engine/util.mjs'
import {opticsFor} from './ps/product-view.mjs'
import {revise} from '@partscope/publisher'
import {ModelStore} from '@partscope/store'
import {lensStore} from './ps/release.mjs'
import {verifyLensAssets} from './ps/lens-audit.mjs'
export async function syncLenses(lib,{slots,apply=false,store}={}){
 const own=!store
 store??=new ModelStore()
 try{
 const selected=slots?.split(',').map(Number)
 const updates=[]
 for(const rec of store.catalog().products){
  if(!(rec.optics?.dies?.length||rec.assembly?.dies?.length)||!rec.scripted)continue
  const r=fixedSlots().find(s=>s.id===rec.id)
  if(!r||selected&&!selected.includes(r.slot)||stateOf(r).state!=='released')continue
  const dir=slotDir(r),p=readJSON(resolve(dir,'product.json'))
  const m=store.files(r.id,rec._bundle.version)
  const folder=store.location(m),viewer=readJSON(resolve(folder,m.entries.viewer))
  need(m.adapter==='workbench'&&p.id===r.id&&readFileSync(resolve(dir,p.model)).equals(readFileSync(resolve(folder,m.entries.geometry))),'复核版本与当前工位版本不同 '+rec.id)
  const files=new Map(),ink={}
  const put=(key,b)=>{files.set(key,b);return 'pkg:/'+key}
  const images=lensStore(rec.id,put,apply?lib:null,ink)
  const s=await opticsFor(dir,p,images.save)
  need(s&&JSON.stringify(s.microscopy)===JSON.stringify(viewer.study?.microscopy),'分区或料号已变化，需另行复核 '+rec.id)
  const used=new Set(s.microscopy.flatMap(d=>d.layers.map(v=>v.source)))
  const layers=s.sources.filter(q=>used.has(q.id)),missing=layers.filter(q=>!(q.image||q.localRef)).map(q=>q.id)
  const v={slot:r.slot,id:rec.id,from:rec.viewerUrl,count:layers.length,static:layers.filter(q=>q.image).length,missing}
  const extra=m.files.some(f=>f.path==='private/studio.json')?readJSON(resolve(folder,'private/studio.json')):{}
  v.readback=await verifyLensAssets({id:rec.id,folder,lib,study:viewer.study,ink:extra.ink})
  updates.push(v)
  if(apply){
   images.commit()
   const next=await revise(store,r.id,async draft=>{
    viewer.study=s
    for(const [name,b] of files)await draft.put(name,b)
    await draft.json(m.entries.viewer,viewer)
    if(Object.keys(ink).length)await draft.json('private/studio.json',{...extra,ink:{...extra.ink,...ink}})
    v.readback=await verifyLensAssets({id:rec.id,folder:draft.folder,lib,study:s,ink})
   },m.version)
   v.version=next?.version
  }
 }
 return updates.map(({from,...q})=>q)
 }finally{if(own)store.close()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await run(async()=>{
 const [,opt]=args('slots','apply')
 if(opt.help)return console.log('ps-optics [--slots 1,4] [--apply]')
 const lib=library()
 try{output(await syncLenses(lib,opt))}finally{lib.close()}
})
