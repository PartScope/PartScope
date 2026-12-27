// Geometric coverage of the projected product envelope in the *source*
// image. Fitting the visible part precisely does not recover a missing edge.
const area=p=>Math.abs(p.reduce((sum,[x,y],i)=>{
 const [u,v]=p[(i+1)%p.length]
 return sum+x*v-y*u
},0))/2
function clip(p,k,edge,sign){
 const output=[]
 for(const [i,a]of p.entries()){
  const b=p[(i+1)%p.length],x=(a[k]-edge)*sign,y=(b[k]-edge)*sign
  if(x>=0)output.push(a)
  if(x*y<0)output.push(a.map((v,j)=>v+(b[j]-v)*x/(x-y)))
 }
 return output
}
const none=()=>({full:false,visible:0,uncaptured:[],overhangPx:null,areaRatio:0})
export function frameCoverage(s,a){
 const w=s?.width,h=s?.height,p=a?.corners
 if(!(w>0&&h>0)||p?.length!==4||p.some(q=>q.length!==2||!q.every(Number.isFinite))||area(p)<1)return none()
 let polygon=p
 for(const [axis,edge,sign]of [[0,0,1],[0,w,-1],[1,0,1],[1,h,-1]])polygon=clip(polygon,axis,edge,sign)
 const overhang=p.map(([x,y])=>Math.max(0,-x,-y,x-w,y-h))
 const pad=Math.max(24,Math.max(w,h)*.05)
 const uncaptured=p.flatMap(([x,y],index)=>overhang[index]>pad?[{index,px:[+x.toFixed(3),+y.toFixed(3)]}]:[])
 const ratio=+(area(polygon)/area(p)).toFixed(6)
 return {full:!uncaptured.length||ratio>=.85,visible:4-uncaptured.length,uncaptured,
  overhangPx:+Math.max(...overhang).toFixed(3),areaRatio:ratio}
}
export function referenceFrame(doc,s,a){
 const frame=frameCoverage(s,a)
 const bare=doc.category==='gpu'&&(s.view==='bare'||/裸\s*(?:板|pcb)|焊盘|unpopulated\s+pcb|\bbare\s+pcb\b/i.test((s.label||'')+' '+(s.note||'')))
 const markedPartial=/局部|局特写|局部裁切|partial\s+(?:pcb|board|view)/i.test(s.label||'')
 if(!bare)return {...frame,plane:'envelope',usable:frame.full&&!markedPartial,coversAssembly:frame.full&&!markedPartial}
 const pts=a?.points||[],range=k=>[Math.min(...pts.map(p=>p.mm[k])),Math.max(...pts.map(p=>p.mm[k]))]
 const placed=pts.length>=5&&pts.some(p=>p.check)&&pts.every(p=>p.px[0]>=0&&p.px[1]>=0&&p.px[0]<=s.width&&p.px[1]<=s.height)
 // On a GPU the cooler or blower can extend far beyond a bare PCB.
 // The visibility ratio above remains the projected *card envelope*.
 // Reuse only the observed and independently calibrated PCB surface.
 return {...frame,plane:'pcb',usable:placed&&!markedPartial,coversAssembly:false,
  controlRange:placed?[range(0),range(1)]:null,
  limits:'裸 PCB 按可见板面与实测孔位核对。整卡外包络投影比例不评价裸板完整性。不能用此配准证明风扇、外壳、冷板或被遮挡区域。'}
}
export function fullFace(doc,side,grade){
 return doc.sources.some(s=>{
  const a=doc.align[s.id]
  if(!a||s.quarantine||s.parent||s.format!=='image'||a.side!==side)return false
  if(grade){
   const coverage=grade(s)
   if(!coverage||coverage.strict&&!coverage.eligible)return false
  }
  return ['photo','teardown'].includes(s.role)&&(s.view===side||doc.category==='gpu'&&s.view==='bare')&&referenceFrame(doc,s,a).usable
 })
}
