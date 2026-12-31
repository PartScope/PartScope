// Optional integration test with installed reference models. No network or listening port.
// PS_BAY_QA captures screenshots. PS_BAY_MODEL_TEXT is the card's optional locale dictionary.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectRoot } from '@partscope/store'
import { atlasBrowser } from './atlas-browser.mjs'
import { localKey } from '@partscope/fit/selection'
import { bayStorageKey, bayCatalog } from '../src/features/atlas/bay-picker.js'
import products from '../src/platform/catalog-node.ts'

const id = 'adt-r27c-bk3'
const d7 = 'solidigm-d7-ps1010-e1s'
const cm9 = 'kioxia-cm9-r-e3s'
const card = products.find((p) => p.id === id)
const catalog = bayCatalog(card, products)
assert.equal(catalog?.seats.length, 1, 'Install the reference card and drives before running this test')
const [slot] = catalog.seats
assert.equal(slot.key, 'cn1')
const cases = slot.compatible.map((r) => r.id)
assert.ok(cases.includes(d7) && cases.includes(cm9))
const qa = process.env.PS_BAY_QA
const bilingual = existsSync(join(projectRoot, 'packages/i18n/src/index.ts'))
const text = process.env.PS_BAY_MODEL_TEXT
const i18n = bilingual
  ? `import { setModelText } from '@partscope/i18n'
     setModelText(new Map(Object.entries(await fetch('/model-text.json').then(r=>r.json()))))`
  : ''
const source = `
import React,{useState} from 'react'
import { createRoot } from 'react-dom/client'
import { Stage } from './features/atlas/Stage.jsx'
import { ProductInfo } from './features/atlas/ProductInfo.jsx'
import { useBayPicker } from './features/atlas/BayPicker.jsx'
import { readModel } from '@partscope/renderer/assembly/models'
import { trayDrives } from '@partscope/renderer/studio/tray-drives'
import { Box3, Vector3 } from 'three'
import './styles.css'
import './features/atlas/atlas.css'
import './shell/shell.css'
import './shell/workspace.css'
${i18n}
const products = await fetch('/catalog.json').then(r => r.json())
const p = products[0]
function Demo(){
 const [selected,setSelected] = useState(-1)
 const [tab,setTab] = useState(0)
 const bayPicker = useBayPicker(p, products)
 const common = {p, selected, setSelected, bayPicker}
 window.picker=bayPicker
 return <section className="workspace" style={{height:'100vh'}}>
   <Stage {...common}/>
   <ProductInfo {...common} products={products} tab={tab} setTab={setTab} partQuery=""/>
 </section>
}
createRoot(document.getElementById('root')).render(<Demo/>)

// Load the exported GLB at its authored scale, attach via the same streaming
// path as the stage and measure actual meshes in world millimetres.
window.measure = async () => {
 const [u] = window.picker.units
 const host = await readModel(p, new AbortController().signal, () => {})
 host.group.scale.setScalar(1)
 host.group.updateMatrixWorld(true)
 const component = id => host.group.getObjectByProperty('name', id) ||
    (()=>{let found;host.group.traverse(n=>{if(n.userData.partscopeId===id)found=n});return found})()
 const lid = new Box3().setFromObject(component('lid'),true)
 const node = component(u.key)
 const items = new Map([[u.key, {node,base:node.getWorldPosition(new Vector3())}]])
 const meshes=[]
 let mounted
 const ready = new Promise((resolve,reject)=>{
   mounted = trayDrives({base:location.href,items,meshes,owners:new WeakMap(),draw:()=>{},
       changed:s=>{ if(s.failed.length)reject(Error('attach failed'));if(s.ready.length)resolve() }})
   mounted.reconcile([{key:u.key,src:u.row.id,info:u.row.info,product:u.row.product,seat:u.tray}])
 })
 try {
   await ready
   host.group.updateMatrixWorld(true)
   const drive=meshes[0].trayInstance.holder
   const box=new Box3().setFromObject(drive,true)
   const center=drive.getWorldPosition(new Vector3()).multiplyScalar(1000).toArray()
   const datum=new Vector3(...u.row.info.dock.at).multiplyScalar(0.001)
     .applyMatrix4(drive.children[0].matrixWorld).multiplyScalar(1000).toArray()
   return {center,datum,min:box.min.multiplyScalar(1000).toArray(),max:box.max.multiplyScalar(1000).toArray(),
    clearance:lid.min.z*1000-box.max.z}
 } finally {
   mounted.close()
   host.dispose()
 }
}
`
const files = new Map([
  ['/model-text.json', text ? readFileSync(text) : '{}'],
  ['/catalog.json', JSON.stringify([card, ...products.filter((p) => p.type === 4)])],
])
let intercept
const {origin,browser,page,errors}=await atlasBrowser(source, files, (name,route)=>intercept?.(name,route))
const stage = page.locator('.stage')
const panel = page.locator('.bayPicker')
const disk = (id) => page.locator('[data-bay-drive="' + id + '"]')
const ready = (id) => page.locator('.stage[data-bay-drives="' + id + '"][data-ready=true]').waitFor()
const shot = async (name) => {
  if (qa) {
    mkdirSync(qa, { recursive: true })
    await page.screenshot({ path: join(qa, name + '.png') })
  }
}
const value = (key) => page.evaluate((k) => localStorage.getItem(k), key)
const stored = () => value(bayStorageKey(id))
try {
  // The inspector is interactive before the stage finishes fetching its metadata.
  let resume
  const hold = new Promise((resolve) => {
    resume = resolve
  })
  intercept = async (name) => {
    if ('.' + name === card.viewerUrl) await hold
  }
  await page.goto(origin + '/?lang=zh-CN')
  await panel.locator('.bayOverview').click()
  intercept = null
  resume()
  await ready('')
  await page.locator('.stage[data-view=trays]').waitFor()
  await page.evaluate((k) => localStorage.setItem(k, 'protected'), localKey)
  assert.equal(await panel.locator('[data-bay-tray]').count(), 1)
  assert.equal(await panel.locator('.bayFill').count(), 0)
  await panel.locator('[data-bay-tray]').press('Enter')
  await page.locator('.stage[data-selected=cn1]').waitFor()
  for (const id of cases) {
    await disk(id).click()
    await ready(id)
    assert.equal(await stage.getAttribute('data-view'), 'trays')
    const displaced = (await stage.getAttribute('data-bay-displaced')).split(' ')
    assert.ok(displaced.includes(id === cm9 ? 'e1-pillars' : 'e3-shoes'))
    assert.equal(displaced.includes('lid'), id !== cm9)
    assert.equal(await panel.locator('.bayDisk[aria-pressed=true]').count(), 1)
    assert.deepEqual(JSON.parse(await stored()), [{ tray: 'cn1', drive: id }])
    const check = await page.evaluate(() => window.measure())
    console.log(id, JSON.stringify(check))
    for (const key of ['center', 'datum'])
      check[key].forEach((x, i) => assert.ok(Math.abs(x - slot.tray.dock[i]) < 0.001))
    if ([d7, '9550-pro', cm9].includes(id))
      assert.ok(Math.abs(check.clearance - (id === cm9 ? 5.99 : -0.62)) < 0.03)
    // A worker reports attachment before the GPU completes its next frame.
    await page.waitForTimeout(1900)
    await shot(id)
    const rect = await stage.boundingBox()
    await page.mouse.click(rect.x + rect.width * 0.48, rect.y + rect.height * 0.46)
    await page.locator('.stage[data-selected=cn1]').waitFor()
    await panel.locator('.bayOverview').click()
    await page.locator('.stage[data-view=trays]').waitFor()
  }
  await panel.locator('.bayTarget button').first().click()
  await page.locator('.stage[data-selected=cn1]').waitFor()
  await panel.locator('.bayOverview').click()
  await page.locator('.stage[data-view=trays]').waitFor()
  await page.locator('.pin:visible').filter({ hasText: 'CN1' }).first().click()
  await page.locator('.stage[data-selected=cn1]').waitFor()
  await panel.locator('.bayTarget button').last().click()
  await ready('')
  assert.equal(await stage.getAttribute('data-bay-displaced'), '')
  assert.equal(await stored(), null)

  // A late response for a cancelled SKU must not replace a newer selection.
  let unblock, seen
  const request = new Promise((resolve) => {
    seen = resolve
  })
  const delay = new Promise((resolve) => {
    unblock = resolve
  })
  intercept = async (name) => {
    if (name.includes('/' + d7 + '/') && name.endsWith('.glb')) {
      seen()
      await delay
    }
  }
  await disk(d7).click()
  await Promise.race([
    request,
    page.waitForTimeout(6000).then(() => {
      throw Error('no deferred request')
    }),
  ])
  await disk(cm9).click()
  await ready(cm9)
  unblock()
  intercept = null
  await page.waitForTimeout(400)
  assert.equal(await stage.getAttribute('data-bay-drives'), cm9)
  await page.reload()
  await ready(cm9)
  assert.equal(await stage.getAttribute('data-view'), 'normal')
  await page.waitForTimeout(450)
  await shot('covered')
  assert.equal(await disk(cm9).getAttribute('aria-pressed'), 'true')

  // A failed request must restore the stock retainers and permit retry.
  intercept = async (name, route) => {
    if (name.includes('/' + d7 + '/') && name.endsWith('.glb')) {
      await route.fulfill({ status: 503 })
      return true
    }
  }
  await disk(d7).click()
  await page.locator('.bayProgress button').waitFor()
  assert.equal(await stage.getAttribute('data-bay-displaced'), '')
  intercept = null
  await page.locator('.bayProgress button').click()
  await ready(d7)
  if (bilingual && text) {
    await page.goto(origin + '/?lang=en')
    await ready(d7)
    for (const id of [cm9, d7]) {
      await disk(id).click()
      await ready(id)
      assert.doesNotMatch(await panel.textContent(), /[\u3400-\u9fff]/u)
      assert.doesNotMatch(
        await panel.evaluate((n) =>
          Array.from(n.querySelectorAll('button,[aria-label]'), (b) =>
            [b.title, b.ariaLabel, b.ariaDescription].join(' '),
          ).join(' '),
        ),
        /[\u3400-\u9fff]/u,
      )
    }
    await page.waitForTimeout(450)
    await shot('english')
  }
  await page.setViewportSize({ width: 360, height: 830 })
  await panel.scrollIntoViewIfNeeded()
  const clipped = await panel
    .locator('header,.bayTarget,.bayDisk,.bayActions,.bayInterface')
    .evaluateAll((nodes) =>
      nodes
        .filter((n) => n.scrollWidth > n.clientWidth + 1 || n.getBoundingClientRect().right > innerWidth + 1)
        .map((n) => n.className),
    )
  assert.deepEqual(clipped, [])
  await shot('mobile')
  assert.equal(await value(localKey), 'protected')
  assert.deepEqual(errors, [])
  console.log('Card preview, geometry, restore, cancellation, retry, mobile and isolation passed')
} catch (error) {
  console.error(
    await stage
      .evaluate((n) => [n.dataset, n.querySelector('.stageError')?.innerText], undefined, { timeout: 800 })
      .catch(() => null),
  )
  await shot('failure')
  throw error
} finally {
  await browser.close()
}
