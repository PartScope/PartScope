import type { Node, Primitive, Accessor } from '@gltf-transform/core'
import { stockRunner, failureCode } from './stock-fixtures.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { temporary } from './support.ts'
import { Library } from '../engine/library.ts'
import { toolsFor } from '../engine/stock/tools.ts'
import { readGLB, io } from '../engine/stock/shape.ts'
import { exportStandard } from '../engine/production/standards.ts'
import { fixtureUDIMM, measureUDIMM, exposedUDIMMOutline } from '../engine/production/dram/mechanical.ts'

const id = 'd5-udimm'
const versions = ['1.0.0', '1.1.0']
const old = 'adf821919ca0608d870a3539ec4f12eb0882e78ff0158b680617a397f782dd7d'
const legacyCheck = 'f3d9b47634829c9d872f7f41f776edde0cbdb87764212c1dc4d29cd4c1e09861'
const lock = 'local.standard-' + id + '@'
interface Session {
  lib: Library
  tools: ReturnType<typeof toolsFor>
  invoke: ReturnType<typeof stockRunner>['invoke']
  get: (version: string) => Promise<Buffer>
}
async function isolated(run: (session: Session) => Promise<void>) {
  const temp = temporary('mechanical'),
    lib = new Library(temp.dir)
  try {
    const tools = toolsFor(lib, { session: 'metrology', allowWrite: true, allowRemote: false })
    const { invoke } = stockRunner(tools)
    const get = async (version: string) =>
      lib.get((await invoke('model_standard_generate', { id, version })).data.sha256)
    await run({ lib, tools, invoke, get })
  } finally {
    lib.close()
    temp.dispose()
  }
}
async function pixels(
  png: Buffer | undefined,
  rect: { left: number; top: number; width: number; height: number },
) {
  const data = await sharp(required(png)).extract(rect).removeAlpha().raw().toBuffer()
  const rows = Array<number>(rect.height).fill(0)
  for (let i = 0; i < data.length; i += 3)
    if (
      required(data[i]) >= 100 &&
      required(data[i + 1]) > 66 &&
      required(data[i + 2]) < required(data[i]) * 0.86
    ) {
      const y = Math.floor(i / 3 / rect.width)
      rows[y] = required(rows[y]) + 1
    }
  return rows
}

test('UDIMM revs remain immutable in either order, including default export and the millimetre verification sheet', async () => {
  for (const order of [versions, [...versions].reverse()])
    await isolated(async ({ lib, tools, invoke }) => {
      const first = order[0],
        all = new Map<string, { sha256: string }>()
      assert.equal(failureCode(await tools.invoke('model_udimm_table', {})), 'TOOL')
      assert.equal(
        failureCode(await tools.invoke('model_standard_generate', { id, version: '2.0.0' })),
        'PROFILE',
      )
      assert.equal(
        (await tools.invoke('model_standard_generate', { id, version: '1.1.0', mechanics: '0'.repeat(64) }))
          .ok,
        false,
      )
      for (const version of order) {
        const p = (
          await invoke('model_standard_generate', { id, ...(version === '1.0.0' ? {} : { version }) })
        ).data
        assert.equal(p.existing, false)
        assert.equal(p.key, lock + version)
        if (version === '1.0.0') {
          assert.equal(p.sha256, old)
          assert.equal(p.validation, legacyCheck)
        } else {
          assert.notEqual(p.sha256, old)
          assert.equal(p.rays, 7776)
        }
        const add = {
          ticket: p.ticket,
          expected: p.sha256,
          review: '一次性回归库机械夹具。金指和两面间距从实际网格测量，独立触点件不含整板。',
        }
        assert.equal(failureCode(await tools.invoke('model_add', add)), 'PREVIEW')
        assert.equal(
          failureCode(
            await tools.invoke('model_add', { ...add, version: versions.find((v) => v !== version) }),
          ),
          'VERSION',
        )
        const page = await invoke('model_preview', { key: p.ticket, view: 'sheet' })
        assert.equal(page.data.sha256, p.sha256)
        // Empty overview pixels once hid the entire side view. Require separate
        // visible rows for the two faces and a genuine gap between them.
        const side = await pixels(page.png, { left: 16, top: 416, width: 458, height: 174 })
        assert.ok(side.slice(0, 65).some((n) => n > 120))
        assert.ok(side.slice(108).some((n) => n > 120))
        assert.equal(
          side.slice(68, 103).reduce((n, t) => n + t, 0),
          0,
        )
        const top = await pixels(page.png, { left: 508, top: 102, width: 458, height: 174 })
        assert.ok(top.filter((n) => n > 125).length > 45)
        const middle = await pixels(page.png, { left: 663, top: 102, width: 145, height: 174 })
        assert.equal(middle.some(Boolean), false)
        const proof = (await invoke('model_standard_check', { id, key: p.ticket })).data
        assert.equal(proof.validation, p.validation)
        const registered = (await invoke('model_add', add)).data
        assert.equal(registered.key, p.key)
        assert.equal(registered.sha256, p.sha256)
        assert.equal((await invoke('model_standard_check', { id, key: p.key })).data.validation, p.validation)
        assert.equal((await invoke('model_standard_generate', { id, version })).data.existing, true)
        if (first === version && version === '1.1.0') {
          const list = (await invoke('model_standard_catalog')).data.items.filter((s) => s.id === id)
          assert.deepEqual(
            list.map((q) => q.keys),
            [[], [p.key]],
          )
        }
        all.set(version, p)
      }
      const profiles = (await invoke('model_standard_catalog')).data.items.filter((s) => s.id === id)
      assert.deepEqual(
        profiles.map((q) => q.keys),
        versions.map((v) => [lock + v]),
      )
      assert.equal((await invoke('model_standard_generate', { id })).data.sha256, old)
      assert.equal((await exportStandard(lib, id)).source, old)
      for (const version of versions)
        assert.equal(
          (await exportStandard(lib, id, lock + version)).source,
          required(all.get(version)).sha256,
        )
    })
})

test('UDIMM and staggered SO-DIMM top panels isolate real individual pads without projecting the opposite face through the vacant PCB', () =>
  isolated(async ({ invoke }) => {
    for (const id of ['d4-udimm', 'd5-sodimm']) {
      const generated = (await invoke('model_standard_generate', { id })).data
      assert.equal(generated.existing, false)
      const { ticket } = generated
      const { png } = await invoke('model_preview', { key: ticket, view: 'sheet' })
      const scan = await sharp(required(png))
        .extract({ left: 508, top: 174, width: 458, height: 1 })
        .removeAlpha()
        .raw()
        .toBuffer()
      const gold = Array.from(
        { length: 458 },
        (_, i) => required(scan[i * 3]) > 110 && required(scan[i * 3 + 2]) < required(scan[i * 3]) * 0.86,
      )
      const groups = gold.filter((value, i) => value && !gold[i - 1]).length
      assert.ok(groups >= 8 && groups <= 18, 'projection merged isolated terminals on ' + id)
    }
  }))

const stage = { mode: 'exposed', envelope: [134, 44], stockAt: [67, 44], height: 4.7, offsetZ: 0.27 }
test('UDIMM detached and exposed-edge scopes measure both keyed orientations from actual GLB triangles', () =>
  isolated(async ({ get }) => {
    for (const version of versions) {
      const bytes = await get(version)
      for (const face of ['pin1', 'reverse']) {
        const reverse = face === 'reverse',
          opts = { version, face }
        const g = await measureUDIMM(bytes, opts)
        assert.equal(g.contacts, 288)
        assert.equal(g.pitch, 0.85)
        assert.equal(g.cross, 5.95)
        assert.equal(g.key.measured, false)
        assert.equal(g.pcb, null)
        assert.deepEqual(g.keys, [])
        assert.deepEqual(g.banks, reverse ? [69, 75] : [75, 69])
        assert.deepEqual(
          g.pins.map((p) => p.number),
          Array.from({ length: 288 }, (_, i) => i + 1),
        )
        assert.ok(g.pins[0] != null)
        assert.equal(g.pins[0].face, reverse ? -1 : 1)
        assert.ok(g.pins[144] != null)
        assert.equal(g.pins[144].face, reverse ? 1 : -1)
        assert.ok(Math.abs(g.pins[0].center - (reverse ? 130 : 3.35)) < 0.00002)
        for (const height of [3.9, 4.7, 7.95]) {
          const params = { ...stage, ...opts, height }
          const blank = await fixtureUDIMM(bytes, params),
            check = await measureUDIMM(blank, params)
          assert.equal(check.contacts, 288)
          assert.deepEqual(check.banks, g.banks)
          assert.equal(check.key.x, reverse ? 65.575 : 68.425)
          assert.equal(check.key.depth, 3.85)
          assert.equal(check.key.measured, true)
          assert.deepEqual(check.key.widths, Array(5).fill(1.5))
          assert.ok(check.pcb != null)
          assert.equal(check.pcb.height, height)
          assert.equal(check.pcb.width, 133.35)
          assert.equal(check.rays, 4320)
        }
        await assert.rejects(measureUDIMM(bytes, { ...stage, ...opts }), /EDGE_PCB/)
        await assert.rejects(
          measureUDIMM(bytes, { ...opts, version: versions.find((v) => v !== version) }),
          /倒角|导入段/,
        )
      }
    }
    for (const height of [3.89, 7.96, NaN]) assert.throws(() => exposedUDIMMOutline({ height }), /露边高度/)
  }))

type Altered = Awaited<ReturnType<typeof readGLB>> & { edge: Node; pcb: Node; mesh: Primitive }
type Alter = (item: Altered) => unknown
async function alter(bytes: Buffer, fn: Alter) {
  const { doc, root, scene } = await readGLB(bytes)
  const [edge, pcb] = scene.listChildren()
  assert.ok(edge != null)
  fn({
    doc,
    root,
    scene,
    edge,
    pcb: required(pcb),
    mesh: required(required(edge.getMesh()).listPrimitives()[0]),
  })
  return Buffer.from(await io().writeBinary(doc))
}
function obstruction(coords: [number, number][]): Alter {
  return ({ doc, root, scene }) => {
    const att = (type: Parameters<Accessor['setType']>[0], data: Parameters<Accessor['setArray']>[0]) =>
      doc.createAccessor().setBuffer(required(root.listBuffers()[0])).setType(type).setArray(data)
    const position = Float32Array.from(
      coords.flatMap(([x, y]: [number, number]) => [(x - 66.675) * 0.001, (y - 22) * 0.001, 0.00027]),
    )
    const primitive = doc
      .createPrimitive()
      .setAttribute('POSITION', att('VEC3', position))
      .setIndices(att('SCALAR', Uint16Array.from([0, 1, 2])))
      .setMaterial(doc.createMaterial())
    scene.addChild(doc.createNode('bridge').setMesh(doc.createMesh().addPrimitive(primitive)))
  }
}

test('UDIMM rejects reversal, drift, scale, dropped triangle and other parts spanning connector or notch', () =>
  isolated(async ({ get }) => {
    const bytes = await get('1.1.0'),
      blank = await fixtureUDIMM(bytes, stage)
    await assert.rejects(measureUDIMM(blank, { ...stage, face: 'reverse' }), /中心|导入段/)
    await assert.rejects(measureUDIMM(blank, { ...stage, height: 5 }), /露边高度/)
    await assert.rejects(measureUDIMM(blank, { ...stage, offsetZ: 0 }), /高度|法线|贴合/)
    const bad = async (fn: Alter, re: RegExp) =>
      assert.rejects(measureUDIMM(await alter(blank, fn), stage), re)
    await bad(({ edge }) => edge.setScale([-1, 1, 1]), /镜像/)
    await bad(({ edge }) => edge.setScale([2, 0.5, 1]), /轴向缩放/)
    await bad(
      ({ mesh }) => required(mesh.getIndices()).setArray(required(mesh.getIndices()?.getArray()).slice(3)),
      /未闭合/,
    )
    await bad(({ mesh }) => required(mesh.getMaterial()).setAlphaMode('BLEND'), /透明/)
    await bad(({ edge }) => {
      const a: [number, number, number] = [...edge.getTranslation()]
      a[0] += 0.00002
      edge.setTranslation(a)
    }, /中心/)
    await bad(({ pcb }) => {
      const a: [number, number, number] = [...pcb.getTranslation()]
      a[2] += 0.00004
      pcb.setTranslation(a)
    }, /遮挡.*1/)
    await bad(({ pcb }) => {
      const a: [number, number, number] = [...pcb.getTranslation()]
      a[2] += 0.00001
      pcb.setTranslation(a)
    }, /贴合/)
    await bad(
      obstruction([
        [-1, 2.5],
        [135, 2.5],
        [20, 5],
      ]),
      /插接区/,
    )
    await bad(
      obstruction([
        [67, 3.8],
        [69, 3.8],
        [68, 4.2],
      ]),
      /键槽/,
    )
    const clear = await alter(
      blank,
      obstruction([
        [67, 3.95],
        [69, 3.95],
        [68, 4.2],
      ]),
    )
    assert.equal((await measureUDIMM(clear, stage)).contacts, 288)
  }))
