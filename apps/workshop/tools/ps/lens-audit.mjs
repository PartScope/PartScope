import sharp from 'sharp'
import {plateBytes} from '../../engine/package-plates.mjs'
import {localAsset} from './product-view.mjs'

// An annotation alone is not a readable image. Check stored bytes after the
// local edition has been written. This report does not change model gates.
export async function verifyLensAssets({study,lib,id,folder,ink={}}){
 const rows=study?.microscopy||[],layers=rows.flatMap(d=>d.layers)
 const keys=new Set(layers.map(l=>l.source))
 const summary={chips:rows.length,layers:layers.length,sources:keys.size,public:0,local:0,issues:[]}
 for(const key of keys){
  try{
   const src=study.sources.find(s=>s.id===key)
   let buffer
   if(src?.localRef){
    const {sheet,index}=src.localRef
    const bundled=ink[sheet+'-'+index]
    buffer=bundled?localAsset(folder,bundled.replace(/^pkg:\//,'')):plateBytes(lib,id,new URLSearchParams({sheet,image:String(index)}))
   }else{
    if(!/^(?:\.\/(?:assets|models)\/|pkg:\/)/.test(src?.image))throw Error('未绑定本机原片或可分发的图像')
    buffer=localAsset(folder,src.image.replace(/^pkg:\//,''))
   }
   const img=sharp(buffer,{limitInputPixels:120000000,failOn:'error'})
   const {width,height}=await img.metadata()
   if(width!==src.width||height!==src.height)throw Error('图像尺寸与分区资料不一致')
   const data=await img.resize(80,80,{fit:'fill'}).removeAlpha().raw().toBuffer()
   if(!data.some(n=>n!==data[0]))throw Error('图像内容为空')
   if(layers.some(l=>l.source===key&&(!l.crop||l.crop[2]<=0||l.crop[3]<=0||l.crop[0]<0||l.crop[1]<0||l.crop[0]+l.crop[2]>width+0.5||l.crop[1]+l.crop[3]>height+0.5)))throw Error('图像裁切窗口越界')
   summary[src.localRef?'local':'public']++
  }catch(e){summary.issues.push({source:key,reason:e.message})}
 }
 return summary
}
