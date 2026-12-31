// Version both the geometry inputs and the assembly interface in a single model revision.
// No material from the local photo set or source design documents enters the bundle.
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { cardInterface } from '@partscope/fit/pcie'
import { waterLayout } from '../../packages/renderer/src/recipes/water-metric.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const digest = (buf) => createHash('sha256').update(buf).digest('hex')
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const base = 'apps/workshop/work/gold/'
const dir = base + 'package-qc/stock-candidate'
const checks = json(join(dir, 'checks.json')),
  replacement = readFileSync(join(dir, checks.file))
assert.equal(checks.file, 'stock/gddr7-fbga266.json')
assert.equal(checks.inputSha, '0078a9db0522e5034446a423b2255a1b8d2e8149714ea1233f3a115c534c5cf2')
assert.equal(digest(replacement), '9fb437c5e5b03be344765234c3951a724006506bd6865c88ec2f55f20cba4894')
assert.equal(digest(replacement), checks.sha256)
const ink = json(base + 'waterforce/analysis/inkBook-candidate.json')
const signature = digest(JSON.stringify(waterLayout.components))
assert.equal(ink.layout, signature)
assert.equal(ink.placements.length, 120)
const retail =
  'https://www.reddit.com/r/watercooling/comments/1n7kdvy/aorus_5090_waterforce_teardown_part_2_the_cleaned/'
const rear = 'https://auctions.yahoo.co.jp/jp/auction/m1243423968'
const edge = 'https://whycan.com/files/members/1761/PCIe_CEM_SPEC_R4_V9_12072018_NCB.pdf#page=136'
const db = new ModelStore()
try {
  const ready = []
  for (const id of ['waterforce', 'gpu']) {
    const m = db.files(id),
      dir = db.location(m),
      e = m.entries
    const recipe = json(join(dir, e.geometry)),
      assembly = json(join(dir, e.assembly)),
      sources = json(join(dir, e.sources)),
      product = json(join(dir, e.catalog))
    const file = recipe.stock['gddr7-fbga266'].replace(/^pkg:\//, '')
    assert.equal(file, checks.file)
    const prev = digest(readFileSync(join(dir, file)))
    if (
      prev === checks.sha256 &&
      assembly.info.rearPlate &&
      (id !== 'waterforce' || recipe.inputs.inkBook.layout === signature)
    ) {
      console.log(id, m.version, 'ready')
      continue
    }
    assert.equal(m.version, '1.0.0')
    assert.equal(prev, checks.inputSha)
    const links = []
    let note = '重建扇叶端面和轮廓接缝。清理随包显存焊球的零面积三角形，保留引脚位置和封装外形。'
    if (id === 'waterforce') {
      const old = recipe.inputs.inkBook
      assert.equal(old.image, ink.image)
      assert.deepEqual(old.table, ink.table)
      assert.equal(old.placements.length, ink.placements.length)
      for (let [j, site] of ink.placements.entries()) {
        const [index, ...tail] = site
        if (Number.isInteger(index))
          assert.deepEqual(waterLayout.components[index].slice(0, 5), [site[8], ...tail.slice(0, 4)])
        assert.deepEqual(site.slice(5), old.placements[j].slice(5))
      }
      recipe.inputs.inkBook = ink
      links.push(
        [
          '同款拆板 · 背面与压垫',
          rear,
          '背面中心电容组、周边供电、焊盘和三位插座按同版拆件照片复原，隐藏细节为推定。',
        ],
        ['卡边与固定钩 · 参考图 64', edge, '结合实物近照核对锁舌、开口和防误插舌。未作实物锁紧试验。'],
      )
      note =
        '按 W-32GD 同版照片重新配准正反面与 17 孔。保留两列不同的实装颗数，重建功率级、显存、丝印、背面电容及导热接触，校正锁舌和外罩下沿。背面小件、内部针脚与接触高度含推定。' +
        note
      product.parts[9][2] =
        '左列 12 颗 R10，右列 12 颗 R10 加 1 颗 R22。两列各自等距，起止位置不同。全板可见 24 颗 R10 和 9 颗 R22，无法仅凭电感数量确定 PWM 相数。'
      product.parts[2][2] += ' 防误插舌和末端锁钩依据近照及 CEM 参考图重建。'
      product.evidence.push(...links)
      sources.links.push(...links)
      sources.registration = {
        layout: signature,
        printCount: ink.placements.length,
        reference: retail,
        reverseReference: rear,
      }
    }
    cardInterface({ ...product, recipe, type: 2 }, assembly.info)
    assert.equal(assembly.info.edge.id, 'x16')
    assert.equal(assembly.info.rearPlate.points.length, 2)
    ;(sources.inspections ??= []).push({ base: m.version, from: prev, to: checks.sha256, asset: file, note })
    sources.notes = [sources.notes, note].filter(Boolean).join(' ')
    ready.push({ id, m, recipe, assembly, sources, product, file, e })
  }
  for (const { id, m, recipe, assembly, sources, product, file, e } of ready) {
    console.log(id, m.version, 'verified')
    if (!process.argv.includes('--write')) continue
    await revise(
      db,
      id,
      async (d) => {
        await d.put(file, replacement)
        await d.json(e.catalog, product)
        await d.json(e.geometry, recipe)
        await d.json(e.sources, sources)
        await d.json(e.assembly, assembly)
      },
      m.version,
    )
    const next = db.files(id)
    assert.equal(next.scope, m.scope)
    assert.equal(digest(readFileSync(join(db.location(next), file))), checks.sha256)
    console.log(id, next.version, next.scope)
  }
} finally {
  db.close()
}
