// Isolated browser check for the picker. Nothing is written to dist and no
// service is started. Reuses the installed board and processor catalog.
import { pickerBrowser } from './picker-browser.mjs'
import { inventory } from '@partscope/fit/inventory'
import products from '../src/platform/catalog-node.js'
import assert from 'node:assert/strict'

const client = `
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Microchip,Cpu} from 'lucide-react'
import {inventory,presets} from '@partscope/fit/inventory'
import {evaluate} from '@partscope/fit/selection'
import './styles.css'
import Selector from './features/builder/Selector.jsx'
import './features/builder/builder.css'
window.boot=(products,initialRecent)=>{
 const index=inventory(products)
 function Demo(){
   const [config,change]=useState({cpu:presets[0].config.cpu,board:presets[0].config.board})
   const [active,choose]=useState(initialRecent==='delayed'?'cpu':'board')
   const recent=initialRecent==='delayed'?active==='board':initialRecent
   const [check,setCheck]=useState(false)
   const result=evaluate(index,config)
   window.selectRole=choose
   return <div className="fitApp" data-pane="pick" style={{height:'100vh'}}>
    <header className="fitHead"/><div className="fitList"/><div className="fitCenter"/>
    <Selector {...{active,choose,config,result,index,change,check,setCheck}} initialRecent={recent} icons={{board:Microchip,cpu:Cpu}} edit={q=>change({...config,...q})}/>
   </div>
 }
 createRoot(document.getElementById('root')).render(<Demo/>)
}
`
const candidates = products.filter((p) => p.type === 0 || p.type === 1)
const boards = inventory(candidates).groups.board
const recent = [...boards].sort((a, b) => b.product.installOrder - a.product.installOrder).map((r) => r.id)
const { browser, page, button, click, errors, load } = await pickerBrowser(client)
const all = () => page.locator('[data-option]').evaluateAll((nodes) => nodes.map((el) => el.dataset.option))
const title = () => page.locator('.fitPickerTitle small').innerText()
const find = page.getByLabel('搜索主板')
async function enter(recent) {
  await load()
  await page.evaluate(([p, r]) => window.boot(p, r), [candidates, recent])
  await page.locator('.fitPickOrder').waitFor()
}
try {
  await enter(false)
  assert.equal(await button('适配优先').getAttribute('aria-pressed'), 'true')
  await click(button('最近上架'))
  assert.deepEqual(await all(), recent)
  await enter('delayed')
  await page.evaluate(() => window.selectRole('board'))
  await find.waitFor()
  await page.waitForFunction(
    () =>
      document
        .querySelector('.fitPickOrder [role=group] button:nth-child(2)')
        ?.getAttribute('aria-pressed') === 'true',
  )
  assert.deepEqual(await all(), recent)
  await enter(true)
  assert.deepEqual(await all(), recent)
  assert.equal(await title(), boards.length + ' 款')
  console.log('首次上架顺序', recent.slice(0, 2))
  const bad = await page.locator('.fitChoice:has(.lvl-bad)').count()
  assert.ok(bad > 0 && bad < boards.length)
  await click(page.locator('.fitChoice:has(.lvl-bad)').first())
  assert.deepEqual(await all(), recent)
  assert.equal(await page.locator('.fitWarning.lvl-bad').count(), 1)
  await click(button('隐藏冲突'))
  assert.equal(await title(), boards.length - bad + ' / ' + boards.length + ' 款')
  assert.match(await button('隐藏冲突').innerText(), new RegExp('已隐藏 ' + bad + ' 款冲突'))
  assert.equal(await page.locator('.fitChoice:has(.lvl-bad)').count(), 0)
  await find.fill('mATX')
  const small = boards.filter((b) => b.info.shape === 'Micro-ATX')
  const visibleSmall = await all()
  assert.ok(visibleSmall.every((id) => small.some((b) => b.id === id)))
  assert.equal(await title(), visibleSmall.length + ' / ' + boards.length + ' 款')
  assert.equal(
    await button('隐藏冲突').innerText(),
    '已隐藏 ' + (small.length - visibleSmall.length) + ' 款冲突',
  )
  for (const width of [1440, 1080, 920, 390, 320]) {
    await page.setViewportSize({ width, height: 760 })
    const outside = await page
      .locator('.fitPanel,.fitFixed,.fitPickOrder,.fitFind,.fitChoices,.fitPickerTitle')
      .evaluateAll((ns) =>
        ns
          .filter(
            (n) => n.scrollWidth > n.clientWidth + 1 || n.getBoundingClientRect().right > innerWidth + 1,
          )
          .map((n) => n.className),
      )
    assert.deepEqual(outside, [], width + ' px')
    if (process.env.PS_PICKER_FRAME && width === 920)
      console.log('FRAME ' + (await page.locator('.fitPanel').screenshot()).toString('base64'))
  }
  await find.fill('')
  await page.setViewportSize({ width: 1440, height: 875 })
  await click(button('隐藏冲突'))
  if (process.env.PS_PICKER_FRAME)
    console.log('FRAME ' + (await page.locator('.fitPanel').screenshot()).toString('base64'))
  const match = async (query, predicate) => {
    await find.fill(query)
    const ids = boards.filter(predicate).map((b) => b.id)
    assert.deepEqual(
      await all(),
      recent.filter((id) => ids.includes(id)),
      query,
    )
    assert.equal(await title(), ids.length + ' / ' + boards.length + ' 款')
  }
  for (const q of ['M-ATX', 'ｍＡＴＸ', 'micro atx', 'Micro_ATX', 'μATX', '小板'])
    await match(q, (b) => b.info.shape === 'Micro-ATX')
  await match('ATX', (b) => b.info.shape === 'ATX')
  await match('ITX', (b) => b.info.shape.endsWith('ITX'))
  await match('E ATX', (b) => b.info.shape === 'E-ATX')
  const compact = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  for (const row of boards.filter((b) => b.info.shape === 'Micro-ATX')) {
    const name = compact(row.product.sku || row.name)
    await match(row.product.cn + name, (b) => b.id === row.id)
    await match(
      row.product.cn + '，m-atx',
      (b) => b.info.shape === row.info.shape && b.product.cn === row.product.cn,
    )
    await match(
      'Micro ATX ' + row.product.cn,
      (b) => b.info.shape === row.info.shape && b.product.cn === row.product.cn,
    )
  }
  for (const b of boards) {
    const keyword = b.product.keywords?.find((k) => /^[\p{Script=Han}]{2,}$/u.test(k))
    if (!keyword) continue
    await find.fill(keyword)
    assert.ok((await all()).includes(b.id))
  }
  await find.fill('无结果型号')
  assert.equal(await page.locator('.fitChoice').count(), 0)
  await click(button('显示全部'))
  assert.deepEqual(await all(), recent)
  await click(page.locator('.fitChoice').last())
  assert.deepEqual(await all(), recent)
  assert.equal(await page.locator('.fitChoice').last().getAttribute('aria-pressed'), 'true')
  assert.ok(await page.locator('.fitChoices').evaluate((el) => el.scrollTop > 0))
  await page.evaluate(() => window.selectRole('cpu'))
  await page.getByLabel('搜索处理器').waitFor()
  assert.equal(await button('适配优先').getAttribute('aria-pressed'), 'true')
  await page.evaluate(() => window.selectRole('board'))
  await find.waitFor()
  assert.equal(await button('适配优先').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(errors, [])
  console.log('通过', boards.length, '款主板，隐藏冲突', bad, '款')
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
