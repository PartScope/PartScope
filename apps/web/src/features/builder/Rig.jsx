import LensControl from '../../shared/LensControl.jsx'
import {lensDefaults} from '@partscope/renderer/lens'
import { $t } from '@partscope/i18n'
import {routeStatus} from './route-summary.js'
import {RouteProgress} from './route-progress.js'
import {useLocale} from '@partscope/i18n/react'
import {browseButtons} from '../../shared/navigation.js'
import React,{useEffect,useRef,useState} from 'react'
import {Box,Layers,Maximize,Minimize,Plus,Minus,Scan,RotateCcw,Move3D,AlertTriangle,Ruler,Focus,LoaderCircle,Axis3d,Fan,ChevronRight} from 'lucide-react'
import {title} from '@partscope/fit/inventory'
import {caseGauges} from '@partscope/renderer/assembly/gauge'
import {connection} from '@partscope/renderer/assembly/sync'
import {usePixelScreen} from '../PixelDisplay.jsx'
import {mountRig} from '@partscope/renderer/assembly/host'

const empty={waiting:[],display:[],bad:[],limits:[],proxies:[]}
const views=[['iso','斜视'],['front','正视'],['rear','后置'],['under','仰视'],['back','背面']]
export default function Rig({wide,openRoutes,needsReport,onExpand,config,result,active,choose,change,studio,openLights,lights,reportLights,routeProgress}){
 const en=useLocale()==='en'
 const pixel=usePixelScreen(config.chassis,result.v.chassis?.pixelDisplay)
 const [focal,changeFocal]=useState(lensDefaults.assembly)
 const sceneLights=React.useMemo(()=>pixel?{...studio,screenProgram:pixel.program}:studio,[pixel,studio])
 const fallback=useRef(false)
 const surface=useRef(),controller=useRef(),latest=useRef()
 const [visible,show]=useState(false)
 const scale=useRef(),[metric,inspect]=useState('')
 const measurable=Object.keys(caseGauges(result))
 const [panels,setPanels]=useState('open')
 latest.current=choose
 const [status,update]=useState(empty),[view,look]=useState('iso'),[open,lift]=useState(false),[guides,guide]=useState(true),[fail,error]=useState(''),[retry,recreate]=useState(0)
 useEffect(()=>{
  const node=surface.current
  const size=()=>show(node.clientWidth>0&&node.clientHeight>0)
  const observer=new ResizeObserver(size)
  observer.observe(node);size()
  return ()=>{observer.disconnect();controller.current?.dispose();controller.current=null}
 },[retry])
 // Inspection needs the measured poses even when the mobile viewport is
 // on a text panel. The renderer itself goes idle at zero canvas size.
 const needed=visible||needsReport
 useEffect(()=>{if(fail)reportLights({config,error:fail,waiting:[]})},[fail,config,reportLights])
 useEffect(()=>{
  if(!needed||controller.current)return
  try{
   const control=mountRig(surface.current,{
    scale,fallback:()=>{fallback.current=true;update(empty);recreate(v=>v+1)},pick:k=>latest.current(k),
    routeProgress:routeProgress?.publish,
    status:s=>{
     if(!s.routing&&!s.waiting?.length)routeProgress?.publish(s.config,null)
     update(s);reportLights(s)
    },fail:error
   },sceneLights,fallback.current)
   controller.current=control
  }catch{error('浏览器未能启动 3D 预览，选件和装机检查仍可使用。')}
 },[needed,retry])
 useEffect(()=>{
  if(!needed)return
  routeProgress?.publish(config,null)
  controller.current?.sync(result,config)
 },[needed,result,config,retry,routeProgress])
 useEffect(()=>{controller.current?.lighting(sceneLights)},[sceneLights,needed,visible,retry])
 useEffect(()=>{controller.current?.focal(focal)},[focal,needed,visible,retry])
 const panelMode=mode=>{setPanels(mode);controller.current?.panels(mode)}
 const ruler=panels!=='brackets'&&!open&&measurable.includes(metric)?metric:''
 useEffect(()=>{if(visible)controller.current?.measure(ruler)},[ruler,visible,retry])
 const selectView=k=>{look(k);controller.current?.view(k)}
 const focus=()=>controller.current?.focus(active)
 // A GPU swap keeps the same role. Wait for a snapshot of this exact list
 // before exposing the previous mesh's controls or announcing completion.
 const routes=routeStatus(status,config)
 const current=status.config===config
 const busy=!current||status.waiting.length>0||!!status.routing||!!status.rendering
 const total=current?status.planned:0
 const pendingNames=current?[...new Set(status.waiting.map(k=>title[k]||k))].slice(0,2).join('、'):''
 const progress=!current?'正在更新装机方案':status.routing?'正在计算管线':status.rendering?'正在绘制整机':pendingNames?'正在装入 '+pendingNames:'正在准备模型'
 const linked=(current?status.devices||[]:[]).filter(v=>v.profile&&connection(studio,v.id)==='sync').length
 const isCase=!!result.fit.case
 const radiatorPanel=!!(result.fit.case?.loop?.fixture?.ok&&!result.unplaced.has('cooler')||result.fit.case?.gpuLoop?.fixture?.ok&&!result.unplaced.has('gpu'))
 const bracketPanel=!!result.v.chassis?.mounts?.psu.inspect?.length
 const backPanel=!!result.v.chassis?.groups?.back?.length
 useEffect(()=>{if(!radiatorPanel&&panels==='radiator'||!backPanel&&panels==='back'||!bracketPanel&&panels==='brackets'){panelMode('open');selectView('iso')}},[backPanel,bracketPanel,panels,radiatorPanel])
 const turn=result.fit.coolerTurn
 const liquid=result.v.cooler?.radiator
 const [moving,spin]=useState(false)
 useEffect(()=>{if(visible)controller.current?.spin(moving&&!open&&panels!=='brackets')},[visible,moving,open,retry,panels])
 const gap=result.fit.extension?.coolerGap
 const turnNote=gap>0?' · 竖卡净距 '+gap+' mm':result.fit.extension?.omitted?' · 已取下竖卡':gap===0?' · 与竖卡相交':result.fit.extension?.coolerCheck==='bounds'?' · 外廓估算':''
 const turnText=turn?'反装 180°':'正装 0°'
 const contactText=ruler==='cooler'?'收起交线':'查看交线'
 const zones=new Set(result.fit.intersections?.map(q=>q.host))
 const onlyFrame=panels==='brackets'&&!open
 const canFocus=current&&panels!=='brackets'&&(status.display.includes(active)||guides&&status.proxies.includes(active))
 return <section className={'rig'+(isCase?' registeredCase':'')} aria-busy={busy&&!fail} aria-label={$t("三维试装")} data-gauge={ruler} data-bracket={result.fit.case?.powerMount?.id} data-bracket-view={view==='mount'?result.fit.case?.powerMount?.viewAxis?.join(','):undefined} data-screws={current&&status.screws?JSON.stringify(status.screws):undefined} data-fans={current?JSON.stringify(status.fans):undefined} data-plates={current?JSON.stringify(status.plates):undefined} data-storage={current?JSON.stringify(status.storage):undefined} data-drives={current?JSON.stringify(status.drives):undefined} data-motors={current?status.motors:undefined} data-loop={current?status.loop:undefined} data-wires={current&&status.wires?JSON.stringify(status.wires):undefined} data-hoses={current&&status.hoses?JSON.stringify(status.hoses):undefined} data-dimms={result.fit.dimm?.join(' ')} data-insert={result.fit.insert?.id} data-inlet={isCase?result.fit.case.rear?.id||'default':undefined} data-cooler-turn={turn!=null?turn*90:undefined} data-panels={isCase?open?'explode':panels:undefined} data-hidden={isCase?status.hidden?.join(' '):undefined} data-ready={!busy&&!fail} data-installed={status.display.join(' ')} data-failed={status.bad.join(' ')}>
  <canvas key={retry} ref={surface} aria-label={$t("鼠标左键旋转、右键平移，滚轮缩放，点选零件可换件")}/>
  <svg className="rigRuler" aria-hidden="true" ref={scale} style={{display:ruler?'block':'none'}}>
   <path className="rulerVolume"/>{[0,1,2,3].map(i=><g key={i}><path/><rect height="24" rx="5"/><text textAnchor="middle" dominantBaseline="central"/></g>)}
   <path className="mountHoles"/><path className="mountSeats"/><path className="rigClash" stroke="#ff8968" strokeWidth="1.6" fill="none"/>
  </svg>
  <div className="rigToolbar">
  <div className="rigBar">
   <div className="rigSwitch" role="group" aria-label={$t("相机视角")} onKeyDown={browseButtons}>{(onlyFrame?[...views,['mount','跟随挂位']]:views).map(([id,label])=><button key={id} aria-pressed={view===id} onClick={()=>selectView(id)}>{$t(label)}</button>)}</div>
   <div className="rigSwitch" role="group" aria-label={$t("视图工具")} onKeyDown={browseButtons}>
    <button aria-pressed={open} title={$t("分解或合拢各个零件")} onClick={()=>{lift(!open);controller.current?.explode(!open)}}><Layers/>{$t("分解")}</button>
    {isCase&&<button disabled={open||panels==='brackets'} aria-pressed={!!ruler} title={$t("测量机箱和已选配件")} onClick={()=>inspect(ruler?'':'chassis')}><Ruler/>{$t("测量")}</button>}
    <button aria-pressed={guides} title={$t(isCase?'显示或隐藏仅有规格的配件轮廓':'显示机箱与无模型配件的尺寸框')} onClick={()=>{guide(!guides);controller.current?.refs(!guides)}}>{!isCase&&<Ruler/>}{$t("尺寸框")}</button>
   </div>
  </div>
  {isCase&&<div role="group" onKeyDown={browseButtons} className="rigSwitch casePanels" aria-label={$t("机箱拆装")}>
   {[['closed','合盖'],['open','开侧板'],...(backPanel?[['back','开背板']]:[]),['frame','看主板'],...(radiatorPanel?[['radiator','看冷排']]:[]),...(bracketPanel?[['brackets','看支架']]:[])].map(([id,label])=><button key={id} aria-pressed={!open&&id===panels} onClick={()=>{if(open){lift(false);controller.current?.explode(false)}panelMode(id);if(id==='radiator'){inspect('');selectView('rail')}else if(id==='back'||id==='brackets'){inspect('');selectView(id==='back'?'back':'mount')}else if(view==='rail'||view==='mount'||(panels==='back'||panels==='brackets')&&view==='back'&&id!=='closed')selectView('iso')}}>{$t(label)}</button>)}
  </div>}
  {ruler&&<div role="group" onKeyDown={browseButtons} className="rigSwitch rulerPicker" aria-label={$t("测量对象")}>{measurable.map(k=><button key={k} aria-pressed={ruler===k} onClick={()=>inspect(k)}>{$t(k==='fan'?'风扇':k==='cooler'?(liquid?'冷头':'风冷'):k==='radiator'?(liquid?'冷排':'侧排'):title[k])}</button>)}</div>}
  </div>
  {fail?<div className="rigBlank" role="alert"><AlertTriangle/>{$t(fail)}<button onClick={()=>{error('');lift(false);setPanels('open');guide(true);look('iso');recreate(n=>n+1)}}>{$t("重试预览")}</button></div>:
   !config.board&&!isCase&&!busy?<div className="rigBlank"><Box/><strong>{$t("从主板开始装机")}</strong><button onClick={()=>choose('board')}>{$t("挑选主板")}</button></div>:null}
  <div className="rigTools">
   {onExpand&&<button className="rigExpand" title={$t(wide?'返回选件 (Esc)':'展开试装视图')} aria-pressed={wide} onClick={onExpand}>{wide?<Minimize/>:<Maximize/>}</button>}
   <LensControl value={focal} initial={lensDefaults.assembly} onChange={changeFocal} parallel={!!ruler||['front','rear','back','mount'].includes(view)} perspective={()=>{inspect('');selectView('iso')}}/>
   <button title={$t("放大整机")} onClick={()=>controller.current?.zoom(1.24)}><Plus/></button>
   <button title={$t("缩小整机")} onClick={()=>controller.current?.zoom(1/1.24)}><Minus/></button>
   <button title={$t('定位'+title[active])} disabled={!canFocus} onClick={focus}><Focus/></button>
   <button title={$t("适应窗口")} onClick={()=>selectView(view)}><Scan/></button>
   <button title={$t("还原机位")} onClick={()=>selectView('iso')}><RotateCcw/></button>
  </div>
  <div className="rigNotes">
   <div className="rigActions">
   {onlyFrame&&<button className="rigProbe" title={$t("打开机箱安装选项")} onClick={()=>choose('chassis')}><Box/>{$t(result.fit.case?.powerMount?.label||'机箱支架')}</button>}
   {!onlyFrame&&current&&!!status.display.length&&!ruler&&<button className="rigLightChip" aria-pressed={lights} onClick={openLights} title={$t("控制整机灯效、影棚布光和画质")}>
    <i style={{'--ink-a':studio.from,'--ink-b':studio.mode==='solid'?studio.from:studio.to}} data-muted={!studio.power||!linked||!studio.brightness}/>
    {$t(linked?'神光同步':'影棚灯光')}{linked>0&&<b>{$t(studio.power&&studio.brightness?linked:'关')}</b>}
   </button>}
   {!onlyFrame&&current&&status.motors>0&&!open&&!ruler&&<button className="rigProbe" aria-label={$t(moving?'停止慢转':'风扇慢转')} title={$t(Object.entries(status.drives||{}).map(([role,n])=>title[role]+' × '+n).join(' · '))} aria-pressed={moving} onClick={()=>spin(!moving)}><Fan/><span className="rigActionFull">{$t(moving?'停止慢转':'风扇慢转')} {$t(status.motors)}</span><span className="rigActionShort" aria-hidden="true">{$t(moving?'停转':'慢转')}</span></button>}
   {!onlyFrame&&turn!=null&&!liquid&&result.v.cooler?.mountTurns?.includes(2)&&<button className="rigProbe rigTurn" aria-label={$t(turnText+turnNote+'，切换散热器方向')} title={$t('将散热器切换至'+(turn?'正装':'反装 180°')+turnNote)} onClick={()=>change({...config,coolerTurn:turn?0:2})}>
    <RotateCcw/><span className="rigActionFull">{$t(turnText)}{$t(turnNote)}</span><span className="rigActionShort" aria-hidden="true">{$t(turn?'反装':'正装')}</span>
   </button>}
   {!onlyFrame&&!!zones.size&&!open&&measurable.includes('cooler')&&<button className="rigProbe rigContact" aria-label={$t(contactText+' · '+zones.size+' 个部件')} aria-pressed={ruler==='cooler'} onClick={()=>{if(ruler==='cooler'){inspect('');return}if(panels==='closed')panelMode('open');inspect('cooler')}}>
    <AlertTriangle/><span className="rigActionFull">{$t(contactText+' · '+zones.size+' 个部件')}</span><span className="rigActionShort" aria-hidden="true">{$t(ruler==='cooler'?'收起':'交线 '+zones.size)}</span></button>}
   </div>
   {ruler==='board'&&<span className="pegGauge"><i/>{$t("主板孔")} <i/>{$t("支柱")} {$t(Number.isFinite(result.fit.case?.error)?'· 孔心最大偏差 '+result.fit.case.error+' mm':'')}</span>}
   {!onlyFrame&&result.fit.case?.stack&&<button className="rigProbe" onClick={()=>choose('chassis')}><Ruler/>{$t("侧排试尺 ·")} {$t(result.fit.case.stack.sample.span)}{$t(result.fit.case.stack.hits.length?' · 重叠 '+result.fit.case.stack.hits.length+' 处':'')}</button>}
   {busy?<span role="status" className="rigProgress"><LoaderCircle className="rigLoad"/>{current?<RouteProgress channel={routeProgress} config={config} fallback={$t(progress)}/>: $t(progress)}{!!total&&!!status.waiting.length&&<span className="rigProgressCount">{total-status.waiting.length-status.bad.length} / {$t(total)}</span>}</span>:<>
    {status.error&&<span role="alert" className="rigLimit">{en?'Cable routing failed':'管线计算失败'} <button onClick={()=>controller.current?.retry()}>{$t("重试")}</button></span>}
    {!onlyFrame&&result.fit.otherSlot&&<span className="rigLimit">{$t("仅机械试装 ·")} {$t(result.fit.dimm.length===2
      ?result.fit.dimm.join(' + ')+'，主板推荐 '+result.v.board.two.join(' + ')
      :result.fit.dimm[0]+' 单条，主板手册要求先装 '+result.v.board.one[0])}</span>}
    {!onlyFrame&&!!routes.issues.length&&<button className="rigRouteJump" onClick={openRoutes} title={$t("查看管线详情")}>
      <AlertTriangle/><span>{$t("管线 ·")} {$t(routes.summary)}</span><ChevronRight/>
    </button>}
    {status.limits.length>0&&<span className="rigLimit">{$t(status.limits.join(' · '))} {status.bad.length>0&&<button onClick={()=>controller.current?.retry()}>{$t("重试")}</button>}</span>}
    {!onlyFrame&&!!status.display.length&&<span><Move3D/>{status.display.length} {$t("类实模")}{$t(guides?status.proxies.length?' · 线框为尺寸参考':'':' · 已隐藏尺寸框')}</span>}
    {!onlyFrame&&guides&&status.proxies.length>0&&<small>{$t([...new Set(status.proxies.map(k=>title[k]+(k==='gpu'&&result.rows.gpu?.product?'冷排':'')))].join('、'))}{$t("仅示意占位")}</small>}
   </>}
  </div>
 </section>
}
