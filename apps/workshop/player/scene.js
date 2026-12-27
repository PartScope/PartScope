import {aliases,banks,ports,drives,mm} from './routing.js'
export const bores=[[33.02,6.35],[165.1,6.35],[237.49,6.35],[10.16,163.83],[165.1,163.83],[237.49,163.83],[10.16,288.29],[165.1,288.29],[237.49,288.29]]

const lids=['COVER1','COVER2','COVER34','COVER5']
const vrm=['VRM_TOWER','VRM_BEAM','HEATPIPE']
const io=['IO_ARMOR','USB_COOLER']
const usb=['USB_BOARD','IO_KEYS','IO_USB1','IO_USB2','IO_USB3','RTS5420']
const underUsb=['ASM4242','ASM1543','RTS2151','REAR_BTB1','USB_REG','USB_VIDEO_RC','ASM_RC','USB_SWITCH_RC']
const exposed=['SOCKET_CAP',...vrm,...io,...lids,'PCH_SINK','AUDIO_GUARD','WIFI_CAN','IO_SHIELD','REAR_PLATE','REAR_PADS','EZ_TRIM']
const hiddenInside=[...exposed,...usb,'TRAY1','TRAY2','TRAY3','TRAY4','TRAY5']
export function compatible(size){
 return banks.M2.filter(id=>!size||drives[id].sizes.includes(+size))
}
export function hitId(id,index){
 if(!id)return ''
 const k=aliases[id]||id.replace(/_TAILS$/,'')
 if(k==='M2'||k==='PCH')return k
 if(index[k]?.hotspot)return k
 if(/^REAR_S/.test(k))return 'REAR_PLATE'
 if(/^VRM_/.test(k))return 'VRM_L'
 if(/^AM5_/.test(k))return 'AM5'
 if(/^PCH_/.test(k))return 'PCH'
 if(/^COAX/.test(k))return 'WIFI'
 if(/^EZ_ROD/.test(k))return 'EZ_RELEASE'
 return k
}
// Coordinates are relative to the upper-left ATX corner. Explosion travels along the
// fastener axes, then parks lids at the side of the board so all five drives remain readable.
export function sceneFor(state,index,top,compact=false){
 const {part:id,cam,mode,length,clay,amount}=state
 const frame=banks[id]||id
 const narrow=compact?1.075:1.135
 const base={view:cam||'angle',fitY:compact?1.235:1.155,fitX:narrow,clay}
 const rear=Object.keys(index).filter(k=>/^REAR_S\d+$/.test(k))
 const inside=new Set([...hiddenInside,...rear])
 if(id==='ATX'){
  const hole=bores[state.hole-1]
  if(!hole)return {...base,view:'front',hidden:new Set(['COVER2']),fitX:1.13,fitY:1.2}
  return {...base,view:'detail',frame:'@mount',center:mm([...hole,0]),direction:[0,0,1],width:compact?55:79,hidden:new Set(['COVER2'])}
 }
 if(!id&&!['trace','explode','inside'].includes(mode)){
  if(cam==='side')return {...base,fitX:1.108,fitY:1.18}
  return base
 }
 if(mode==='explode')return {...base,view:'explode',amount,fitY:compact?1.3:1.175,fitX:compact?1.06:1.1}
 if(mode==='trace'){
  const selected=id||'AM5'
  if(selected==='RTS5420'||/^IO_USB/.test(selected))usb.forEach(k=>inside.delete(k))
  const lit=new Set(banks[selected]||[selected])
  if(drives[selected]||selected==='M2')for(const k of banks.M2)inside.delete('TRAY'+k.at(-1))
  return {...base,view:'inside',direction:[.01,-.065,1],hidden:inside,lit,fitX:1.1,fitY:compact?1.27:1.17}
 }
 if(mode==='inside'&&!id)return {...base,view:cam==='angle'?'inside':cam,hidden:inside}
 if(id==='M2'){
  const offset={}
  // Reserve a separate, parallel rack for all four detached heat sinks.
  offset.COVER1=[70,-16,15]
  offset.COVER2=[252,-10,15]
  offset.COVER34=[251,-9,15]
  offset.COVER5=[250,-8,15]
  return {...base,view:'front',direction:[-.05,-.12,1],frame:['PCB',...lids],offset,fitX:compact?1.055:1.133,fitY:compact?1.28:1.195,hidden:new Set(['PCH_SINK']),lit:new Set(compatible(length))}
 }
 if(id==='PCH')return {...base,view:'detail',frame,hidden:new Set(['COVER34','COVER5','PCH_SINK','EZ_TRIM']),direction:[.21,-.38,1],lit:new Set(frame),fitX:1.98,fitY:1.63}
 if(id==='DDR5')return {...base,view:'detail',frame,hidden:new Set(['COVER1']),direction:[.87,-.35,1],tilt:.28,lit:new Set(frame),fitX:1.38,fitY:1.26}
 if(id==='PCIE')return {...base,view:'detail',frame,hidden:new Set(lids),direction:[-.1,-.41,1],lit:new Set(frame),fitX:1.34,fitY:1.53}
 if(id==='USB4')return {...base,view:'detail',frame:['USB_C1','USB_C2'],target:'USB_C1',hidden:new Set(),lit:new Set(['USB_C1','USB_C2']),fitX:1.87,fitY:3.15,direction:[-1,.1,.15]}
 if(id==='IO_SHIELD')return {...base,view:'side',target:id,lit:new Set(),fitX:1.087,fitY:1.27}
 if(id==='REAR_PLATE'||id==='PCB')return {...base,view:id==='PCB'?'front':'back',hidden:id==='PCB'?inside:undefined}
 const part=index[id]
 if(!part)return base
 const isBack=part.side==='back'
 const plan={...base,view:'detail',target:id,frame,fitX:1.69,fitY:1.82,hidden:new Set(),lit:new Set()}
 const hide=(...sets)=>sets.flat().forEach(k=>{if(k!==id)plan.hidden.add(k)})
 if(ports.includes(id))return {...plan,direction:[-1,-.08,.12],fitX:1.92,fitY:1.92}
 if(isBack){
  if(!id.startsWith('REAR_S'))hide('REAR_PLATE','REAR_PADS',rear)
  return {...plan,direction:[.16,-.3,-1],fitY:1.85,fitX:1.95}
 }
 if(id==='AM5'||id==='LOAD_PLATE'){
  hide('SOCKET_CAP')
  return {...plan,fitY:1.6,fitX:1.67,direction:[-.18,-.32,1]}
 }
 if(id==='AUDIO_GUARD')return {...plan,direction:[-1,-.27,.76],tilt:-.115,fitY:1.28,fitX:1.24,center:mm([25.3,217,8.1])}
 if(id==='AUDIO_CAPS')return {...plan,frame:'@audio',direction:[-1,.24,.254],up:[0,0,1],center:mm([5,226,5]),width:compact?54:70}
 if(id==='WIFI'||id==='M2_WIFI1'||id==='COAX'){
  hide('IO_ARMOR','VRM_TOWER','WIFI_CAN','IO_AUDIO','AUDIO_GUARD','COVER2','USB_COOLER','IO_SHIELD','HEATPIPE')
  if(id==='M2_WIFI1')hide('COAX','WIFI')
  return {...plan,direction:id==='M2_WIFI1'?[.4,-.6,1]:[.39,-1,.32],up:[0,0,1],fitY:id==='M2_WIFI1'?1.95:1.54,fitX:1.61}
 }
 if(id==='WIFI_CAN')hide('IO_ARMOR','IO_AUDIO','VRM_TOWER','AUDIO_GUARD')
 if(id==='PCH1'||id==='PCH2'){
  hide('COVER34','PCH_SINK','COVER5','EZ_TRIM')
  return {...plan,fitY:2,fitX:2.15}
 }
 if(drives[id]||id.startsWith('TRAY')){
  const sid=id.startsWith('TRAY')?'M2_'+id.at(-1):id, drive=drives[sid]
  hide(lids,'EZ_TRIM','PCH_SINK')
  const horizontal=sid!=='M2_1'
  return {...plan,frame:[sid,'TRAY'+sid.at(-1)],direction:horizontal?[.025,-.21,1]:[.33,-.09,1],fitX:1.35,fitY:horizontal?2.23:1.4,lit:new Set([sid])}
 }
 if(/^PCI_E/.test(id)){
  hide(lids,'EZ_TRIM')
  return {...plan,fitX:1.35,fitY:2.42,direction:[-.2,-.72,1]}
 }
 if(/^DIMM/.test(id)){
  hide('COVER1')
  return {...plan,fitX:1.68,fitY:1.28,direction:[1.2,-.48,1],tilt:.52}
 }
 if(/^(VRM_[LT]|PWM|RT3672|VRM_CAPS|VRM_AUX|VIN_CAP|VRM_DDR|VRM_E)$/.test(id))hide(...vrm,...io,'COVER1','USB_BOARD')
 if(underUsb.includes(id))hide(...vrm,...io,...usb,'IO_SHIELD')
 if(['RTS5420','USB_BOARD','VRM_TOWER','HEATPIPE','USB_COOLER'].includes(id))hide('IO_ARMOR')
 if(id==='USB_COOLER')hide(usb)
 if(['HEATPIPE'].includes(id))hide(...vrm)
 if(/^(RTS5420|USB_BOARD)$/.test(id))plan.direction=[.07,-.12,1]
 if(id==='PCH_SINK')hide('COVER34','COVER5')
 if(id==='EZ_RELEASE'||id==='EZ_ROD')hide('EZ_TRIM','COVER34','COVER1')
 if(id==='BIOS')hide('COVER2','TRAY2')
 if(part.kind==='ic'||part.kind==='passive'||part.kind==='contact'){
  hide('AUDIO_GUARD',lids,'EZ_TRIM','IO_ARMOR','PCH_SINK')
  if(!['WIFI'].includes(id))hide('WIFI_CAN')
  if(part.kind==='ic'&&id!=='RTS5420'&&!/^VRM/.test(id))hide('TRAY1','TRAY2','TRAY3','TRAY4','TRAY5')
  plan.direction=[.1,-.21,1];plan.fitY=2.4;plan.fitX=2.25
 }
 if(id==='RTL8126'||id==='ALC4080'||id==='GL9950')plan.direction=[.3,-.18,1]
 if(id==='SATA_P34'||id==='JUSBC1'||/^JUSB[12]$/.test(id))return {...plan,direction:[1,-.22,.34],up:[0,0,1]}
 if(id==='BAT1'||id==='BIOS_SW1'||id==='LED_SW1')hide('COVER5')
 if(id==='ATX_PWR1')plan.fitX=1.48
 return plan
}
