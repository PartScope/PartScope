// Optional offline check with a real module-equipped AIO installed.
// Pass a model id to exercise other compatible coolers. PS_COOLER_QA saves PNGs.
import assert from 'node:assert/strict'
import {existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {projectRoot,readInstalled} from '@partscope/store'
import {inventory} from '@partscope/fit/inventory'
import {encode,decode,evaluate,localKey} from '@partscope/fit/selection'
import {plan} from '@partscope/fit/placement'
import {powerLines,routingSpace,waterLines} from '@partscope/fit/routing'
import {solveFlexible} from '@partscope/fit/flex'
import {coolerModuleKey} from '../src/features/atlas/cooler-module.js'
import {atlasBrowser} from './atlas-browser.mjs'
import products from '../src/platform/catalog-node.js'

const id=process.argv[2]||'noctua-nl-lc1-36'
const qa=process.env.PS_COOLER_QA
const path=process.env.PS_COOLER_STATION
const files=new Map()
async function preview(dir){
 const {projectProduct}=await import('../../workshop/tools/ps/product-view.mjs')
 const read=name=>JSON.parse(readFileSync(join(dir,name+'.json')))
 const p=read('product'),rig=read('rig')
 assert.equal(p.id,id)
 const modelUrl='/test.glb'
 files.set(modelUrl,readFileSync(join(dir,p.model)))
 const model={id,components:p.components,dimensions:p.dimensions,skill:{
   defaultHidden:p.views?.defaultHidden,hide:p.views?.hide,category:'cooler',explodeSpace:'world',
 }}
 const r=await projectProduct({dir,p,model,modelUrl,version:'check',
   save:(_,bytes)=>{const url='/test/'+files.size;files.set(url,bytes);return url}})
 return {...r,rig}
}
const cooler=path?await preview(path):products.find(p=>p.id===id)
const meta=cooler.rig.info
const spec=meta.modules
assert.ok(spec?.options?.length,'Install the cooler package with optional modules')
const rotor=meta.rotors.find(r=>r.module&&r.module!==spec.default)
const extra=spec.options.find(o=>o.id===rotor.module)
const stock=spec.options.find(o=>o.id===spec.default)
const example={...cooler.rig.example}
delete example.insert
const choices=[cooler,...products.filter(p=>p.id!==id&&Object.values(example).includes(p.id))]
const index=inventory(choices)
const board=choices.find(p=>p.id===example.board)
const assets={board:JSON.parse(readInstalled(board.viewerUrl)),cpu:{},cooler:{},chassis:{},memory:{},psu:{},gpu:{}}
const motors=meta.rotors.filter(r=>!r.module||r.module===stock.id).length
const validate=(insert,flipRail=example.flipRail)=>{
 const config={...example,insert,flipRail}
 const r=evaluate(index,config),layout=plan(r,assets,config)
 assert.ok(!r.unplaced.has('cooler'))
 assert.equal(r.fit.insert.id,insert||stock.id)
 const wires=powerLines(r,layout,assets,config), accessory=wires.find(w=>w.slot==='cooler/'+extra.id)
 assert.equal(!!accessory,insert===extra.id)
 console.log(id,r.fit.insert.id,'height',r.fit.air,'mm','header',accessory?.header||accessory?.unavailable)
 if(id==='noctua-nl-lc1-36'&&accessory){
   assert.equal(accessory.budget,550)
   assert.equal(accessory.cores,4)
   assert.equal(accessory.amps,.08)
   assert.ok(r.fit.case.coolerZones.some(z=>extra.zones.some(add=>add.id===z.id)))
   if(accessory.header) {
    const space=routingSpace(r,layout,assets)
    const solved=solveFlexible([...waterLines(r,layout,config),...wires],space)
    const required=solved.filter(({report:s})=>s.family==='hose'||s.slot===accessory.slot)
    for(const {report:s} of required)console.log('flipRail',!!flipRail,s.name,s.ok,s.reason,s.length)
    return required.length===3&&required.every(({report:s})=>s.ok)
   }
 }
}
validate()
const connected=validate(extra.id)
if(id==='noctua-nl-lc1-36'){
 const flipped=validate(extra.id,!example.flipRail)
 assert.ok(connected||flipped,'At least one rail orientation should fit both hoses and the extra fan lead')
}
if(process.argv.includes('--fit-only'))process.exit(0)
const text=process.env.PS_COOLER_TEXT
const bilingual=existsSync(join(projectRoot,'packages/i18n/src/index.ts'))
const i18n=bilingual?`import {setModelText} from '@partscope/i18n'
  setModelText(new Map(Object.entries(await fetch('/words.json').then(r=>r.json()))))`:''
files.set('/words.json',text?readFileSync(text):'{}')
files.set('/catalog.json',JSON.stringify(choices))
const source=`
 import React,{useState} from 'react'
 import {createRoot} from 'react-dom/client'
 import {Stage} from './features/atlas/Stage.jsx'
 import Builder from './features/builder/Builder.jsx'
 import './styles.css'
 import './shell/workspace.css'
 ${i18n}
 const products=await fetch('/catalog.json').then(r=>r.json())
 const p=products[0]
 function Demo(){
  const [selected,setSelected]=useState(-1)
  return <Stage p={p} selected={selected} setSelected={setSelected}/>
 }
 localStorage.setItem('partscope.rig.studio.v1',JSON.stringify({quality:'compact'}))
 const route={id:'list',tab:location.hash.split('/').at(-1)}
 createRoot(document.getElementById('root')).render(location.hash.startsWith('#build/')?
  <Builder products={products} route={route} notify={()=>{}}/>:<Demo/>)
`
const {origin,browser,page,errors}=await atlasBrowser(source,files)
page.setDefaultTimeout(30000)
const shot=async name=>{
 if(!qa)return
 mkdirSync(qa,{recursive:true})
 await page.waitForTimeout(450)
 await page.screenshot({path:join(qa,name+'.png')})
}
const read=k=>page.evaluate(key=>localStorage.getItem(key),k)
const key=coolerModuleKey(id)
const select=o=>page.locator('.coolingDock button[data-insert-id="'+o.id+'"]')
const stage=page.locator('.stage')
const current=async o=>{
 await page.locator('.stage[data-ready=true][data-insert-id="'+o.id+'"]').waitFor()
 assert.equal(await select(o).getAttribute('aria-pressed'),'true')
}
const capture=async name=>{
 await page.locator('[title="渲染设置"]').click()
 const download=page.waitForEvent('download')
 await page.locator('.shotButtons button').last().click()
 const photo=await download
 const bytes=readFileSync(await photo.path())
 assert.equal(bytes.subarray(1,4).toString(),'PNG')
 if(qa)writeFileSync(join(qa,name+'.png'),bytes)
 await page.locator('[title="渲染设置"]').click()
 return bytes
}
const builderReady=async(o,n)=>{
 await page.waitForFunction(([id,n])=>{
   const rig=document.querySelector('.rig')?.dataset
   return rig?.ready==='true'&&rig.insert===id&&JSON.parse(rig.drives||'{}').cooler===n
 },[o.id,n],{timeout:90000})
 assert.equal(await page.locator('.rig').getAttribute('data-failed'),'')
}
const evidence={id,example,defaultModule:stock.id,extraModule:extra.id,lengthUnit:'mm',currentUnit:'A',cases:{}}
const report=async(tag)=>{
 const {flipRail}=decode(page.url().split('/').at(-1))
 const data=await page.locator('.rig').evaluate(n=>({
   insert:n.dataset.insert,
   active:JSON.parse(n.dataset.drives).cooler,
   wires:JSON.parse(n.dataset.wires||'[]').filter(w=>w.slot?.startsWith('cooler/')||w.slot?.startsWith('hub/')).map(({slot,device,header,headerAmps,amps,ratedAmps,ampBasis,ok,length,available,reason,note})=>({slot,device,header,headerAmps,amps,ratedAmps,ampBasis,ok,length,available,reason,note})),
   hoses:JSON.parse(n.dataset.hoses||'[]').map(({name,ok,length,available,reason})=>({name,ok,length,available,reason}))
 }))
 evidence.cases[tag]={flipRail:!!flipRail,...data}
 if(qa){
   mkdirSync(qa,{recursive:true})
   writeFileSync(join(qa,'builder-report.json'),JSON.stringify(evidence,null,2)+'\n')
 }
 console.log(tag,'flipRail',!!flipRail,'active',data.active,'hoses',data.hoses.map(w=>w.ok?w.length:w.reason),'wires',data.wires.map(w=>[w.slot,w.header,w.ok?w.length:w.reason]))
 if(id==='noctua-nl-lc1-36'){
   const accessory=data.wires.find(w=>w.slot==='cooler/'+extra.id)
   assert.equal(!!accessory,data.insert===extra.id)
   if(accessory){
     assert.equal(accessory.available,550)
     assert.equal(accessory.amps,.08)
     if(flipRail){
       assert.ok(accessory.ok&&accessory.length<=accessory.available)
       assert.equal(data.hoses.length,2)
       assert.ok(data.hoses.every(h=>h.ok))
     }
   }
 }
 return data
}
try {
 await page.goto(origin+'/?lang=zh-CN')
 await current(stock)
 await shot('default')
 const before=await capture('default-export')
 await page.getByRole('button',{name:'慢转',exact:true}).click()
 assert.ok(!(await stage.getAttribute('data-rotors')).includes(rotor.ids[0]))
 await select(extra).press('Enter')
 await current(extra)
 assert.ok((await stage.getAttribute('data-rotors')).includes(rotor.ids[0]))
 assert.match(await page.locator('.coolingDock small').innerText(),new RegExp(rotor.rpm+' rpm'))
 assert.equal(await read(key),extra.id)
 assert.equal(await read(localKey),null)
 await shot('moving')
 await page.getByRole('button',{name:'停转',exact:true}).click()
 const after=await capture('optional-export')
 assert.ok(!before.equals(after))
 await page.reload()
 await current(extra)
 await page.setViewportSize({width:360,height:680})
 await shot('narrow')
 const clip=await page.locator('.coolingDock').evaluate(n=>n.scrollWidth>n.clientWidth+1)
 assert.equal(clip,false)
 await select(stock).click()
 assert.equal(await read(key),null)
 await page.setViewportSize({width:1470,height:920})
 if(bilingual&&text){
   await page.goto(origin+'/?lang=en')
   await current(stock)
   await select(extra).click()
   assert.doesNotMatch(await page.locator('.coolingDock').textContent(),/[\u3400-\u9fff]/u)
   await shot('english')
 }
 await page.goto(origin+'/?lang=zh-CN&rig=1'+encode(example))
 await builderReady(stock,motors)
 await report('stock')
 await page.locator('[data-component="cooler"]').first().click()
 if(id==='noctua-nl-lc1-36'){
   const turn=async flipped=>{
     await page.getByRole('button',{name:flipped?'调转 180°':'标准方向',exact:true}).first().click()
     await page.waitForTimeout(300)
     await builderReady(stock,motors)
   }
   await turn(!example.flipRail)
   await report('stock/reversed')
   await turn(!!example.flipRail)
 }
 const option=o=>page.locator('.fitOptions button').filter({hasText:o.label}).first()
 await option(extra).click()
 await builderReady(extra,motors+1)
 assert.equal(decode(page.url().split('/').at(-1)).insert,extra.id)
 await page.getByRole('button',{name:'风扇慢转',exact:true}).click()
 await report('optional')
 await shot('builder')
 await page.getByRole('button',{name:'停止慢转',exact:true}).click()
 await page.reload()
 await builderReady(extra,motors+1)
 await page.locator('[data-component="cooler"]').first().click()
 if(id==='noctua-nl-lc1-36'){
   await page.getByRole('button',{name:!example.flipRail?'调转 180°':'标准方向',exact:true}).first().click()
   await page.waitForTimeout(300)
   await builderReady(extra,motors+1)
   await report('optional/reversed')
 }
 await option(stock).click()
 await builderReady(stock,motors)
 assert.deepEqual(errors,[])
 console.log('Atlas, photo, spin, persistence, builder and return to stock passed')
} catch(error) {
 console.error(await page.locator('.stage,.rig').evaluateAll(nodes=>nodes.map(n=>({
   current:n.dataset.insert||n.dataset.insertId,drives:n.dataset.drives,failed:n.dataset.failed
 }))))
 await shot('last')
 throw error
} finally {
 await browser.close()
}
