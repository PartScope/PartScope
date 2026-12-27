// The paired proof is returned to the isolated reviewer only. Only the
// captured model frame is sent to project.compare, never an original photo.
import sharp from 'sharp'
import {Matrix4,Vector3} from 'three'
import {need,round,sha} from '../../util.mjs'
import {project} from '../../../lib/spatial.js'
import {assemblyPhotoPoint} from '../../assembly.mjs'
import {rolesFor,policy} from '../../../rules/contract.mjs'
import {fullFace} from '../evidence/frame.mjs'
export {referenceGrade} from './gates.mjs'

export const views=Object.keys(policy.comparisons)
export const groundViews=new Set(['front','back','clay','inside'])
const priority=g=>g?.linkage==='same-listing'?3:g?.tier==='batch'?0:g?.tier==='sku'?1:2
export function choices(doc,view,grade){
 const role=rolesFor(view)
 return doc.sources.filter(s=>{
  if(s.format!=='image'||s.quarantine||s.view!==role||!(Math.max(s.width,s.height)>=policy.viewMinPx))return false
  if(doc.category!=='ram')return true
  const g=grade?.(s)
  if(!g||g.strict&&!g.eligible)return false
  if(g.linkage==='same-listing'&&role==='bare')return false
  // Require this exact picture (including clay's source) to cover the
  // whole registered side. Another good image in the order cannot lift
  // a cropped or unregistered image to the same evidentiary status.
  if(role==='front'||role==='back')return fullFace({...doc,sources:[s]},role,grade)
  return true
 }).sort((a,b)=>(grade?priority(grade(a))-priority(grade(b)):0)||b.width*b.height-a.width*a.height)
}
export function select(doc,view,id,grade){
 return need(choices(doc,view,grade).find(q=>q.id===id),doc.category==='ram'?
  '请用当前型号、对应方向的合格原图。内存正背面须各用整面配准，局部图和同系列参考不能充当全景':
  '请从当前版本中选取对应方向、分辨率合格且未隔离的原图',409,'REVIEW_SOURCE')
}
export function cropRegion([x,y,w,h],W,H){
 need([x,y,w,h].every(Number.isFinite)&&x>=0&&y>=0&&w>0&&h>0&&x+w<=100.00001&&y+h<=100.00001,
  '框选应为左上原点的百分比 [x,y,宽,高]，不能超出原图')
 const r=[Math.floor(x*W/100),Math.floor(y*H/100),Math.round(w*W/100),Math.round(h*H/100)]
 need(Math.min(r[2],r[3])>=12&&Math.max(w,h)/Math.min(w,h)<12&&w*h<4400,'需要能核对部件的局部，最短边 12 像素，面积低于整图的 44%')
 return r
}
async function photo(bytes,region){
 const q=sharp(bytes,{limitInputPixels:150000000}).autoOrient()
 if(region){
  const [left,top,width,height]=region
  q.extract({left,top,width,height})
 }
 return q
}
const panel=[850,634],padding=40
export async function paired(lib,s,model,region){
 const source=lib.get(s.hash)
 const color='#1d252e',out=[]
 for(const [j,q]of [await photo(source,region),sharp(model)].entries()){
  const {data,info}=await q.resize(...panel,{fit:'inside'}).flatten({background:color}).png().toBuffer({resolveWithObject:true})
  const pad=padding*2,W=panel[0]+pad,H=panel[1]+pad
  const x=Math.round((W-info.width)/2),y=Math.round((H-info.height)/2)
  const hue=j?'#f0b780':'#7ccfdd'
  const text=(label,x,y,col='#abb8c6',anchor='middle',scale=12)=>'<text x="'+x+'" y="'+y+'" fill="'+col+'" text-anchor="'+anchor+'" font-family="sans-serif" font-size="'+scale+'">'+label+'</text>'
  let svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'"><rect width="'+W+'" height="'+H+'" fill="'+color+'"/>'
  svg+=text(j?'B    /    GLB':'A    /    REFERENCE',padding,20,hue,'start',15)
  svg+=text(region?'DETAIL    /    %':'FULL FRAME    /    %',W-padding,19,hue,'end')
  for(let i=0;i<=10;i++){
   const h=y+i*info.height/10,w=x+i*info.width/10
   if(i%2===0||info.width>300)svg+=text(String(i*10),w,y+info.height+20)
   if(i%2===0||info.height>210)svg+=text(String(i*10),x-9,h+4,'#abb8c6','end')
  }
  svg+='<rect x="'+(x-1)+'" y="'+(y-1)+'" width="'+(info.width+2)+'" height="'+(info.height+2)+'" stroke="'+hue+'" fill="none" opacity=".48"/></svg>'
  const left=j*(W+3)
  out.push({input:Buffer.from(svg),left,top:0},{input:data,left:left+x,top:y})
 }
 return sharp({create:{width:(panel[0]+padding*2)*2+3,height:panel[1]+padding*2,channels:3,background:'#080c10'}})
  .composite(out).png().toBuffer()
}

// A silhouette can only be trusted for transparent or uniform studio
// backgrounds. A scene on a table still needs independent region checks.
async function silhouette(bytes){
 const src=sharp(bytes,{limitInputPixels:150000000}).autoOrient().ensureAlpha().toColourspace('srgb')
 const {data,info:{width:W,height:H}}=await src.resize(380,380,{fit:'inside'}).raw().toBuffer({resolveWithObject:true})
 const corners=[0,W-1,W*(H-1),W*H-1].map(j=>Array.from(data.subarray(j*4,j*4+4)))
 const transparent=corners.every(q=>q[3]<18)
 const bg=[0,1,2].map(i=>corners.reduce((n,q)=>n+q[i],0)/4)
 const mask=new Uint8Array(W*H),xs=new Uint32Array(W),ys=new Uint32Array(H)
 let n=0,border=0,edge=0,nvis=0,sum=0,var2=0
 for(let i=0;i<W*H;i++){
  const x=i%W,y=(i-x)/W,p=4*i
  if(data[p+3]>64){
   const a=.213*data[p]+.715*data[p+1]+.072*data[p+2]
   nvis++;sum+=a;var2+=a*a
  }
  const shown=transparent?data[p+3]>96:data[p+3]>96&&Math.max(Math.abs(data[p]-bg[0]),Math.abs(data[p+1]-bg[1]),Math.abs(data[p+2]-bg[2]))>37
  if(x===0||y===0||x===W-1||y===H-1){edge++;if(shown)border++}
  if(!shown)continue
  mask[i]=1;xs[x]++;ys[y]++;n++
 }
 function extent(axis){
  let lo=0,hi=axis.length-1,a=0,b=0
  while(lo<hi&&a+axis[lo]<=n*.002)a+=axis[lo++]
  while(hi>lo&&b+axis[hi]<=n*.002)b+=axis[hi--]
  return [lo,hi-lo+1]
 }
 const [x,w]=extent(xs),[y,h]=extent(ys)
 const binary=new Uint8Array(96*96)
 for(let i=0;i<96;i++)for(let j=0;j<96;j++)binary[i*96+j]=mask[(y+Math.floor((i+.5)*h/96))*W+x+Math.floor((j+.5)*w/96)]
 const stdev=nvis?Math.sqrt(Math.max(0,var2/nvis-(sum/nvis)**2)):0
 const reliable=border/Math.max(1,edge)<.018&&n>512&&w>17&&h>17&&n/(w*h)>.38&&
  (transparent||corners.every(q=>q.every((c,k)=>k===3||Math.abs(c-bg[k])<8)))
 return {reliable,binary,aspect:w/h,stdev:round(stdev,2),ratio:round(n/(W*H)),edge:round(border/Math.max(edge,1))}
}
export async function compareImage(lib,s,image,view,m){
 const source=lib.get(s.hash),reference=await silhouette(source),model=await silhouette(image)
 const issues=[]
 if(sha(image)===s.hash||reference.stdev<2.6)issues.push('原图缺少可辨识的独立特征，需重新取证')
 if(model.stdev<2.9||model.ratio<.006||m.painted<1800||m.visible<1)issues.push('绘制面积或亮度变化不足，无法检查实体')
 if(model.edge>.025&&view!=='detail')issues.push('轮廓触边，请重选完整视角')
 if(view==='detail'&&m.partPixels<1600)issues.push('特写目标受到遮挡，需更换相机方向或明确移除遮挡件')
 if(view==='explode'&&m.moved<1)issues.push('没有实际分解位移')
 const imageTest={referenceSD:reference.stdev,modelSD:model.stdev,modelOccupancy:model.ratio,
  method:'coverage',referenceOutline:reference.reliable}
 if(groundViews.has(view)&&reference.reliable&&model.reliable){
  let mix=0,common=0
  for(let j=0;j<model.binary.length;j++){
   if(model.binary[j]||reference.binary[j])mix++
   if(model.binary[j]&&reference.binary[j])common++
  }
  const iou=common/Math.max(1,mix),ratio=reference.aspect/model.aspect
  Object.assign(imageTest,{method:'silhouette',iou:round(iou),aspectFactor:round(ratio)})
  if(iou<.45||ratio<.6||ratio>1.65)issues.push('同面轮廓或比例严重不符，请核对参考图、朝向、板型与缺件')
 }
 return {issues,imageTest}
}
export async function compareCrop(lib,doc,s,rendered,full,reference,model){
 const [x,y,w,h]=reference,[u,v,a,b]=model
 const left=await photo(lib.get(s.hash),reference)
 const sd=await silhouette(await left.resize(450,450,{fit:'inside'}).png().toBuffer())
 const right=await silhouette(rendered.image)
 const issues=[],metrics={referenceSD:sd.stdev,modelSD:right.stdev,painted:rendered.metrics.painted}
 if(sd.stdev<3.5||right.stdev<3.5||metrics.painted<240)issues.push('此局部缺少足以比对的纹理或几何边缘')
 const align=doc.align[s.id]
 if(align&&groundViews.has(full.view)){
  const mm=assemblyPhotoPoint(doc,project(align.H,[x+w/2,y+h/2]))
  const p=new Vector3((mm[0]-doc.identity.width/2)*.001,(doc.identity.height/2-mm[1])*.001,0)
   .applyMatrix4(new Matrix4().fromArray(full.camera.ndc))
  const px=[(1+p.x)*full.camera.width*.5,(1-p.y)*full.camera.height*.5]
  metrics.projectedCenter=px.map(q=>round(q,2))
  metrics.offsetMM=round(Math.hypot(px[0]-u-a/2,px[1]-v-b/2)*full.camera.mmPerPixel,3)
  const margin=policy.maxCenterErrorMM/full.camera.mmPerPixel
  if(!Number.isFinite(metrics.offsetMM)||px[0]<u-margin||px[1]<v-margin||px[0]>u+a+margin||px[1]>v+b+margin)
   issues.push('原图局部中心按标定投影后落在所选模型框外，请重核同一部位')
 }
 return {issues,metrics}
}
