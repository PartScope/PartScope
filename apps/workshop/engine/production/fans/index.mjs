import {z} from 'zod'
import {need} from '../../util.mjs'
export const fansDesigns=['fan-frame','fan-impeller','fan-brace','fan-cushion','fan-hub','fan-center-mirror','fan-frame-strips','fan-side-mirrors','fan-speed-switch','fan-key-top','fan-key-bottom']
export const fansGauges=['fan-mechanical']
export const fansRequest=z.object({
 product:z.enum(['fan','p12-max','p12-max-dbb','sw4-pro','t30','sl-inf']),
 part:z.enum(['frame','impeller','brace','cushion','hub','center-mirror','frame-strips','side-mirrors','speed-switch','key-top','key-bottom'])
}).strict()
import {catalog,fromRequest} from './catalog.mjs'
import {buildFan as legacyBuild} from './assembly.mjs'
import {buildSW} from './sw.mjs'
import {buildSL,buildSLFrameV1} from './sl.mjs'
import {slLegacyFrame} from './sl-catalog.mjs'
export {opticalLayout} from './sl-catalog.mjs'
import {validateFan} from './gauge.mjs'
export {fanKits} from './catalog.mjs'
export {fansGauge,validateFan} from './gauge.mjs'
export const buildFan=(shape,role)=>shape==='infinity'?buildSL(role):shape==='wings'?buildSW(role):legacyBuild(shape,role)
export const standards=catalog.map(e=>({...e,
 make:e===slLegacyFrame?buildSLFrameV1:()=>buildFan(e.shape,e.role),
 validate:bytes=>validateFan(bytes,e)
}))
export async function fansSolid({f,p}){
 const current=fromRequest(p.fans)
 const legacy=current.shape==='infinity'&&current.role==='frame'&&f.footprint===slLegacyFrame.footprint
 const e=legacy?slLegacyFrame:current
 need(f.scope==='common'&&f.pins==null&&f.pitch==null&&f.footprint===e.footprint&&p.design==='fan-'+e.role,
  '纯机械风扇公共件封装、工艺或针脚声明错误',422,'GAUGE')
 return legacy?buildSLFrameV1():buildFan(e.shape,e.role)
}
