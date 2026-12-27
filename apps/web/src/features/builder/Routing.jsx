import React,{useState} from 'react'
import {Cable,CheckCircle2,AlertTriangle,RotateCcw,Waves} from 'lucide-react'
import {routeStatus} from './route-summary.js'
export {routesFor} from './route-summary.js'
import './routing.css'

const mm=n=>Number.isFinite(n)?Number(n.toFixed(1))+' mm':'—'
const deg=n=>Number.isFinite(n)?Number(n.toFixed(1))+'°':'—'
function Limit({name,id,config,edit,standard}){
 const [draft,type]=useState(null)
 const value=config[id]
 const raw=draft??value??''
 const ok=raw===''||Number(raw)>=1&&Number(raw)<=90
 function save(){
  const n=raw===''?undefined:Math.round(Number(raw)*10)/10
  if(ok&&n!==value)edit({[id]:n})
  type(null)
 }
 return <div className="routeLimit">
  <label><span>{name}</span>
   <input inputMode="decimal" type="number" min="1" max="90" step="0.1" value={raw}
    aria-label={name+'每 10 mm 最大折弯角'} aria-invalid={!ok} placeholder={standard}
    onChange={e=>type(e.target.value)} onBlur={save}
    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape')type(null)}}/>
   <span>° / 10 mm</span>
  </label>
  <button title={'恢复'+name+'默认折弯限制'} aria-label={'恢复'+name+'默认值'} disabled={value==null&&draft==null}
    onMouseDown={e=>e.preventDefault()} onClick={()=>{type(null);if(value!=null)edit({[id]:undefined})}}><RotateCcw size={15}/></button>
  {!ok&&<small>请输入 1 至 90 之间的数值</small>}
 </div>
}
const timestamp=n=>Math.floor(n/60)+':'+String(Math.floor(n)%60).padStart(2,'0')
function videoAt(shot){
 try{
  const link=new URL(shot.url)
  if(!['http:','https:'].includes(link.protocol))return
  if(/(^|\.)(bilibili\.com|youtube\.com|youtu\.be)$/.test(link.hostname))link.searchParams.set('t',String(Math.floor(shot.start)))
  return link.href
 }catch{return}
}
function Guidance({row}){
 const guide=row.advice
 if(!guide)return null
 return <details className="routeGuide" data-used={guide.used}>
  <summary><b>{guide.used?'按建议':row.ok?'已改道':'建议未采用'}</b> {guide.label}</summary>
  {guide.reason&&<p>{guide.reason}</p>}
  <div className="routeChain">{guide.via.join(' → ')}</div>
  <ol>{guide.steps.map((text,n)=><li key={n}>{text}</li>)}</ol>
  <span>取证范围 · {guide.grade}</span>
  {guide.evidence.map(shot=><div className="routeShot" key={shot.id}>
    <a href={videoAt(shot)} target="_blank" rel="noopener noreferrer">{shot.author} · {timestamp(shot.start)}–{timestamp(shot.end)} ↗</a>
    <small>{shot.scope==='exact'?'同版':'同系'} · {shot.layout} · {shot.note}</small>
  </div>)}
 </details>
}
const current=n=>Number.isFinite(n)?Number(n.toFixed(3))+' A':'待核'
function FanLeadInfo({row}){
 if(row.family!=='pwm')return null
 const shared=row.slots?.length>1
 const speed=({'Full-Speed':'默认全速','Q-Fan Controlled':'Q-Fan 调速'})[row.defaultSpeed]||row.defaultSpeed
 const basis=({start:'启动电流',maximum:'最大电流',label:'铭牌电流',rated:'额定电流'})[row.ampBasis]||'电流'
 const sources=[[row.headerSource,row.hub&&!row.control?'集线器资料':'主板手册'],[row.ratingSource,'设备规格'],[row.labelSource,'铭牌']]
 if(row.moduleSource)sources.push([row.moduleSource,'转接头说明书'])
 if(row.available>0&&row.leadSource!==row.ratingSource)sources.push([row.leadSource,'线长依据'])
 return <details className="routeGuide" data-fan-lead={row.slot}>
  <summary><b>{row.location||'风扇供电'}</b> · {row.control?'PWM 信号':row.header?'负载 / 上限 '+current(row.amps)+' / '+current(row.headerAmps):'接口待核'}</summary>
  {row.device&&<div className="routeChain">{row.device}{shared&&' × '+row.slots.length}{row.header&&' → '+row.header}</div>}
  <dl>
   {!row.control&&<><dt>12 V {shared?'合计':null}{basis}</dt><dd>{current(row.amps)}</dd></>}
   {row.ratedAmps>0&&row.ratedAmps!==row.amps&&<><dt>厂商额定电流</dt><dd>{current(row.ratedAmps)}</dd></>}
   {Number.isInteger(row.exitIndex)&&<><dt>滑轨接头</dt><dd>{row.exitIndex===0?'默认出线':'翻转出线'} · 估算</dd></>}
   {row.ledAmps>0&&<><dt>5 V 灯效另计</dt><dd>{current(row.ledAmps)}</dd></>}
   {row.header&&<><dt>插座电流上限</dt><dd>{current(row.headerAmps)}</dd></>}
   {(speed||row.sharedControl)&&<><dt>调速方式</dt><dd>{[speed,row.sharedControl&&'共用 '+row.sharedControl+' 组'].filter(Boolean).join(' · ')}</dd></>}
   <dt>{row.nativeLength?'含延长线':'线长'}</dt><dd>{row.available>0?mm(row.available):'待核'}</dd>
  </dl>
  {row.note&&<small>{row.note}</small>}
  {!row.control&&row.startingCurrent==null&&<small>启动电流待核。</small>}
  <div className="routeShot">{sources.map(([url,label])=>typeof url==='string'&&url.startsWith('https://')&&
    <a key={label} href={url} target="_blank" rel="noopener noreferrer">{label} ↗　</a>)}</div>
 </details>
}
function CardLeadInfo({row}){
 if(row.family!=='pcie'||row.port!=='ext-pwr')return null
 const references=[[row.cardSource,'扩展卡手册'],[row.sampleSource,'线材实测']]
 return <>
  <small>{row.note}仅检查插头位置与路径。实验卡线序和适用线材须按实物版本核对。</small>
  <details className="routeGuide" data-card-lead={row.slot}>
   <summary><b>USB 辅助供电</b> · {row.psuPort||'模组口待核'}</summary>
   <div className="routeChain">{row.device} · {row.location} · EXT_PWR</div>
   {row.psuPort&&<small>以随附 PCIe 6+2 线的六针部分估算，另两针不计入卡端。模组端的孔位只表示机械布局。</small>}
   {row.leadNote&&<small>{row.leadNote}</small>}
   <div>{references.map(([url,label])=>typeof url==='string'&&url.startsWith('https://')&&
    <a key={label} href={url} target="_blank" rel="noopener noreferrer">{label} ↗　</a>)}</div>
  </details>
 </>
}
const passageKind={window:'穿孔',edge:'绕边',strap:'穿带'}
function Threaded({row}){
 if(!row.ok||!row.through?.length)return null
 const feed=['atx','eps','gpu','sata','pcie'].includes(row.family)
 const sequence=feed?[...row.through].reverse():row.through
 return <details className="routeGuide routePassages" data-used="true">
   <summary><b>经过位置</b> · {sequence.length} 处</summary>
   <ol>{sequence.map(step=><li key={step.id}>
     <span>{passageKind[step.kind]}</span> {step.label}
     <small>{step.count>1?step.count+' 根导线 · ':''}截面余量约 {mm(step.clearance)}</small>
   </li>)}</ol>
   <small>按线材外径核对截面。插头能否穿过要另外确认。</small>
 </details>
}
function LoomSummary({wires}){
 const anchors=new Map(),openings=new Map(),edges=new Map()
 function put(dst,step,wire){
   if(!dst.has(step.id))dst.set(step.id,{...step,members:[]})
   dst.get(step.id).members.push(wire.name)
 }
 for(const row of wires){
   if(!row.ok)continue
   for(const q of row.through||[])put(q.kind==='strap'?anchors:q.kind==='edge'?edges:openings,q,row)
   for(const q of row.ties||[])put(anchors,q,row)
 }
 const stats=[openings.size&&openings.size+' 个穿线孔',edges.size&&edges.size+' 处绕边',anchors.size&&anchors.size+' 处束线'].filter(Boolean)
 if(!stats.length)return null
 return <details className="loomSummary">
   <summary>背面理线 <span>{stats.join(' · ')}</span></summary>
   {[...anchors.values(),...openings.values(),...edges.values()].map(q=>
    <div key={q.id}><b>{q.label}</b>{q.channel&&<span> · {q.channel}</span>}
      <small>{q.members.join('、')}</small>
    </div>)}
   <p>同一处只计一次。束间扎带随线束固定，原装织带和金属桥位于机箱上。</p>
 </details>
}
function Route({row,index}){
 const used=Math.max(row.longest||0,row.length||0)
 const wire=row.kind==='wire'
 const label=wire?row.name:(row.kind==='gpu-hose'?'显卡':'冷头')+'水管 '+(index+1)
 return <article className="routeItem" data-ok={row.ok} data-pending={!!row.unassessed}>
  <header>{wire?<Cable/>:<Waves/>}<b>{label}</b><span>{row.ok?<><CheckCircle2/>有解</>:<><AlertTriangle/>{row.unassessed?'待核实':'未接通'}</>}</span></header>
  {row.ok?<dl>
   <dt>{wire?'路径用线':'管长'}</dt><dd>{mm(row.length)}</dd>
   {row.gravity?.acceleration>0&&row.gravity.below>.05&&<><dt>低于较低管口</dt><dd>{mm(row.gravity.below)}</dd></>}
   {row.cores>0&&<><dt>独立导线</dt><dd>{row.cores} 根</dd><dt>最长单线估计</dt><dd>{mm(row.longest)}</dd></>}
   {row.backRun>0&&<><dt>托盘背面连续走线</dt><dd>{mm(row.backRun)}</dd></>}
   {wire&&row.available!=null&&<><dt>可用余量</dt><dd>{mm(!row.joint&&used<=row.nativeLength?row.nativeLength-used:row.slack)}</dd></>}
   {row.joint&&<>
     <dt>{row.joint.label}</dt><dd>已配对</dd>
     <dt>{row.family==='pwm'?'风扇原线':'电源侧'}</dt><dd>{mm(row.joint.start)}{row.joint.before>0?' / '+mm(row.joint.before):' · 待核'}</dd>
     <dt>{row.family==='pwm'?'预接延长线':'机箱侧'}</dt><dd>{mm(row.joint.end)}{row.joint.after>0?' / '+mm(row.joint.after):' · 待核'}</dd>
   </>}
   {wire&&!row.joint&&row.nativeLength>0&&<><dt>{used>row.nativeLength?'需要延长线':'原线可达'}</dt><dd>{mm(row.nativeLength)}{used>row.nativeLength?' + '+mm(row.available-row.nativeLength):''}</dd></>}
   <dt>最大折弯 / 限制</dt><dd>{deg(row.bendDegPer10)} / {deg(row.maxBendDegPer10)}</dd>
   {Number.isFinite(row.tightestRadius)&&<><dt>最小弯曲半径</dt><dd>{mm(row.tightestRadius)}</dd></>}
   {Number.isFinite(row.separation)&&<><dt>与其他管线间距 ≥</dt><dd>{mm(row.separation)}</dd></>}
  </dl>:row.unassessed?<p>{row.reason}。</p>:<p>{row.reason}。{row.reason==='长度不足'?'可用长度 '+mm(row.lengthLimit)+'，端点直距 '+mm(row.distance)+'。':wire?'请检查接头方向或调整安装位置。':'请尝试调转水室或冷头出管方向。'}</p>}
  {row.family==='pwm'&&Number.isFinite(row.trialTurn)&&<small>可在“更换风扇”中将{row.location||'该风扇'}的线位调到 {row.trialTurn}°，保持风向，再检查走线。</small>}
  <FanLeadInfo key={[row.device,row.slot,row.header,row.amps].join('/')} row={row}/>
  {row.chassisCircuit&&<div className="routeGuide" data-circuit={row.chassisCircuit}>
     {row.psuPort&&<div className="routeChain">{row.psuPort} → {row.chassisCircuit}</div>}
     {row.note&&<small>{row.note}</small>}
     {typeof row.partSource==='string'&&row.partSource.startsWith('https://')&&<a href={row.partSource} target="_blank" rel="noopener noreferrer">机箱接线依据 ↗</a>}
   </div>}
  <CardLeadInfo key={[row.device,row.slot,row.psuPort,row.leadSource].join('/')} row={row}/>
  <Threaded row={row}/>
  {row.ties?.length>0&&<details className="routeGuide routeTies" data-used="true">
   <summary>扎带固定 · {row.ties.length} 处</summary>
   {row.ties.map(tie=><p key={tie.id}><b>{tie.label}</b>{tie.names.length>1?'，与 '+tie.names.filter(n=>n!==row.name).join('、')+' 共用扎带':'，单束固定'}</p>)}
  </details>}
  {row.longest>row.available&&row.available>0&&<small>弯道外侧的单线可能偏短，需复核实际余量。</small>}
  {row.datumGrade==='inferred'&&<small>{row.family==='pwm'?(row.usage==='pump'?'泵线出口为推定位置，装机前请核对出线侧。':'出线口按模型估算，需核对实物方向。'):'接口朝向取自模型配准，实物插头和线束仍需复核。'}</small>}
  {row.overall>0&&<small>{row.joint?'两侧合计':'原线'} {mm(row.overall)}，已预留两端插头。{typeof row.leadSource==='string'&&row.leadSource.startsWith('https://')&&<a href={row.leadSource} target="_blank" rel="noopener noreferrer">线长依据 ↗</a>}</small>}
  <Guidance row={row}/>
  {wire&&row.available==null&&row.ok&&<small>未核实原配线长，仅计算两端护套间的用线。</small>}
 </article>
}
export default function Routing({report,config,edit,result,choose}){
 const [issueFilter,filter]=useState(false)
 const {rows:lines,waiting,error,issues,pending,disconnected,connected}=routeStatus(report,config)
 const filtered=issueFilter&&issues.length>0
 const water=lines.filter(h=>h.kind!=='wire'),wires=lines.filter(h=>h.kind==='wire')
 const options=result.v.chassis?.routing?.patterns?.length
 const advised=lines.filter(l=>l.advice?.used).length
 const preset=rows=>{const levels=new Set(rows.filter(l=>Number.isFinite(l.maxBendDegPer10)).map(l=>deg(l.maxBendDegPer10).slice(0,-1)))
  return levels.size===1?[...levels][0]:'自动'}
 return <section className="routePanel fitChecks" aria-label="自动布管与布线">
  <header><strong>自动布管与布线</strong>{!!lines.length&&<span>{connected} / {lines.length} 接通</span>}</header>
  {!!issues.length&&<div className="routeReview">
    <span>{[disconnected&&disconnected+' 未接通',pending&&pending+' 待核实'].filter(Boolean).join(' · ')}</span>
    <button aria-pressed={filtered} onClick={()=>filter(!filtered)}>{filtered?'显示全部':'仅看待处理'}</button>
  </div>}
  <LoomSummary wires={wires}/>
  {water.some(r=>r.gravity?.acceleration>0)&&<details className="routeGuide" data-used="true">
    <summary><b>水管下垂</b> · 按机箱摆放方向计算</summary>
    <p>保持管长、管口方向和最小弯曲半径，按重力与抗弯刚度估算管形。转动视角不会改变管形。{water.some(r=>r.gravity?.estimated)&&'缺少实测刚度的水管按外径估算。'}</p>
  </details>}
  <p>沿接口方向出线，角度越小，转弯越缓。</p>
  {wires.some(w=>w.cores)&&<p>电源线按独立导线显示。插头内的分线为装配示意，实际接线须使用电源原配线材。</p>}
  <div className="routeLimits">
   {(water.length>0||result.v.cooler?.radiator||!!result.v.gpu?.rad)&&<Limit name="水管" id="hoseBend" {...{edit,config}} standard={preset(water)}/>}
   <Limit name="线缆" id="wireBend" {...{edit,config}} standard={preset(wires)}/>
   {options>0&&<div className="routePreference">
    <label className="routeVisible"><input type="checkbox" checked={!config.freeRoute} onChange={e=>edit({freeRoute:!e.target.checked})}/>优先采用机箱建议</label>
    {!waiting&&<p>{config.freeRoute?'自由寻路，保留长度、折弯和避让检查。':advised>0?advised+' 根经过建议区域，展开各条管线可查看依据。':'当前未采用机箱建议。仅显示求解通过的管线。'}</p>}
   </div>}
   <label className="routeVisible"><input type="checkbox" checked={!config.hideWires} onChange={e=>edit({hideWires:!e.target.checked})}/>显示连接线</label>
  </div>
  <div aria-live="polite">
   {error?<p role="alert">{error} 可返回 3D 试装重试。</p>:waiting?<p role="status">{report?.config===config&&report.routing?'正在核算接头、折弯和避让…':'正在读取安装位置…'}</p>:!lines.length?<p>当前选件没有可配对的管线端点。需要已定位的接头、接口和安装面。</p>:lines.map((row,i)=>(!filtered||!row.ok)&&<Route key={row.name+'-'+i} row={row} index={lines.slice(0,i).filter(r=>r.kind===row.kind).length}/>)}
  </div>
  {lines.some(l=>l.family==='storage')&&<button className="routeJump" onClick={()=>choose('second')}>查看硬盘接口与供电</button>}
  {!!result.v.gpu?.radiator&&result.fit.case&&<button className="routeJump" onClick={()=>choose('gpu')}>调整显卡冷排方向</button>}
  {lines.some(l=>l.family==='pwm'&&l.slot?.startsWith('cooler/')&&Number.isFinite(l.trialTurn))&&!result.v.cooler?.radiator&&
    <button className="routeJump" onClick={()=>choose('cooler')}>查看散热器和换扇选项</button>}
  {!!result.v.cooler?.radiator&&<button className="routeJump" onClick={()=>choose('cooler')}>调整冷头与冷排方向</button>}
  <p>结果按部件外廓估算。经过建议区域仅代表走向相符。默认角度为建模参考值，未核实的插头、固定夹和余线收纳需实物复核。分解时隐藏跨部件线缆。</p>
 </section>
}
