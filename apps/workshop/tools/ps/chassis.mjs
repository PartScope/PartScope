// Read the work order locally. Installed packages use exactly the same
// mechanical checks, including every alternative layout and its owner IDs.
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {inspectChassis} from '@partscope/contract/chassis'
import {readJSON} from './common.mjs'
export {inspectChassis}

export function chassisFor(dir,p){
 const path=join(dir,'chassis.json')
 if(!existsSync(path))return {issues:['尚无机箱安装基准。保留外观预览，暂不在装机台自动放置。']}
 try{return inspectChassis(readJSON(path),p)}
 catch(e){return {issues:['机箱基准尚不可读 · '+e.message]}}
}
