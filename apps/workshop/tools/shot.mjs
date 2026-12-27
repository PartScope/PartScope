import {chromium} from 'playwright-core'
import {boot} from '../server.mjs'
import {mkdirSync} from 'node:fs'
const s=await boot({port:0,dir:'../../storage/workshop',verbose:true,loadExamples:false})
const b=await chromium.launch({channel:'chrome',args:['--enable-gpu','--use-angle=d3d11','--force_high_performance_gpu']})
const p=await b.newPage({viewport:{width:+process.argv[3]||1520,height:+process.argv[4]||900},reducedMotion:'reduce'})
p.on('pageerror',e=>console.log('PAGE',e.message.slice(0,400)))
p.on('response',r=>{if(r.status()>=400)console.log('RESP',r.status(),r.url().slice(0,150))})
p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.type(),m.text().slice(0,300))})
mkdirSync('../qa',{recursive:true})
try{
 for(const hash of process.argv[2].split(',')){
  await p.goto(s.url+'/#'+hash)
  await p.waitForTimeout(/model|review/.test(hash)?3700:720)
  await p.screenshot({path:'../qa/'+hash.replace(/[^a-z0-9_.-]/gi,'-')+'-'+p.viewportSize().width+'.png'})
 }
}finally{await b.close();await s.close()}
