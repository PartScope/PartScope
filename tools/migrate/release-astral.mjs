// The display PCB uses a measured ink atlas. Update the table and the
// backplate dimensions together with this version of the renderer.
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const hash = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex')
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const base = 'apps/workshop/work/gold/package-qc/'
const ink = json(base + 'astral-inkBook.json'),
  bounds = json(base + 'astral-bounds.json')
const db = new ModelStore()
const original = '6fb698c18165821b58182036a1f9df4b15cebeebd1575b0ea7dc8fb4acca6d10'
const candidate = '697b4ccc3cfdca4ecd5df5425c0543fce8279c1f13c4f6d42c43031185ad56ae'
try {
  const id = 'gpu',
    m = db.files(id),
    e = m.entries,
    read = (k) => json(join(db.location(m), e[k]))
  const recipe = read('geometry'),
    product = read('catalog'),
    sources = read('sources'),
    assembly = read('assembly')
  const old = recipe.inputs.inkBook
  assert.equal(hash(ink), candidate)
  assert.equal(ink.placements.length, 146)
  assert.deepEqual(
    bounds.assembled.map((x) => x[2]),
    [-5.08, 70.92],
  )
  assert.equal(assembly.info.size[2], 76)
  assert.equal(assembly.info.rearPlate.points.length, 2)
  if (hash(old) === candidate) console.log(id, m.version, 'ready')
  else {
    assert.equal(m.version, '1.0.1')
    assert.equal(hash(old), original)
    assert.equal(ink.image, old.image)
    assert.deepEqual(ink.table, old.table)
    assert.deepEqual(
      ink.placements.filter((p, i) => String(p) !== String(old.placements[i])).map((p) => p[0]),
      ['asus'],
    )
    recipe.inputs.inkBook = ink
    const note =
      '按同版拆板照片复核 PCB、背板固定耳、显示接口、锁钩及板边标记。按整卡 76 mm 厚度重建背板、风扇框架、散热模组和导热接触。PCB 两侧分配尺寸为照片估算。'
    for (const [i, extra] of [
      [2, '卡边与加固耳按照片校准。'],
      [6, '采用分层插座外壳和独立压脚，按板面元件位置复核。'],
      [7, '风扇外框与前侧罩壳合计厚 76 mm，内部尺寸为照片估算。'],
    ]) {
      product.parts[i][2] += ' ' + extra
    }
    ;(sources.inspections ??= []).push({
      base: m.version,
      from: original,
      to: candidate,
      asset: 'geometry/recipe.json#inputs.inkBook',
      note,
    })
    sources.notes = [sources.notes, note].filter(Boolean).join(' ')
    assembly.info.edge.bodySpan = bounds.assembled.map((x) => x[2])
    console.log(id, m.version, 'verified')
    if (process.argv.includes('--write')) {
      await revise(
        db,
        id,
        async (d) => {
          await d.json(e.catalog, product)
          await d.json(e.geometry, recipe)
          await d.json(e.assembly, assembly)
          await d.json(e.sources, sources)
        },
        m.version,
      )
      const next = db.files(id)
      assert.equal(m.scope, next.scope)
      assert.equal(hash(json(join(db.location(next), next.entries.geometry)).inputs.inkBook), candidate)
      console.log(id, next.version, next.scope)
    }
  }
} finally {
  db.close()
}
