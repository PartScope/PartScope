import {z} from 'zod'
import {need} from '../../util.mjs'
import {chassis,housingRequests} from './chassis.mjs'
import {connector} from './connectors.mjs'
export {standards} from './standards.mjs'
export {enterpriseGauge} from './gauge.mjs'
export const enterpriseGauges=['sff-ta-1002-1c','sff-8639','sata-22']
export const enterpriseDesigns=[...enterpriseGauges,'ssd-chassis']
export const enterpriseRequest=z.discriminatedUnion('profile',housingRequests)
export async function enterpriseSolid({ctx,f,p,lib}){
 if(p.design==='ssd-chassis')return chassis({ctx,f,p,lib})
 need(!p.artwork,'设备接口及机械外形不能使用整板投影')
 if(enterpriseGauges.includes(p.design))return connector({ctx,f,p})
 need(false,'尚未登记的机身规格',422,'UNVERIFIED_PROFILE')
}

