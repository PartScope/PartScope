import {Library} from '../engine/library.mjs'
import {need} from '../engine/util.mjs'
import {mergeBranch} from '../engine/production/branch.mjs'
import {existsSync}from'node:fs'
import {join}from'node:path'
const args=process.argv.slice(2),[from,to,...ids]=args.filter(s=>!s.startsWith('--'))
need((ids.length||args.includes('--standards'))&&[from,to].every(q=>existsSync(join(q,'workshop.sqlite'))),'node tools/merge-branch.mjs <from> <to> project... [--standards] [--no-preview]')
const a=new Library(from),b=new Library(to)
try{console.log(JSON.stringify(mergeBranch(a,b,ids,{preview:!args.includes('--no-preview'),includeStandards:args.includes('--standards')})))}finally{a.close();b.close()}
