// Independent stock acceptance. Ray-test the recycled GLB, not the inputs.
import {need} from '../../util.mjs'
import {ad103} from './noctua4080-survey.mjs'

function edge(io,p,ok){
 const probe=(x,y,d=1)=>io.at(p.x-42.15+x,p.y+3.5-y,d)
 const pins=[]
 for(const d of [-1,1]){
  const side=d===1?'B':'A'
  for(let i=1;i<=82;i++){
   const start=(i===1&&side==='A')||(i===81&&side==='B')?2.4:1.69
   const x=i<=11?i-.35:i+1.65,name=side+i
   for(const [dx,y,want] of [[0,start-.025,false],[0,start+.025,true],[0,5.585,true],[0,5.617,false],[-.343,3.98,true],[.343,3.98,true],[-.363,3.98,false],[.363,3.98,false]]){
    const a=probe(x+dx,y,d)
    ok(a?.id===p.id&&a.gold===want&&(!want||Math.abs(d*(a.z-p.z)-.785)<.005),name+' 触点位置、长度或板厚错误')
   }
   pins.push({name,x,length:start===2.4?3.2:3.91})
  }
 }
 for(const y of [.2,2.77,6.982]){
  for(const x of [11.24,12.15,13.06])ok(!probe(x,y),'防呆键被封闭')
 }
 for(const x of [4,11.15,13.15,65.75,84.24])ok(probe(x,1.55)&&!probe(x,-.05),'插入边界错误')
 for(const x of [1.65,18.65,79.65])for(const d of [-1,1]){
  const q=probe(x,.34,d)
  ok(q&&!q.metal&&Math.abs(d*(q.z-p.z)-.4006)<.012,'导入角厚度错误')
 }
 return {contacts:164,pitch:1,thickness:1.57,pins,keys:[{x:12.15,width:1.9,openTo:7}],rateGTs:16,standard:'CEM 4.0, Fig.78'}
}

function power(io,p,ok){
 const origin=p.z-4.035
 const at=(x,s,z)=>[p.x+x,p.y-7.895+s,origin+z]
 const cast=(x,z)=>io.segment(at(x,-.1,z),at(x,7.2,z))
 const check=(q,bearing,metal,label,tolerance=.025)=>ok(q?.id===p.id&&q.metal===metal&&Math.abs(q.depth-bearing-.1)<tolerance,label)
 const pins=[]
 for(let n=1;n<=16;n++){
  const sense=n>12,name=sense?'S'+(n-12):String(n)
  const x=sense?3-2*(n-13):7.5-3*((n-1)%6)
  const z=sense?8.85:n<=6?6.40:3.4
  const hole=sense?15.64:n<=6?13:10
  const start=sense?.45:2.4,end=sense?4.45:6.6,h=sense?.15:.32
  check(cast(x,z),start,true,'H+ 端子深度 '+name)
  for(const d of [-1,1]){
   for(const [u,v] of [[d,0],[0,d]]){
    const shoulder=cast(x+u*(h-.012),z+v*(h-.012))
    ok(shoulder?.metal&&shoulder.depth>start+.24&&shoulder.depth<start+.79,name+' 端头斜面')
    check(cast(x+u*(h+.017),z+v*(h+.017)),end,false,name+' 截面过大')
    const tail=io.segment(at(x+u*(h-.015),hole+v*(h-.015),-3.45),at(x+u*(h-.015),hole+v*(h-.015),-.2))
    ok(tail?.metal&&tail.id===p.id,'焊脚缺失 '+name)
   }
   if(!sense){
    const slot=n===9?0:n===2||n===8?-1:1
    check(cast(x+d*.997,z+.997),slot===d?0:end,false,name+' 切角错误',.05)
    check(cast(x+d*1.242,z),end,false,name+' 主孔偏小')
    check(cast(x+d*1.315,z),0,false,name+' 主孔偏大',.05)
    check(cast(x+d*1.05,z-1.05),end,false,name+' 下沿异常')
   }
  }
  const tail=io.segment(at(x,hole,-3.38),at(x,hole,.17))
  ok(tail?.metal&&tail.id===p.id&&Math.abs(tail.depth-.20)<.025,'焊尾长度 '+name)
  pins.push({name,x,z,tip:start,engagement:Number((end-start).toFixed(2)),tail:hole-10})
 }
 for(const d of [-1,1]){
  check(cast(d*4.662,9.18),4.45,false,'信号槽偏窄')
  check(cast(d*4.75,9.18),0,false,'信号槽偏宽',.05)
  const tab=io.segment(at(d*6.7,5.68,-3.1),at(d*6.7,5.68,-1.7))
  ok(tab?.metal&&Math.abs(tab.depth-.49)<.02,'缺侧固持脚')
 }
 check(cast(0,.28),1.865,false,'插座导入斜坡')
 const cap=io.segment(at(1.87,10.6,11.6),at(1.87,10.6,10.39))
 ok(cap?.id===p.id&&!cap.metal,'反向后盖错误')
 return {contacts:16,pitch:3,signalPitch:2,pins,standard:'CEM 5.0 H+ 12VHPWR · reverse DIP',thickness:14.43}
}
function contact(io,p,ok){
 const angle=Number(p.angle)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),base=p.z-.55
 const joint=(x,y)=>io.segment([p.x+c*x-s*y,p.y+s*x+c*y,base-.12],[p.x+c*x-s*y,p.y+s*x+c*y,base+.32])
 let count=0
 for(let row=0;row<18;row++){
  const y=.75*row-6.375
  for(let col=0;col<14;col++){
   const x=col*.75-4.875,q=joint(x,y),gap=col>4&&col<9
   if(gap){ok(!q,'空列出现焊球');continue}
   ok(q?.id===p.id&&q.metal&&Math.abs(q.depth-.12)<.014,'KPA 焊球缺失 '+row+','+col)
   ok(!joint(x+.25,y)&&joint(x+.222,y)?.metal,'球径与间隙错误')
   count++
  }
 }
 ok(count===180,'KPA 焊球数量错误')
 return {contacts:count,pitch:.75,rows:18,columns:14,empty:[6,7,8,9],thickness:1.1}
}
function carrier(io,p,ok){
 const angle=Number(p.angle)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),base=p.z-.8725
 const top=(x,y,z,metal=false)=>{
  const a=p.x+c*x-s*y,b=p.y+s*x+c*y
  const hit=io.segment([a,b,base+1.89],[a,b,base])
  ok(hit?.id===p.id&&hit.metal===metal&&Math.abs(hit.z-base-z)<.011,'AD103 表面高度或材料 '+[x,y,z].join('/'))
 }
 top(0,0,1.745)
 for(const d of [-1,1]){
  top(d*12,0,1.745);top(0,d*7.515,1.745)
  top(d*12.5,0,1.27,true);top(0,d*8.104,1.27,true)
  top(d*13.12,0,1.1);top(0,d*8.589,1.1)
 }
 for(const [,x,y,w,h] of ad103.hits){
  top(x,y,1.37)
  for(const d of [-1,1])top(x+(w>h?d*.244:0),y+(h>w?d*.244:0),1.389,true)
 }
 for(const [x,y] of [[-12.55,-10.09],[12.01,10.23],[.04,-10.23],[-14.72,5.92]])top(x,y,1.1)
 for(const [name,x,y] of ad103.landmarks)if(name!=='corner')top(x,y,1.114,true)
 return {mechanical:true,contacts:null,pitch:null,checks:{die:[24.45,15.48],passives:85,joins:170,registration:ad103.digest,gaps:4}}
}
function mlp55(io,p,ok){
 // Independent verification on the exported model. 31 numbered perimeter
 // terminals. SW edge lands share two shoulders, VIN and PGND share combs.
 const a=Number(p.angle)*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
 const test=(x,y,dz=-1)=>{
  const u=x-2.5,v=y-2.5,X=p.x+u*c-v*s,Y=p.y+u*s+v*c
  return io.segment([X,Y,p.z+dz*.46],[X,Y,p.z])
 }
 const end=(x,y,has=true,n='')=>{
  const h=test(x,y)
  ok(h?.id===p.id&&h.metal===has&&(!has||Math.abs(h.depth-.085)<.003),'MLP55 接点或间隔错误 '+n+' ('+x+', '+y+')')
 }
 let count=0
 const lead=(n,x,y,wide)=>{
  for(const d of [-.139,-.078,0,.078,.139])end(x+(wide?d:0),y+(wide?0:d),Math.abs(d)<.1,n)
  count++
 }
 for(let i=0;i<8;i++){
  const t=.75+i*.5
  lead(i+1,.036,t,false)
  if(i!==3)lead(9+i-(i>3?1:0),t,4.964,true)
  lead(16+i,4.964,5-t,false)
  lead(24+i,5-t,.036,true)
 }
 end(2.25,4.964,false,'空位')
 for(const [x,y] of [[1.31,1.49],[2.6,.985],[1.37,3.38],[3.43,3.74],[3.82,1.25],[2.56,2.02],[4.74,2.04],[3.52,.288]])end(x,y)
 for(const [x,y] of [[.60,1.4],[1.002,2.354],[2.046,3.543],[2.86,1.314],[4.454,2.2],[3.52,.632]])end(x,y,false)
 const top=test(2.2,2.45,1),index=test(.54,.49,1)
 ok(top?.id===p.id&&Math.abs(top.depth-.085)<.003&&!top.metal,'MLP55 顶部外形或高度错误')
 ok(index?.id===p.id&&index.depth-top.depth>.015&&index.depth-top.depth<.03,'MLP55 缺少 Pin 1 定位凹点')
 return {contacts:count,pitch:.5,checks:{exposed:4,exposedIds:[32,33,34,35],thickness:.75,absent:[2.25,5],reference:'DWG 6025 Rev. F'}}
}
export function noctuaGauge(io,g,plan,offset=0){
 const start=io.total(),p=plan.parts.find(q=>q.id===g.owner)
 const ok=(test,reason)=>need(test,g.type+' · '+reason,422,'GAUGE')
 const kind={'pcie-x16-cem4':edge,'power-12vhpwr':power,'micron-d8bzf':contact,'ad103-301':carrier,'vishay-mlp55-31l':mlp55}[g.type]
 ok(kind&&p?.side==='front'&&([contact,carrier,mlp55].includes(kind)||Number(p.angle??0)===0),'标准件朝向错误')
 const r=kind(io,p,ok)
 ok(g.contacts===r.contacts&&g.pitch===r.pitch,'声明与实体结构不符')
 return {id:g.id,type:g.type,owner:g.owner,...r,rays:io.total()-start}
}
