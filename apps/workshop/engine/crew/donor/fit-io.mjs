import fs from 'node:fs'
import {join,relative} from 'node:path'
import {need} from '../../util.mjs'
export const address=(g,kind)=>'crew/fit/1/'+g.proof+'/'+kind
export function loadStatic(site,filename,max=3*1024**2){
 const path=join(site,filename)
 need(!relative(site,path).startsWith('..')&&fs.existsSync(path)&&fs.realpathSync(path)===path&&
  fs.lstatSync(path).isFile()&&fs.statSync(path).size<=max,'缺少合规的静态交付件 '+filename)
 return fs.readFileSync(path)
}
export const loadJSON=(site,key)=>JSON.parse(loadStatic(site,key).toString().replace(/^\uFEFF/,''))
