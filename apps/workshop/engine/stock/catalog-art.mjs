// A portrait is derived from the assembled asset. The approval sheet is kept
// intact, including its original background, pose and inspection annotations.
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {thumbnail} from './preview.mjs'
import {recipe} from './catalog-pose.mjs'
// Filter only the portrait copy. The delivery retains every interchangeable insert.
export async function assembledArt(model,hidden){
 if(!hidden?.length)return model
 const [{NodeIO},{ALL_EXTENSIONS}]=await Promise.all([import('@gltf-transform/core'),import('@gltf-transform/extensions')])
 const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
 const doc=await io.readBinary(model),skip=new Set(hidden)
 for(const node of doc.getRoot().listNodes())if(skip.has(node.getExtras()?.partscopeId||node.getName()))node.dispose()
 return Buffer.from(await io.writeBinary(doc))
}
export async function catalogArt(site,{id,type,category,model,hidden},warnings=[]){
 model=await assembledArt(model,hidden)
 const module=join(site,'tools/portraits.mjs')
 if(existsSync(module)){
  try{
   const {portrait}=await import(pathToFileURL(module))
   return {recipe,renderer:'webgl',image:await portrait({id,type,category,model})}
  }catch(error){warnings.push('影棚渲染不可用，改用同机位离线渲染 · '+error.message.slice(0,130))}
 }
 return {recipe,renderer:'cpu',image:await thumbnail(model,false,category??type)}
}
