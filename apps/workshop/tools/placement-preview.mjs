// Send a measured PCB drilling template or validated stock article to an
// isolated build stream, before the full assembly is available.
import {Library} from '../engine/library.mjs'
import {beginStream,liveFrame,endStream}from'../engine/live.mjs'
import {stored}from'../engine/stock/registry.mjs'
import {solids}from'../engine/production/solids.mjs'
import {Shape,Path}from'three'
import {need}from'../engine/util.mjs'
const [base,id,...keys]=process.argv.slice(2)
const lib=new Library(base)
async function drill(){
 const isIce=id==='tachyon-ice'
 need(isIce||id==='edition-20','请指定受支持的主板标定文件')
 const {W,H,holes,thick,cpuHoles}=await import(isIce?'../ice/dimensions.mjs':'../edition/dimensions.mjs')
 const plate=new Shape()
 plate.moveTo(0,0);plate.lineTo(W,0);plate.lineTo(W,-H);plate.lineTo(0,-H);plate.closePath()
 const part=solids()
 for(const [x,y,r] of [...holes.map(p=>[...p,1.99]),...cpuHoles.map(p=>[...p,2.02])]){
  const bore=new Path().absarc(x,-y,r,0,Math.PI*2)
  plate.holes.push(bore)
  const ring=new Shape().absarc(x,-y,r+1.41,0,Math.PI*2)
  ring.holes.push(bore)
  for(const s of [-1,1])part.solid('nickel',ring,.044,s*(thick/2+.021))
 }
 part.solid('soldermask',plate,thick,0,isIce?[[.675,.708,.743],.08,.44]:[[.022,.028,.037],.08,.42])
 return {...await part.write(),label:'PCB 孔位校准 · 9 个安装孔与 4 个散热器固定孔',name:'基板尺寸校对 · 外沿精修中'}
}
try{
 const {doc}=lib.read(id)
 need(!doc.model,'已有检入模型，不覆盖')
 const {job}=beginStream(lib,id,'核对基准')
 const frames=keys.length?keys.map(k=>{const p=stored(lib,'local.standard-'+k+'@1.0.0');return {bytes:lib.get(p.model),size:p.size,label:'公共件复测 · '+(p.title||k),name:p.title||k}}):[await drill()]
 for(const {bytes,size,label,name}of frames){
  const q=await liveFrame(lib,id,job,bytes,{label,parts:[{id:'body',name,size,center:[doc.identity.width/2,doc.identity.height/2,0],kind:keys.length?'component':'pcb',role:'part',hotspot:true}]})
  console.log(id,q.seq,q.label,q.model.triangles)
 }
 endStream(lib,id,job,false,frames.at(-1).label)
}finally{lib.close()}
