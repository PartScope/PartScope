// End-to-end test for the integrated, local PartScope server, including the SVG image.
import {chromium} from 'playwright-core'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const root=process.env.PS_URL||'http://127.0.0.1:5230/',out=resolve(process.env.PS_LENS_QA||'../qa/lenses')
mkdirSync(out,{recursive:true})
const get=async p=>{const r=await fetch(new URL(p,root));assert.ok(r.ok,p);return r.json()}
const products=[]
for(const p of JSON.parse(readFileSync(new URL('../src/releases/scripted.json',import.meta.url)))) {
 const d=(p.assembly||p.optics)?.dies
 if(d?.length)products.push({id:p.id,study:(await get(p.viewerUrl)).study})
}
for(const source of ['factory','optics']){
 for(const p of await get('/api/'+source)){
  if(p.dies?.length)products.push({id:p.product||p.id,study:await get('/api/'+source+'/'+p.id+'?rev='+p.rev)})
 }
}
const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--use-angle=d3d11']})
const report={products:[],layers:0,dies:0,sources:0,tiles:0,errors:[]}
try{
 for(const {id,study} of products){
  if(process.argv[2]&&!id.match(new RegExp(process.argv[2])))continue
  const page=await browser.newPage({viewport:{width:1440,height:880},reducedMotion:'reduce'})
  const observed=new Set(),entries=[]
  page.setDefaultTimeout(6800)
  page.on('pageerror',e=>report.errors.push([id,'pageerror',e.message.slice(0,162)]))
  const q=page.locator('.dieScope[open]')
  let current=''
  try{
   const dies=study.microscopy
   await page.goto(root+'#'+id+'/die/'+dies[0].id,{waitUntil:'domcontentloaded'})
   await q.locator('.opticalPlate').waitFor()
   if(dies.length>1)assert.equal(await q.locator('.lensChoose option').count(),dies.length)
   for(const [i,die] of dies.entries()){
    current=die.name
    if(i!==0)await q.locator('.lensChoose').selectOption(die.id)
    await q.locator('.dieName h1').filter({hasText:die.name}).waitFor()
    report.dies++
    assert.equal(await q.locator('.microLayers button').count(),die.layers.length)
    for(const [j,layer] of die.layers.entries()){
     current=die.name+' '+layer.name
     const tab=q.locator('.microLayers button').nth(j)
     if(await tab.getAttribute('aria-pressed')!=='true')await tab.click()
     const src=study.sources.find(s=>s.id===layer.source)
     await q.locator('.opticalPlate [role=status]').waitFor({state:'detached'})
     assert.equal(await q.locator('[role=alert]').count(),0,current)
     const photo=q.locator('.opticalPlate image').first()
     const href=await photo.getAttribute('href')
     assert.equal(await q.locator('.opticalPlate polygon').count(),layer.regions.length)
     assert.ok(href&&!href.startsWith('http'),href)
     assert.ok(Number(await photo.getAttribute('width'))===src.width)
     assert.ok(Number(await photo.getAttribute('height'))===src.height)
     if(!observed.has(href)){
      // Decode an independent copy from this origin, sample the actual crop (not its overlay).
      const info=await page.evaluate(async([url,crop,W,H])=>{
       const im=new Image();im.src=url;await im.decode()
       const w=im.naturalWidth,h=im.naturalHeight,c=document.createElement('canvas');c.width=c.height=56
       const g=c.getContext('2d',{willReadFrequently:true}),[x,y,cw,ch]=crop
       g.drawImage(im,w*x/W,h*y/H,w*cw/W,h*ch/H,0,0,56,56)
       const a=g.getImageData(0,0,56,56).data
       let l=255,t=0,ink=0
       for(let i=0;i<a.length;i+=4)if(a[i+3]>10){const k=(a[i]+a[i+1]+a[i+2])/3;l=Math.min(l,k);t=Math.max(t,k);ink++}
       return {width:w,height:h,ratio:Math.abs(w*H/h/W-1),range:Math.round(t-l),ink}
      },[href,layer.crop,src.width,src.height])
      entries.push({die:die.id,layer:layer.id,name:layer.name,source:layer.source,...info})
      if(info.ratio>.005||info.ink<90||info.range<5)report.errors.push([id,current,info])
      observed.add(href);report.sources++
      if(!process.env.PS_LENS_FAST)await q.screenshot({path:resolve(out,id+'-'+observed.size+'.jpg'),type:'jpeg',quality:85})
      await q.locator('[aria-label="放大显微图"]').click()
      assert.equal(await q.locator('.scopeTools output').textContent(),'140%')
      if(src.detail){
       await q.locator('image[href^="blob:"]').waitFor({timeout:22000})
       report.tiles++
      }
      await q.locator('[aria-label="查看整张照片"]').click()
     }
     report.layers++
    }
   }
   await q.locator('.returnLens').click()
   await q.waitFor({state:'hidden'})
   await page.locator('button.quickLens').waitFor({state:'visible'})
   console.log('OK',id,dies.length,observed.size)
  }catch(e){
   console.error('FAIL',id,current,e.message.slice(0,191))
   report.errors.push([id,current,e.message.slice(0,240)])
   await page.screenshot({path:resolve(out,id+'-failure.png')}).catch(()=>{})
  }finally{report.products.push({id,entries});await page.close()}
 }
}finally{
 await browser.close()
 writeFileSync(resolve(out,'lens-results.json'),JSON.stringify(report,null,2))
 console.log({...report,products:report.products.length})
 if(report.errors.length)process.exitCode=1
}
