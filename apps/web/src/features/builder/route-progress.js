// SPDX-License-Identifier: AGPL-3.0-only
import {useSyncExternalStore} from 'react'
import {getLocale} from '@partscope/i18n'

// Progress belongs to one live builder, never to a saved configuration or
// a completed scene report. Only the mounted status text subscribes.
export function createRouteProgress(){
 const listeners=new Set()
 let owner,last
 return {
  publish(config,progress){owner=config;last=progress;for(const fn of listeners)fn()},
  read(config){return owner===config?last:null},
  subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
 }
}

const phases={
 prepare:['定位接口','Locating connectors'],
 route:['计算走线','Routing cables'],
 dress:['整理线束','Bundling wires'],
 repair:['调整干涉','Resolving collisions'],
 verify:['检查净空','Checking clearance']
}
export function progressText(event,en,details=false){
 if(!event||!Object.hasOwn(phases,event.phase))return ''
 const {phase,done,total,unavailable,missingPorts:ports,missingDrives:drives}=event
 const count=phase==='route'&&Number.isSafeInteger(total)&&total>0&&Number.isSafeInteger(done)&&done>=0&&done<=total?' '+done+' / '+total:''
 const parts=[phases[phase][en?1:0]+count]
 if(ports>0)parts.push(en?ports+' GPU '+(ports===1?'lead':'leads')+' without a PSU port':ports+' 条显卡线缺供电口')
 if(drives>0)parts.push(en?drives+' drive '+(drives===1?'path':'paths')+' excluded'+(details?' (connector or adapter geometry missing)':''):
  drives+' 块盘未计走线'+(details?'（缺少接头或转接线尺寸）':''))
 if(unavailable>0&&!ports&&!drives)parts.push(en?unavailable+' unresolved':unavailable+' 项缺少接线条件')
 return parts.join(' · ')
}

const empty=createRouteProgress()
export function RouteProgress({channel=empty,config,fallback,details}){
 const read=()=>channel.read(config)
 const event=useSyncExternalStore(channel.subscribe,read,read)
 return progressText(event,getLocale()==='en',details)||fallback
}
