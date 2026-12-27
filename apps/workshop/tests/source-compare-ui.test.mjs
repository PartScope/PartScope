import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {sha} from '../engine/util.mjs'
import {design} from '../engine/project.mjs'
import {compareIndex,externalURL,resolveCompare} from '../ui/SourceCompareData.js'
import {preview} from './annotation-ui-runner.mjs'

async function fixture(){
 const doc=design({id:'ui-compare',category:'board',identity:{name:'拟制样板',manufacturer:'PartScope Lab',sku:'UI-02',width:100,height:60,depth:6}})
 const media=new Map(),items=[],at='2026-12-24T14:01:05.000Z'
 for(const i of [0,1,2]){
  const bytes=await sharp({create:{width:720,height:480,channels:3,background:['#2d3844','#234043','#3a414e'][i]}}).png().toBuffer()
  const hash=sha(bytes)
  media.set(hash,bytes)
  if(!i){
   doc.sources.push({id:'s-test',hash,display:hash,label:'正式归档图',format:'image',width:720,height:480,
    view:'front',role:'photo',owner:'maker',size:bytes.length,at,terms:'本地核对',kind:'png'})
  }else{
   const n=i===1?63:61
   items.push({hash,title:'对照样板图集',page:'https://example.org/review/',url:'https://example.org/view-'+n+'.jpg',
    finding:i===1?'图63，挡板装上正视。': '图61，独立挡板放在旁边。',
    limit:'仅供观察。未核实同一批次。',goal:'Internal collection prompt',at,size:[720,480]})
  }
 }
 return {doc,items,data:{rev:1},image:s=>media.get(s.hash),supplement:u=>{
  const item=u.searchParams.get('item')
  return item?{body:media.get(item),mime:'image/png'}:{body:{id:doc.id,items}}
 }}
}
const btn=(page,name)=>page.getByRole('button',{name,exact:true})
test('comparison photos are indexed independently, captioned from image evidence and never carry work instructions',async()=>{
 const {doc,items}=await fixture()
 const index=compareIndex(doc.id,{id:doc.id,items:[...items,items[0],{hash:'../fake'}]})
 assert.equal(index.items.length,2)
 assert.equal(resolveCompare(index,'compare').caption,'图 63 · 挡板装配')
 assert.equal(resolveCompare(index,'compare~'+items[1].hash).caption,'图 61 · 挡板分离')
 assert.equal(resolveCompare(index,'compare~missing'),undefined)
 assert.equal(index.items[0].goal,undefined)
 assert.equal(compareIndex(doc.id,{id:'another',items}).items.length,0)
 for(const bad of ['file:///local','javascript:alert(1)','data:image/png;base64,xxx','ftp://example.org/test.jpg','https://user@example.org/test.png']){
  assert.equal(externalURL(bad),'')
 }
 assert.equal(doc.sources.length,1)
})
test('a deep link opens only local evidence, compares a second private photo and preserves the approved archive', {timeout:60000},async()=>{
 const source=await fixture(),{items,doc}=source
 const first='sources/compare~'+items[1].hash
 const before=JSON.stringify(doc)
 await preview({...source,route:first,visit:async(page,state)=>{
  const pane=(key='A')=>page.locator('.cmpPanel[data-side='+key+']')
  await pane().locator('canvas').waitFor()
  assert.equal(await btn(page,'补充参考 2').getAttribute('aria-pressed'),'true')
  assert.equal(await btn(page,'已归档 1').count(),1)
  assert.equal(await btn(page,'线索与采集 0').count(),1)
  assert.equal(await btn(page,'导入资料').count(),0)
  assert.equal(await btn(page,'标定此图').count(),0)
  assert.doesNotMatch(await page.locator('body').textContent(),/Internal collection prompt/)
  assert.equal(await page.getByRole('link',{name:'阅读原评测'}).getAttribute('href'),items[1].page)
  assert.equal(await page.locator('.cmpTools select').inputValue(),items[1].hash)
  await btn(page,'上一张补充参考').click()
  await page.waitForURL('**/sources/compare~'+items[0].hash)
  await btn(page,'并排对照').click()
  await pane('B').locator('canvas').waitFor()
  assert.equal(await page.locator('.cmpPartner select').inputValue(),items[1].hash)
  await btn(pane(),'放大').click()
  await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))))
  assert.ok(parseFloat(await pane().locator('.planeNav span').textContent())>1)
  assert.equal(parseFloat(await pane('B').locator('.planeNav span').textContent()),1)
  await btn(page,'交换参考').click()
  await page.waitForURL('**/sources/compare~'+items[1].hash)
  await page.locator('.cmpPartner select').selectOption('s-s-test')
  await page.locator('[data-side=B][data-reference=false] canvas').waitFor()
  for(const width of [780,390,320]){
   await page.setViewportSize({width,height:760})
   await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))))
   for(const selector of ['.cmpDesk','.sourceNav','.cmpTools','.cmpPartner','.cmpGallery']){
    const overflow=await page.locator(selector).evaluate(e=>e.scrollWidth-e.clientWidth)
    assert.ok(overflow<=1,selector+' overflow at '+width)
   }
  }
  await btn(page,'对照图 B').click()
  await pane('B').locator('canvas').waitFor()
  await btn(page,'参考图 A').click()
  await pane().locator('canvas').waitFor()
  await btn(page,'查看适用范围').click()
  await page.locator('.cmpMeta').waitFor()
  assert.match(await page.locator('.cmpMeta').textContent(),/未核实同一批次/)
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:1440,height:900})
  await btn(page,'已归档 1').click()
  await page.locator('.sourceDisplay canvas').waitFor()
  await btn(page,'补充参考 2').click()
  await page.locator('.cmpGallery canvas').first().waitFor()
  assert.equal(JSON.stringify(doc),before)
  assert.deepEqual(state.errors,[])
  assert.deepEqual(state.refused,[])
 }})
})
test('no secondary sources leaves the two existing tabs unchanged', {timeout:60000},async()=>{
 const source=await fixture()
 source.items.length=0
 await preview({...source,route:'sources/compare',visit:async(page,state)=>{
  await page.locator('.sourceDisplay canvas').waitFor()
  assert.equal(await page.getByRole('button',{name:/补充参考/}).count(),0)
  assert.equal(await btn(page,'已归档 1').count(),1)
  assert.deepEqual(state.errors,[])
  assert.deepEqual(state.refused,[])
 }})
})
