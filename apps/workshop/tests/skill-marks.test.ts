import { z } from 'zod'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { projectProduct } from '../tools/ps/product-view.ts'
import { catalogSchema } from '@partscope/contract'
import { markNotice, productMark } from '../tools/ps/mark.ts'

test('已登记的品牌标识都能离线读取，大小写、全角和间隔写法不影响品牌命中', async () => {
  const marks = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(await readFile(new URL('../../web/src/branding/brands.json', import.meta.url), 'utf8')))
  for (const brand of [
    ...Object.keys(marks),
    'ASRock Rack',
    'LIAN LI',
    'Lian Li',
    'G.SKILL',
    'ＷＤ＿ＢＬＡＣＫ',
    'be quiet!',
  ]) {
    assert.equal(await markNotice(brand), undefined, brand)
  }
})

test('品牌缺图只提示，未登记品牌和缺少前端源码都不妨碍试装', async () => {
  for (const brand of ['', 'constructor', '未登记商标'])
    assert.match(required(await markNotice(brand)), /将显示文字/)
  assert.match(required(await markNotice('ASUS', './no-such-station')), /无法读取/)
})

test('独立模型包的品牌图在试装和发布时使用同一来源，缺失或损坏可回退', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'partscope-station-vendor-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const p = { brandNameCN: '示例', brandWidth: 81 }
  const file = join(dir, 'vendor.webp')
  const save = async (name: string) => 'pkg:/' + name
  assert.equal(await productMark(dir, p, save), undefined)
  await writeFile(file, 'broken')
  assert.equal(await productMark(dir, p, save), undefined)
  const bytes = await sharp({ create: { width: 60, height: 20, channels: 4, background: 'white' } })
    .webp()
    .toBuffer()
  await writeFile(file, bytes)
  assert.deepEqual(await productMark(dir, p, save), { src: 'pkg:/vendor.webp', cn: '示例', width: 81 })
  const trial = await productMark(dir, p, (_name, data) => {
    assert.ok(bytes.equals(data))
    return '/api/crew/station/ink?image=1'
  })
  assert.ok(trial != null)
  assert.equal(trial.src, '/api/crew/station/ink?image=1')
})

test('联名款在试装和出包时保留主品牌及合作方，主标自带图片时仍检查合作方', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'partscope-credits-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const p = {
    id: 'sample-psu',
    category: 'psu',
    brand: 'Seasonic',
    sku: 'sample',
    name: 'Sample',
    components: [{ id: 'fan', kind: 'fan', label: 'Fan' }],
  }
  const model = { id: p.id, dimensions: { width: 150, height: 86, depth: 170 } }
  await writeFile(join(dir, 'catalog.json'), JSON.stringify({ coBrands: ['Noctua'] }))
  for (const trial of [true, false]) {
    const item = await projectProduct({ dir, p, model, trial })
    assert.equal(item.brand, 'Seasonic')
    assert.deepEqual(catalogSchema.parse(item).coBrands, ['Noctua'])
    assert.equal(await markNotice(item), undefined)
    assert.equal(catalogSchema.safeParse({ ...item, coBrands: [{ src: 'unknown' }] }).success, false)
  }
  assert.equal(await markNotice('海韵 × Noctua'), undefined)
  const custom = { brand: 'Custom', coBrands: ['Noctua', '未登记合作方'] }
  assert.match(required(await markNotice(custom, undefined, true)), /未登记合作方 尚未登记/)
})
