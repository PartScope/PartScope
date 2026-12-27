// Run locally with the matching reference in Workshop. Never put original
// board files, unlabelled pads, net names or vendor artwork into the SPA.
import {fileURLToPath} from 'node:url'
import {dirname,resolve} from 'node:path'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {Library} from '../engine/library.mjs'
import {metricView,verifyScan,verifyFits,overlap,circleGap} from './metrology.mjs'

const dir=dirname(fileURLToPath(import.meta.url))
const lib=new Library(process.env.PARTSCOPE_LIBRARY||resolve(dir,'../../../storage/workshop'))
const {doc}=lib.read('gpu')
const s=doc.sources.find(s=>s.boardNo==='CG14745BS'&&s.revision==='1.00X'&&s.role==='board')
assert(s&&s.data&&s.format==='board','Supply CG14745BS 1.00X via Workshop')
const pcb=JSON.parse(lib.get(s.data))
lib.close()
const key=[['CN1_T','B',[[1,11],[12,82]]],['CN1_B','A',[[1,11],[12,82]]]]
const m=metricView(pcb,{datum:key,zero:[20,137.05]})
const {at,packages}=m
// Primary registration on the outer mounting grid. Independent check on
// both cooler anchor pairs, all four GPU apertures and three other bores.
// iXBT 2000×1179/1176 scans. Pixel centroids of exposed annular rings.
const refs=['BP_SCREW3','BP_SCREW2','BP_SCREW4','BP_SCREW6','BP_SCREW7','BP_SCREW8','BP_SCREW9','BP_SCREW1','BP_SCREW5','HG1','HG2','HG3','HG4','MOS_SCREW1','MOS_SCREW2']
const shots=[[[190.1,43.9],[190.2,114.8],[683.4,44.3],[1251.7,43.8],[1960.9,76.8],[1960.4,833.8],[1742.2,904.7],[1246,904.1],[413.3,904.3],[757.8,731.6],[1053.8,271.8],[758.1,271.9],[1053.7,731.8],[1741.8,686.5],[1742.1,310.5]],
[[1838.4,46.1],[1838.3,119.2],[1338.7,46.2],[759.4,46.2],[40.6,78.9],[40.7,848.5],[260.6,921.7],[769.3,921.3],[1614.6,921.5],[1261.6,748],[962.1,275.7],[1261.3,275.8],[962.1,748.1],[260.6,701],[260.7,314.8]]]
const scanned=shots.map((pts,side)=>verifyScan(m,pts.map((p,i)=>[refs[i],...p,![0,2,4,5,7,8].includes(i)]),{mirrorX:!!side,limit:.7}))
const r=n=>+n.toFixed(2),counts={},round=p=>[r(p.x),r(p.y)]
const holes=refs.map(name=>({name,x:r(at(name).x),y:r(at(name).y),r:name.startsWith('HG')?3.14:2.77}))
for(const p of at('BKT').raw.pins){const [x,y]=m.toMM(p);holes.push({name:'BKT'+p.num,x:r(x),y:r(y),r:2.79})}
const pads=[],records=[]
const compact={},details=[],phase=[]
const pairs={'0402':[1,.5],'0603':[1.6,.8],'0805':[2,1.25],'2512':[6.25,3.1],'0612':[3.1,1.55]}
for(const q of packages.values()){
 const {name:n,x,y,w,h,back,raw:p}=q,v=p.value||''
 if(!v){
  if(p.pins.length===2&&/^([PMSGE]*CE|C)\d/.test(n)&&Math.max(w,h)>7.8){
    pads.push([r(x),r(y),+(h>w),+back])
  }
  continue
 }
 const upright=h>w
 const place=(kind,W,H,code='',vert=false)=>{
  if(vert)[W,H]=[H,W]
  const a={name:n,kind,x:r(x),y:r(y),w:W,h:H,back}
  records.push(a)
  counts[kind]=(counts[kind]||0)+1
  if(['r','ml','bead','ntc','led','shunt','diode','ts','fet'].includes(kind)){
    const id=[kind,W,H,+back].join(',')
    ;(compact[id]??=[]).push(a.x,a.y)
  }else details.push([kind,a.x,a.y,W,H,+back,code,n])
 }
 if(/^SOLDER/.test(v))continue
 if(/^(MLCC|RES |TEMP RES|FERRITE|THERM|LED)/.test(v)){
  const pack=v.match(/\((\d{4})\)/)?.[1]||'0402'
  assert(pairs[pack],v)
  const kind=/^MLCC/.test(v)?'ml':/^FERRITE/.test(v)?'bead':/^THERM/.test(v)?'ntc':/^LED/.test(v)?'led':/^RS/.test(n)?'shunt':'r'
  const [a,b]=pairs[pack]
  place(kind,a,b,'',upright&&pack!=='0612')
 }else if(/^PG(M|Q)?L\d|^PML\d/.test(n)){
  const channel=p.pins.map(z=>z.net).find(t=>/^(NVVDD|MSVDD|FBVDDQ)$/.test(t))
  assert(channel,n)
  phase.push(channel)
  place('choke',10.32,7.49,channel)
 }else if(/^P[GM]QU/.test(n))place('drmos',5,5,'SiC654A')
 else if(/^POWER INDUCTOR/.test(v))place('aux',n==='L52'?8.1:6.92,n==='L52'?8.1:6.9,v.match(/INDUCTOR (\S+)UH/)?.[1].replace('.','R'))
 else if(/^CAP PL/.test(v)){
   if(v.includes('7343'))place('poly',7.3,4.3,'330',upright)
   else place('can',6.3,6.3,v.includes('820UF')?'820':'270')
 }else if(/^GDDR7/.test(v))place('ddr',12,14,'SC32',!upright)
 else if(/^G1$/.test(n))place('gpu',36,47.46,'GB203-400-A1')
 else if(n==='BKT')continue
 else if(/^J[1235]$/.test(n))place('video',n==='J5'?14.11:12.2,n==='J5'?18.83:17.98)
 else if(n==='J6')place('socket',18.6,11.12)
 else if(/^FAN_/.test(n))place('fanheader',10.5,3.32)
 else if(/^J[89]$|^SCON1$/.test(n))place('wafer',n==='J8'?17.85:11.83,5.81)
 else if(/^BIOS/.test(n))place('switch',7.51,3.15)
 else if(/^P[GM]U/.test(n)){const a=n==='PGU1'?7:3;place('pwm',a,a,a===7?'MP29816':'uP9529Q')}
 else if(/^FLASH/.test(v))place('flash',5.85,4.86,'IS25WJ032F')
 else if(/^MCU/.test(v))place('aura',5,5,'AURA82UA0')
 else if(/^E\.C/.test(v))place('ec',7,7,'IT8915FN')
 else if(/^FAN DRIVER/.test(v))place('fanctl',5.92,4.79,'NCT3949S')
 else if(/^CURRENT/.test(v))place('volt',4,4,'INA3221')
 else if(/^VOLT MON/.test(v))place('monitor',4,4,'NCP45492')
 else if(/^TEMP/.test(v))place('temp',2,2,'TMP1075')
 else if(/^XTAL/.test(v))place('clock',3.2,2.5,'27.0',upright)
 else if(/^DOWN/.test(v)&&v.includes('GS9216'))place('auxic',4,4,'GS9216')
 else if(/^MULTI SENSOR/.test(v))place('imu',2.5,2,'BMI323',upright)
 else if(p.pins.length===2)place('diode',1.51,.79,'',upright)
 else {
   const width=Math.min(3.2,r(Math.max(w,h)*.94)),height=Math.min(3.1,r(Math.min(w,h)*.86))
   place(p.pins.length>6?'ts':'fet',width,height,'',upright)
 }
}
const rails=['NVVDD','MSVDD','FBVDDQ'].map(ch=>phase.filter(x=>x===ch).length)
assert.deepEqual(rails,[16,4,3])
// The four white insulating corner pads sit outside the laminate. A
// rectangle around them would cover the resistor bank beside PROM.
const corners=[-1,1].flatMap(dx=>[-1,1].flatMap(dy=>[
 {name:'corner-x',back:false,x:r(at('G1').x+dx*15.67),y:r(at('G1').y+dy*24.61),w:7.9,h:1.52},
 {name:'corner-y',back:false,x:r(at('G1').x+dx*18.91),y:r(at('G1').y+dy*20.54),w:1.48,h:6.32}
]))
const errors=verifyFits([...records,...corners],holes)
const summary={calibration:{scale:m.scale,contactIntervals:m.pairs,maxPitchError:m.error,scanned},rails,counts,placements:records.length,holes:holes.length,errors}
console.log({pitch:m.scale,pairs:m.pairs,worst:scanned.map(v=>v.worst),counts,n:records.length,errors:errors.length})
if(errors.length){
 console.log(errors.slice(0,48))
 process.exitCode=1
}else{
 // A polymer-cap alternative may share the same footprint with a
 // fitted radial can. Keep only contact pairs clear of every package.
 const exposed=pads.filter(([x,y,vertical,back])=>[-1,1].every(d=>{
  const a={x:x+(vertical?0:d*3.1),y:y+(vertical?d*3.1:0),w:vertical?3.85:1.68,h:vertical?1.68:3.85}
  return !records.some(p=>+p.back===back&&overlap(a,p)>0)&&holes.every(p=>circleGap(a,p)>0)
 }))
 const map={pads:exposed,bores:holes.map(p=>[p.x,p.y,p.r,p.name]),components:details,passives:Object.entries(compact).map(([s,p])=>[s.split(',')[0],...s.split(',').slice(1).map(Number),p])}
 const file=resolve(dir,'../../web/src/parts/astral-metric.js')
 writeFileSync(file,'// Reconstructed package centres in millimetres (rounding = 0.01 mm, not tolerance).\n// Regenerate locally with parts/astral-layout.mjs and the matching board source.\nexport const layout='+JSON.stringify(map).replace(/\],\["/g,'],\n["')+'\n')
 writeFileSync(resolve(dir,'astral-checks.json'),JSON.stringify(summary,null,2))
}
