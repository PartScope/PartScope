import { createHash } from 'node:crypto'
import { required } from './check.ts'
import type { CoolerInfo, RouteReport, HardwareProduct, AssemblyAssets } from '@partscope/fit/types'
// Optional offline check with a real module-equipped AIO installed.
// Pass a model id to exercise other compatible coolers. PS_COOLER_QA saves PNGs.
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readInstalled } from '@partscope/store'
import { inventory } from '@partscope/fit/inventory'
import { encode, decode, evaluate, localKey } from '@partscope/fit/selection'
import { plan } from '@partscope/fit/placement'
import { powerLines, routingSpace, waterLines } from '@partscope/fit/routing'
import { solveFlexible } from '@partscope/fit/flex'
import { coolerModuleKey } from '../src/features/atlas/cooler-module.ts'
import { atlasBrowser } from './atlas-browser.ts'
import rawProducts from '../src/platform/catalog-node.ts'
import { indexable } from '../src/platform/products.ts'
const products = indexable(rawProducts)

const id = process.argv[2] || 'noctua-nl-lc1-36'
const qa = process.env.PS_COOLER_QA
const path = process.env.PS_COOLER_STATION
import type { StationProduct } from '../../workshop/tools/ps/station.ts'
type Insert = Pick<NonNullable<CoolerInfo['modules']>['options'][number], 'id' | 'label'>
type WireReport = RouteReport & { device?: string }
type Evidence = {
  flipRail: boolean
  insert?: string
  active: number
  wires: WireReport[]
  hoses: RouteReport[]
}
const files = new Map<string, Uint8Array | string>()
async function preview(dir: string) {
  const { projectProduct } = await import('../../workshop/tools/ps/product-view.ts')
  const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'))
  const p = read<StationProduct>('product'),
    rig = read<NonNullable<HardwareProduct['rig']>>('rig')
  assert.equal(p.id, id)
  const modelUrl = '/test.glb'
  const bytes = readFileSync(join(dir, p.model))
  files.set(modelUrl, bytes)
  const model = {
    id,
    hash: createHash('sha256').update(bytes).digest('hex'),
    components: p.components,
    dimensions: p.dimensions,
    skill: {
      defaultHidden: p.views?.defaultHidden,
      hide: p.views?.hide,
      category: 'cooler',
      explodeSpace: 'world',
    },
  }
  const r = await projectProduct({
    dir,
    p,
    model,
    modelUrl,
    cover: undefined,
    version: 'check',
    save: (_: string, bytes: Uint8Array) => {
      const url = '/test/' + files.size
      files.set(url, bytes)
      return url
    },
  })
  const assembly = r.assembly && {
    ...r.assembly,
    hash: required(r.assembly.hash),
    areas: r.assembly.areas.map((a) => ({ ...a, part: required(a.part) })),
  }
  return { ...r, assembly, rig, _bundle: { version: 'check', source: 'fixture' } }
}
const cooler = path ? await preview(path) : products.find((p) => p.id === id)
assert.ok(cooler != null)
assert.ok(cooler.rig?.info)
const meta = cooler.rig.info
const spec = meta.modules
assert.ok(
  spec && 'options' in spec && spec.options.length,
  'Install the cooler package with optional modules',
)
assert.ok(meta.rotors)
const rotor = required(meta.rotors.find((r) => r.module && r.module !== spec.default))
const extra = required(spec.options.find((o) => o.id === rotor.module))
const stock = required(spec.options.find((o) => o.id === spec.default))
const example = { ...cooler.rig.example }
delete example.insert
const choices = [cooler, ...products.filter((p) => p.id !== id && Object.values(example).includes(p.id))]
const index = inventory(choices)
const board: HardwareProduct | undefined = choices.find((p) => p.id === example.board)
assert.ok(board != null)
const empty = () => ({ data: { components: [] } })
const assets: AssemblyAssets = {
  board: JSON.parse(readInstalled(required(board.viewerUrl)).toString('utf8')),
  cpu: empty(),
  cooler: empty(),
  chassis: empty(),
  memory: empty(),
  psu: empty(),
  gpu: empty(),
}
const motors = meta.rotors.filter((r) => !r.module || r.module === stock.id).length
// The FLUX Pro example connects the 550 mm ACF1 lead to the NA-FH1's prewired 300 mm extension.
const acf1Lead = 550
const hubExtension = 300
const validate = (insert?: string, flipRail = example.flipRail) => {
  const config = { ...example, insert, flipRail }
  const r = evaluate(index, config),
    layout = plan(r, assets, config)
  assert.ok(!r.unplaced.has('cooler'))
  assert.ok(r.fit.insert != null)
  assert.equal(r.fit.insert.id, insert || stock.id)
  const wires = powerLines(r, layout, assets, config),
    accessory = wires.find((w) => w.slot === 'cooler/' + extra.id)
  assert.equal(!!accessory, insert === extra.id)
  console.log(
    id,
    r.fit.insert.id,
    'height',
    r.fit.air,
    'mm',
    'header',
    accessory?.header || accessory?.unavailable,
  )
  if (id === 'noctua-nl-lc1-36' && accessory) {
    assert.equal(accessory.nativeLength, acf1Lead)
    assert.equal(accessory.joint?.before, acf1Lead)
    assert.equal(accessory.joint?.after, hubExtension)
    assert.equal(accessory.budget, acf1Lead + hubExtension)
    assert.equal(accessory.cores, 4)
    assert.equal(accessory.amps, 0.08)
    assert.ok(r.fit.case?.coolerZones != null)
    assert.ok('zones' in extra && extra.zones)
    const zones = extra.zones
    assert.ok(Array.isArray(zones))
    assert.ok(
      r.fit.case.coolerZones.some((z) =>
        zones.some(
          (add: unknown) => add != null && typeof add === 'object' && 'id' in add && add.id === z.id,
        ),
      ),
    )
    if (accessory.header) {
      const space = routingSpace(r, layout, assets)
      const solved = solveFlexible([...waterLines(r, layout, config), ...wires], space)
      const needed = solved.filter(({ report: s }) => s.family === 'hose' || s.slot === accessory.slot)
      for (const { report: s } of needed)
        console.log('flipRail', !!flipRail, s.name, s.ok, s.reason, s.length)
      return needed.length === 3 && needed.every(({ report: s }) => s.ok)
    }
  }
}
validate()
const connected = validate(extra.id)
if (id === 'noctua-nl-lc1-36') {
  const flipped = validate(extra.id, !example.flipRail)
  assert.ok(
    connected || flipped,
    'At least one rail orientation should fit both hoses and the extra fan lead',
  )
}
if (process.argv.includes('--fit-only')) process.exit(0)
const text = process.env.PS_COOLER_TEXT
files.set('/words.json', text ? readFileSync(text) : '{}')
files.set('/catalog.json', JSON.stringify(choices))

const { origin, browser, page, errors } = await atlasBrowser('cooler-module', files)
page.setDefaultTimeout(30000)
const shot = async (name: string) => {
  if (!qa) return
  mkdirSync(qa, { recursive: true })
  await page.waitForTimeout(450)
  await page.screenshot({ path: join(qa, name + '.png') })
}
const read = (k: string) => page.evaluate((key) => localStorage.getItem(key), k)
const key = coolerModuleKey(id)
const select = (o: Insert) => page.locator('.coolingDock button[data-insert-id="' + o.id + '"]')
const stage = page.locator('.stage')
const current = async (o: Insert) => {
  await page.locator('.stage[data-ready=true][data-insert-id="' + o.id + '"]').waitFor()
  assert.equal(await select(o).getAttribute('aria-pressed'), 'true')
}
const capture = async (name: string) => {
  await page.locator('[title="渲染设置"]').click()
  const download = page.waitForEvent('download')
  await page.locator('.shotButtons button').last().click()
  const photo = await download
  const bytes = readFileSync(await photo.path())
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG')
  if (qa) writeFileSync(join(qa, name + '.png'), bytes)
  await page.locator('[title="渲染设置"]').click()
  return bytes
}
const builderReady = async (o: Insert, n: number) => {
  await page.waitForFunction(
    ([id, n]) => {
      const rig = document.querySelector<HTMLElement>('.rig')?.dataset
      return rig?.ready === 'true' && rig.insert === id && JSON.parse(rig.drives || '{}').cooler === n
    },
    [o.id, n],
    { timeout: 90000 },
  )
  assert.equal(await page.locator('.rig').getAttribute('data-failed'), '')
}
const cases: Record<string, Evidence> = {}
const evidence = {
  id,
  example,
  defaultModule: stock.id,
  extraModule: extra.id,
  lengthUnit: 'mm',
  currentUnit: 'A',
  cases,
}
const report = async (tag: string) => {
  const { flipRail } = required(decode(page.url().split('/').at(-1)))
  const data = await page.locator('.rig').evaluate((n) => {
    const drives: { cooler: number } = JSON.parse(n.dataset.drives || '{}')
    const wires: WireReport[] = JSON.parse(n.dataset.wires || '[]')
    const hoses: RouteReport[] = JSON.parse(n.dataset.hoses || '[]')
    return {
      insert: n.dataset.insert,
      active: drives.cooler,
      wires: wires
        .filter((w) => w.slot?.startsWith('cooler/') || w.slot?.startsWith('hub/'))
        .map(
          ({
            slot,
            device,
            header,
            headerAmps,
            amps,
            ratedAmps,
            ampBasis,
            ok,
            length,
            available,
            nativeLength,
            lengthMode,
            reason,
            note,
          }) => ({
            slot,
            device,
            header,
            headerAmps,
            amps,
            ratedAmps,
            ampBasis,
            ok,
            length,
            available,
            nativeLength,
            lengthMode,
            reason,
            note,
          }),
        ),
      hoses: hoses.map(({ name, ok, length, available, reason }) => ({
        name,
        ok,
        length,
        available,
        reason,
      })),
    }
  })
  evidence.cases[tag] = { flipRail: !!flipRail, ...data }
  if (qa) {
    mkdirSync(qa, { recursive: true })
    writeFileSync(join(qa, 'builder-report.json'), JSON.stringify(evidence, null, 2) + '\n')
  }
  console.log(
    tag,
    'flipRail',
    !!flipRail,
    'active',
    data.active,
    'hoses',
    data.hoses.map((w) => (w.ok ? w.length : w.reason)),
    'wires',
    data.wires.map((w) => [w.slot, w.header, w.ok ? w.length : w.reason]),
  )
  if (id === 'noctua-nl-lc1-36') {
    const accessory = data.wires.find((w) => w.slot === 'cooler/' + extra.id)
    assert.equal(!!accessory, data.insert === extra.id)
    if (accessory) {
      // Installed wires report the path required. Stock length is metadata, never a routing limit.
      assert.equal(accessory.lengthMode, 'free')
      assert.equal(accessory.available, null)
      assert.equal(accessory.nativeLength, acf1Lead)
      assert.equal(accessory.amps, 0.08)
      if (flipRail) {
        assert.ok(accessory.ok && required(accessory.length) > 0)
        assert.equal(data.hoses.length, 2)
        assert.ok(data.hoses.every((h) => h.ok))
      }
    }
  }
  return data
}
try {
  await page.goto(origin + '/?lang=zh-CN')
  await current(stock)
  await shot('default')
  const before = await capture('default-export')
  await page.getByRole('button', { name: '慢转', exact: true }).click()
  assert.ok(!required(await stage.getAttribute('data-rotors')).includes(required(rotor.ids[0])))
  await select(extra).press('Enter')
  await current(extra)
  assert.ok(required(await stage.getAttribute('data-rotors')).includes(required(rotor.ids[0])))
  assert.match(await page.locator('.coolingDock small').innerText(), new RegExp(rotor.rpm + ' rpm'))
  assert.equal(await read(key), extra.id)
  assert.equal(await read(localKey), null)
  await shot('moving')
  await page.getByRole('button', { name: '停转', exact: true }).click()
  const after = await capture('optional-export')
  assert.ok(!before.equals(after))
  await page.reload()
  await current(extra)
  await page.setViewportSize({ width: 360, height: 680 })
  await shot('narrow')
  const clip = await page.locator('.coolingDock').evaluate((n) => n.scrollWidth > n.clientWidth + 1)
  assert.equal(clip, false)
  await select(stock).click()
  assert.equal(await read(key), null)
  await page.setViewportSize({ width: 1470, height: 920 })
  if (text) {
    await page.goto(origin + '/?lang=en')
    await current(stock)
    await select(extra).click()
    assert.doesNotMatch(required(await page.locator('.coolingDock').textContent()), /[\u3400-\u9fff]/u)
    await shot('english')
  }
  await page.goto(origin + '/?lang=zh-CN&rig=1' + encode(example))
  await builderReady(stock, motors)
  await report('stock')
  await page.locator('[data-component="cooler"]').first().click()
  if (id === 'noctua-nl-lc1-36') {
    const turn = async (flipped: boolean) => {
      await page
        .getByRole('button', { name: flipped ? '调转 180°' : '标准方向', exact: true })
        .first()
        .click()
      await page.waitForTimeout(300)
      await builderReady(stock, motors)
    }
    await turn(!example.flipRail)
    await report('stock/reversed')
    await turn(!!example.flipRail)
  }
  const option = (o: Insert) => page.locator('.fitOptions button').filter({ hasText: o.label }).first()
  await option(extra).click()
  await builderReady(extra, motors + 1)
  assert.equal(required(decode(page.url().split('/').at(-1))).insert, extra.id)
  await page.getByRole('button', { name: '风扇慢转', exact: true }).click()
  await report('optional')
  await shot('builder')
  await page.getByRole('button', { name: '停止慢转', exact: true }).click()
  await page.reload()
  await builderReady(extra, motors + 1)
  await page.locator('[data-component="cooler"]').first().click()
  if (id === 'noctua-nl-lc1-36') {
    await page
      .getByRole('button', { name: !example.flipRail ? '调转 180°' : '标准方向', exact: true })
      .first()
      .click()
    await page.waitForTimeout(300)
    await builderReady(extra, motors + 1)
    await report('optional/reversed')
  }
  await option(stock).click()
  await builderReady(stock, motors)
  assert.deepEqual(errors, [])
  console.log('Atlas, photo, spin, persistence, builder and return to stock passed')
} catch (error) {
  console.error(
    await page.locator('.stage,.rig').evaluateAll((nodes) =>
      nodes.map((n) => ({
        current: n.dataset.insert || n.dataset.insertId,
        drives: n.dataset.drives,
        failed: n.dataset.failed,
      })),
    ),
  )
  await shot('last')
  throw error
} finally {
  await browser.close()
}
