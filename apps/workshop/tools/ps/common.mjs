import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,dirname} from 'node:path'
import {parseArgs} from 'node:util'
import {Library} from '../../engine/library.mjs'
export const root=fileURLToPath(new URL('../../',import.meta.url))
import {workshopRoot} from '@partscope/store'
export const libraryPath=workshopRoot
export const library=()=>{const base=libraryPath();if(!fs.existsSync(resolve(base,'workshop.sqlite')))throw Error('未找到工坊数据库 '+base);return new Library(base)}
export const readJSON=path=>JSON.parse(fs.readFileSync(path,'utf8').replace(/^\ufeff/,''))
export const slots=()=>fs.existsSync(resolve(root,'products/slots.json'))?readJSON(resolve(root,'products/slots.json')):[]
export function getSlot(key){
 const row=slots().find(s=>[s.id,s.dir,s.job,String(s.slot)].includes(String(key)))
 if(!row)throw Error('无此固定工位 '+key)
 return {...row,path:resolve(root,'products',row.dir)}
}
export const save=(path,data)=>{fs.mkdirSync(dirname(resolve(path)),{recursive:true});fs.writeFileSync(path,data);return path}
export const writeJSON=(path,v)=>save(path,JSON.stringify(v,null,2)+'\n')
export const output=v=>console.log(JSON.stringify(v,null,2))
export function args(strings='',flags=''){
 const options={}
 for(const [names,type] of [[strings,'string'],[flags+' help','boolean']])for(const k of names.split(/\s+/).filter(Boolean))options[k]={type}
 const {positionals,values}=parseArgs({options,allowPositionals:true})
 return [positionals,values]
}
export function run(f){return Promise.resolve().then(f).catch(e=>{console.error(process.env.PS_DEBUG?e.stack:e.message);process.exitCode=1})}
