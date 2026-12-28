import {readFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {inspectPCB} from './ps/pcb-clearance.mjs'
import {readJSON} from './ps/common.mjs'
if(!process.argv[2])throw Error('Usage: node tools/ps-pcb.mjs products/<station>/product.json')
const file=resolve(process.argv[2]),dir=dirname(file),p=readJSON(file)
const result=await inspectPCB(dir,p,readFileSync(resolve(dir,p.model)))
console.log(JSON.stringify(result??{required:false},null,2))
if(result&&!result.ok)process.exitCode=1
