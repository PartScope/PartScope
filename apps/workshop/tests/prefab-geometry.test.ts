import type { PrintRow } from '../engine/crew/prefab/geometry-ink.ts'
import { samplePart, sampleFact, sampleSource } from './project-fixtures.ts'
import { sampleJob, FixtureTools } from './crew-fixtures.ts'
import type { FramePart, Vector, Project } from '../engine/project-types.ts'
import type { AssemblyChoice, AssemblyRecipe } from '../engine/crew/geometry/types.ts'
import { required } from './assertions.ts'
import type { TestContext } from 'node:test'
// Offline synthetic coupons only. Neither the cache nor the caller is
// allowed to edit a project, run an AI session or read an installed shop.
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { z } from 'zod'
import type { Transmission } from '@gltf-transform/extensions'
import { temporary } from './support.ts'
import { Library } from '../engine/library.ts'
import { design } from '../engine/project.ts'
import { prefabTools, prefabResult, prefabBlueprint } from '../engine/crew/prefab/geometry.ts'
import { standardTools, guardStandard } from '../engine/production/standards.ts'
import { preview, register } from '../engine/stock/registry.ts'
import { readGLB } from '../engine/stock/shape.ts'
import { sha } from '../engine/util.ts'

const proof = 'test-controlled-exterior'
const edge = {
  source: 's-1',
  box: [3.25, 385, 1333.5, 55],
  keyPixel: [614.25, 420],
  profile: 'd4-udimm',
  drawings: ['f-1'],
  detail: '从合成样图可见孔口与下沿，板厚使用所附机械基准',
}
const parts = [
  {
    id: 'outer',
    name: '样件镀金外盖',
    kind: 'spreader',
    material: 'gold',
    source: 's-1',
    box: [10, 100, 1320, 280],
    z: 2.8,
    d: 1.2,
    marking: 'PS47',
    detail: '对应测试图中可见金色外轮廓，厚度为估值',
  },
  {
    id: 'guide',
    name: '样件透明盖',
    kind: 'guard',
    material: 'glass',
    source: 's-1',
    box: [10, 20, 1320, 70],
    z: 2.1,
    d: 2,
    angle: -0.001,
    detail: '测试图顶部透明外壳，厚度为估值',
  },
]
const groups = [
  {
    owner: 'outer',
    note: '外盖与样图字框',
    segments: [
      { type: 'plate', corner: 2, bevel: 0.05, finish: { texture: 'brushed', grain: 0.3 } },
      {
        type: 'text',
        at: [0, 0, 0.606],
        size: [8, 2, 0.001],
        text: { source: 's-1', box: [630, 230, 80, 20], label: 'PS47', family: 'engraved' },
      },
    ],
  },
  { owner: 'guide', note: '圆角透明外件', segments: [{ type: 'box', bevel: 0.6 }] },
]
async function workshop(t: TestContext) {
  const tmp = temporary('exterior'),
    lib = new Library(tmp.dir)
  t.after(() => {
    lib.close()
    tmp.dispose()
  })
  const doc = design({
    id: 'preview-sample',
    identity: {
      name: 'Synthetic mechanical coupon',
      manufacturer: 'PartScope Lab',
      sku: 'PS-CB-88',
      variant: 'Synthetic',
      width: 134,
      height: 44,
      depth: 7,
    },
    category: 'ram',
  })
  const svg =
    '<svg width="1340" height="440" xmlns="http://www.w3.org/2000/svg"><rect width="1340" height="440" fill="white"/><rect x="10" y="20" width="1320" height="70" rx="6" fill="#bbeedd"/><rect x="10" y="100" width="1320" height="280" rx="20" fill="#ebbb42"/><text font-size="20" x="630" y="248">PS47</text><path d="M3.25 385h1333.5v55H622v-31a7.75 7.75 0 0 0 -15.5 0v31H3.25z" fill="#333"/></svg>'
  const coupon = svg.replace(
    '</svg>',
    '<g fill="#2e3434"><path d="M3.25 126l6-6h26v265h-32V254h6a13 13 0 0 0 0-26h-6Z"/><path d="M1304.75 120h32v133h-7a13 13 0 0 0 0 26h7v106h-32Z"/></g><circle cx="19.25" cy="150" r="10" fill="#d49658"/><g fill="white"><circle cx="19.25" cy="150" r="6"/><circle cx="1320.75" cy="150" r="6"/></g></svg>',
  )
  const bytes = await sharp(Buffer.from(coupon)).png().toBuffer()
  const source = {
    id: 's-1',
    owner: 'fixture',
    role: 'photo',
    format: 'image',
    view: 'front',
    label: 'Synthetic front',
    width: 1340,
    height: 440,
    hash: lib.put(bytes),
  }
  doc.sources = [
    sampleSource(source.hash, source),
    sampleSource(lib.put(Buffer.from('Synthetic test DDR4 288')), {
      id: 's-2',
      owner: 'maker',
      role: 'drawing',
      format: 'text',
      label: 'Synthetic DDR4 UDIMM 288',
    }),
  ]
  doc.align[source.id] = {
    hash: source.hash,
    width: 134,
    height: 44,
    side: 'front',
    H: [0.1, 0, 0, 0, 0.1, 0, 0, 0, 1],
  }
  doc.facts = [
    sampleFact('f-1', { source: 's-2', field: 'DDR4 UDIMM pins', value: '288', status: 'accepted' }),
  ]
  lib.commit(doc, 0, 'Synthetic sample · software tests only')
  const frames: { bytes: Buffer; parts: FramePart[]; label: string }[] = []
  const run = (role: string) => {
    const tools = new FixtureTools()
    prefabTools(
      sampleJob(lib, doc.id, role, {
        prefab: {
          proof,
          base: proof,
          rev: 1,
          images: [],
          missing: [],
          allowed: [source.id],
          limits: ['局部分件'],
        },
        frame: async (bytes, parts, label) => {
          frames.push({ bytes, parts, label: required(label) })
          return { seq: frames.length }
        },
        tool: tools.strict,
      }),
    )
    const stamp = z.object({ stamp: z.string() })
    const status = stamp.extend({ ok: z.boolean(), issues: z.array(z.string()) })
    const edge = z.object({
      contacts: z.number(),
      axis: z.string(),
      banks: z.array(z.array(z.number())),
      rays: z.number(),
    })
    const rims = z.array(
      z.object({
        owner: z.string(),
        seam: z.unknown(),
        rays: z.number(),
        bores: z.number(),
        slots: z.number(),
        rings: z.number(),
        nominal: z.number(),
      }),
    )
    const report = z.looseObject({
      edge: edge.nullable(),
      rims,
      rays: z.number(),
      asset: z.string(),
      proofs: z.array(z.string()),
      pending: z.array(z.string()),
      printed: z.number(),
    })
    return {
      has: (name: string) => tools.handlers.has(name),
      prefab_state: tools.method('prefab_state', stamp.extend({ parts: z.array(z.unknown()) })),
      prefab_edge: tools.method(
        'prefab_edge',
        stamp.extend({ edge: z.object({ key: z.number(), banks: z.array(z.number()) }) }),
      ),
      prefab_annotate: tools.method('prefab_annotate', status),
      prefab_photo: tools.method('prefab_photo', z.object({ image: z.instanceof(Buffer) })),
      prefab_lock: tools.method('prefab_lock', status),
      prefab_define: tools.method('prefab_define', status),
      prefab_push: tools.method(
        'prefab_push',
        status.extend({
          report,
          image: z.instanceof(Buffer),
          metrics: z.object({
            typography: z.object({
              required: z.array(z.string()),
              confirmed: z.array(z.string()),
              pending: z.array(z.string()),
              unprinted: z.array(z.string()),
            }),
          }),
        }),
      ),
      prefab_imprint: tools.method(
        'prefab_imprint',
        stamp.extend({
          proof: z.string(),
          meta: z.object({
            rows: z.array(z.object({ font: z.string() })),
            asset: z.string(),
          }),
        }),
      ),
      prefab_rim: tools.method(
        'prefab_rim',
        stamp.extend({
          measured: z.object({ join: z.number(), slots: z.array(z.unknown()) }),
          readings: z.array(z.object({ contrast: z.number() })),
          metrics: z.object({ parts: z.number() }).optional(),
        }),
      ),
    }
  }
  return { lib, doc, frames, a: run('annotate'), s: run('stock'), m: run('model') }
}
async function add(lib: Library, id: string, version?: string) {
  const calls = new FixtureTools(),
    job = 'test-exterior-' + id
  standardTools(lib, { allowWrite: true }, calls.tool, job)
  const created = await calls.method(
    'model_standard_generate',
    z.object({ ticket: z.string(), sha256: z.string() }),
  )({ id, version })
  await preview(lib, job, created.ticket)
  const args = {
    ticket: created.ticket,
    expected: created.sha256,
    review: '合成样件校验，核对两面针数、节距、转角',
  }
  await guardStandard(lib, job, args)
  return register(lib, job, args)
}
test('prefabrication uses the real stock pipeline, paired contacts, reverse bank orientation, physical glass and print', async (t) => {
  const { lib, doc, frames, a, s, m } = await workshop(t),
    initial = lib.read(doc.id)
  const stamp = (await a.prefab_state()).stamp
  const slot = await a.prefab_edge({ ...edge, expected: stamp })
  assert.ok(Math.abs(slot.edge.key - 61.425) < 1e-5)
  assert.deepEqual(slot.edge.banks, [67, 77])
  const saved = await a.prefab_annotate({ expected: slot.stamp, parts })
  assert.ok(prefabResult(lib, doc.id, 'annotate', proof).ok)
  assert.equal(prefabResult(lib, doc.id, 'stock', proof).ok, false)
  const stock = await add(lib, edge.profile)
  const items = ['EDGE', 'EDGE_PCB', 'outer', 'guide'].map((owner) => ({
    owner,
    note: '核对实物边缘、方向与尺寸',
    ...(owner === 'EDGE' ? { mode: 'library', key: stock.key } : { mode: 'custom' }),
  }))
  const locked = await s.prefab_lock({ expected: saved.stamp, items })
  assert.ok(locked.ok, JSON.stringify(locked.issues))
  const draft = await m.prefab_define({ expected: locked.stamp, groups })
  assert.equal(draft.ok, false)
  await assert.rejects(m.prefab_push({ expected: draft.stamp, label: '不得拆散', ids: ['EDGE'] }), /成对/)
  const out = await m.prefab_push({ expected: draft.stamp, label: '透光与金指装配复测' })
  assert.ok(out.ok, JSON.stringify(out.issues))
  assert.ok(out.report.edge)
  assert.equal(out.report.edge.contacts, 288)
  assert.equal(out.report.edge.axis, 'Y 180°')
  assert.deepEqual(out.report.edge.banks, [
    [67, 77],
    [67, 77],
  ])
  assert.ok(out.report.edge.rays >= 867)
  assert.ok(out.report.rays > 1000)
  assert.ok(out.image.length > 512)
  assert.equal(frames.length, 1)
  assert.ok(frames[0] != null)
  assert.equal(frames[0].parts.length, 4)
  assert.equal(out.report.asset, sha(frames[0].bytes))
  const { root } = await readGLB(frames[0].bytes)
  assert.ok(
    root
      .listMaterials()
      .some(
        (q) =>
          (q.getExtension<Transmission>('KHR_materials_transmission')?.getTransmissionFactor() ?? 0) > 0.5,
      ),
  )
  assert.ok(out.report.printed > 0)
  const handoff = prefabBlueprint(lib, doc.id, proof)
  assert.equal(handoff.changed, false)
  assert.equal(handoff.reinspect, true)
  assert.equal(handoff.parts.length, 4)
  assert.equal(handoff.bindings.filter((b) => b.asset).length, 1)
  assert.ok(!('receipt' in handoff) && !('model' in handoff) && !('approval' in handoff))
  assert.throws(() => prefabBlueprint(lib, doc.id, 'unrelated'), /范围/)
  assert.deepEqual(lib.read(doc.id), initial)
  assert.equal(prefabResult(lib, doc.id, 'model', proof).ok, true)
  assert.equal(prefabResult(lib, doc.id, 'model', 'other-proof').ok, false)
  t.diagnostic(JSON.stringify(out.report))
})
test('role isolation, stale input, unsupported obscured entities and mismatched key fail closed', async (t) => {
  const { a, s, m, doc, lib } = await workshop(t),
    { stamp } = await a.prefab_state()
  assert.equal(a.has('prefab_push'), false)
  assert.equal(s.has('prefab_edge'), false)
  assert.equal(m.has('prefab_lock'), false)
  await assert.rejects(
    a.prefab_annotate({ expected: stamp, parts: [{ ...parts[0], name: '虚构芯片' }] }),
    /外观/,
  )
  await assert.rejects(a.prefab_annotate({ expected: stamp, parts: [{ ...parts[0], z: -1 }] }), /拍摄侧/)
  await assert.rejects(
    a.prefab_edge({ ...edge, expected: stamp, profile: 'd5-udimm' }),
    /不适用 DDR5 UDIMM 共享卡边/,
  )
  await assert.rejects(a.prefab_edge({ ...edge, expected: stamp, keyPixel: [720, 421] }), /防呆口/)
  await assert.rejects(a.prefab_photo({ source: 's-2' }), /范围/)
  const updated = await a.prefab_annotate({ expected: stamp, parts })
  await assert.rejects(a.prefab_annotate({ expected: stamp, parts }), /版本/)
  const fresh = lib.read(doc.id)
  assert.ok(fresh.doc.align['s-1'] != null)
  fresh.doc.align['s-1'].H[2] = 1
  lib.commit(fresh.doc, 1, 'Recalibrate')
  assert.equal(prefabResult(lib, doc.id, 'annotate', proof).ok, false)
  await assert.rejects(
    s.prefab_lock({
      expected: updated.stamp,
      items: [{ owner: 'outer', mode: 'custom', note: '重新配准后应被拦截' }],
    }),
    /版本/,
  )
  assert.equal((await a.prefab_state()).parts.length, 0)
  assert.equal(prefabBlueprint(lib, doc.id, proof).changed, true)
})

test('DDR5 metrology on independently assembled factory stock, cropped laminate and 180° Y rotation', async (t) => {
  const { build, localKey } = await import('../engine/crew/geometry/build.ts')
  const { inspectAssembly } = await import('../engine/crew/geometry/metrology.ts')
  const { exposedShape, installedEdge } = await import('../engine/crew/prefab/geometry-edge.ts')
  const { lib, doc } = await workshop(t)
  for (const version of ['1.0.0', '1.1.0'] as const) {
    const asset = await add(lib, 'd5-udimm', version)
    const base = samplePart('EDGE_PCB', {
      x: 67,
      y: 41.75,
      w: 133.35,
      h: 4.5,
      d: 1.23,
      physical: true,
      z: 0,
      angle: 0,
      side: 'front',
      kind: 'base',
      material: 'mask',
    })
    const contact = samplePart('EDGE', {
      x: 67,
      y: 42.575,
      w: 127.25,
      h: 2.35,
      d: 1.27,
      physical: true,
      z: 0,
      angle: 180,
      side: 'back',
      kind: 'contact',
      material: 'gold',
    })
    const choices: AssemblyChoice[] = [
      { item: { owner: 'EDGE_PCB', mode: 'custom', note: 'Exposed PCB' }, pose: 'base' },
      {
        item: { owner: 'EDGE', key: asset.key, mode: 'library', note: 'DDR5 edge' },
        pose: 'edge',
        model: asset.model,
        contacts: 288,
        pitch: 0.85,
      },
    ]
    for (const flip of [true, false]) {
      Object.assign(contact, flip ? { angle: 180, side: 'back' } : { angle: 0, side: 'front' })
      const placements = lib.putJSON([{ ...contact, owner: 'EDGE', key: asset.key }])
      const shell: Project = {
        ...doc,
        board: { ...doc.board, mode: 'absent' },
        stock: { format: 'fixture', placements, locks: [asset], digest: 'fixture', owners: [], count: 1 },
      }
      const size: Vector = [134, 44, 7]
      const v = {
        parts: [base, contact],
        size,
        choices,
        edge: {
          profile: 'd5-udimm' as const,
          axis: flip ? 'Y 180°' : 'Y 0°',
          version,
          flip,
          key: flip ? 65.575 : 68.425,
          bottom: 44,
          mask: '#292a2b',
          pitch: 0.85,
          pins: 288,
          banks: flip ? [69, 75] : [75, 69],
        },
      }
      const g = exposedShape(base, v.edge)
      const recipe: AssemblyRecipe = {
        choices,
        groups: [{ ...g, pose: localKey(shell, base, required(choices[0]), g.segments) }],
      }
      const bytes = await build(lib, shell, recipe, v.parts)
      const checked = await inspectAssembly(lib, shell, recipe, bytes, v.parts, false)
      const check = await installedEdge(bytes, v, contact)
      assert.equal(checked.metrics.collisions, 0)
      assert.ok('physical' in check)
      assert.ok(check.physical.key.measured)
      assert.equal(check.physical.key.x, v.edge.key)
      assert.deepEqual(check.physical.banks, v.edge.banks)
      assert.deepEqual(check.observer, { front: v.edge.banks, back: [...v.edge.banks].reverse() })
      assert.equal(check.physical.contacts, 288)
      assert.equal(check.physical.pitch, 0.85)
      assert.ok(check.physical.rays >= 4000)
      t.diagnostic(
        'D5 · ' +
          JSON.stringify({
            version,
            flip,
            banks: check.physical.banks,
            key: check.physical.key.x,
            contacts: check.physical.contacts,
            rays: check.rays,
          }),
      )
    }
  }
})

test('visible wordmark → reproducible split TrueType word glyphs at source spacing, no photograph in the GLB', async (t) => {
  const { lib, doc, frames, a, s, m } = await workshop(t)
  const raw = lib.read(doc.id),
    before = raw.digest
  const st = await a.prefab_state()
  const save = await a.prefab_annotate({
    expected: st.stamp,
    parts: [{ ...parts[0], marking: 'PS|47', typography: 'wordmark' }],
  })
  const lock = await s.prefab_lock({
    expected: save.stamp,
    items: [{ owner: 'outer', mode: 'custom', note: '合成轮廓截面' }],
  })
  assert.ok(groups[0] != null)
  const drawn = await m.prefab_define({
    expected: lock.stamp,
    groups: [{ ...groups[0], segments: [groups[0].segments[0]] }],
  })
  const rows = [
    { label: 'PS', box: [628, 228, 26, 24], threshold: 80 },
    { label: '47', box: [654, 228, 32, 24], threshold: 80 },
  ]
  const preview = await m.prefab_push({ expected: drawn.stamp, label: '等待字标复核' })
  assert.equal(preview.ok, false)
  assert.ok(preview.issues.some((s) => /字标待校/.test(s)))
  assert.ok(required(frames[0]).label.includes('待校字标 1'))
  assert.deepEqual(preview.report.pending, ['outer'])
  assert.equal(prefabResult(lib, doc.id, 'model', proof).ok, false)
  const q = { owner: 'outer', source: 's-1', expected: preview.stamp, rows }
  const see = await m.prefab_imprint(q)
  assert.equal((await m.prefab_state()).stamp, preview.stamp)
  assert.equal(see.meta.rows.length, 2)
  const repeat = await m.prefab_imprint(q)
  assert.equal(see.proof, repeat.proof)
  assert.notEqual(required(see.meta.rows[0]).font, required(see.meta.rows[1]).font)
  await assert.rejects(m.prefab_imprint({ ...q, action: 'apply', proof: drawn.stamp }), /proof/)
  const done = await m.prefab_imprint({ ...q, action: 'apply', proof: see.proof })
  assert.equal(done.proof, see.proof)
  const out = await m.prefab_push({ expected: done.stamp, label: '合字验证' })
  assert.deepEqual(out.report.proofs, [see.proof])
  assert.equal(out.ok, true)
  assert.deepEqual(out.metrics.typography, {
    required: ['outer'],
    confirmed: ['outer'],
    pending: [],
    unprinted: [],
  })
  const { root } = await readGLB(required(frames[1]).bytes)
  const tex = root.listTextures().find((v) => v.getName().startsWith('wordmark-'))
  assert.ok(tex != null)
  const image = required(tex.getImage())
  assert.equal(sha(image), see.meta.asset)
  const pixels = await sharp(image).raw().toBuffer()
  let opaque = 0
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i + 3] === 255) {
      opaque++
      assert.ok(
        Math.abs(required(pixels[i]) - 39) < 2 &&
          Math.abs(required(pixels[i + 1]) - 32) < 2 &&
          Math.abs(required(pixels[i + 2]) - 29) < 2,
      )
    }
  assert.ok(opaque > 2000 && opaque < pixels.length / 8)
  assert.equal(lib.read(doc.id).digest, before)
  assert.equal(required(prefabBlueprint(lib, doc.id, proof).imprints?.[0]).proof, see.proof)
})

test('photographic channel threshold preserves counters and stroke slant and releases registered fonts', async (t) => {
  const { lettering } = await import('../engine/crew/prefab/geometry-trace.ts')
  const { drawWord } = await import('../engine/crew/prefab/geometry-type.ts')
  const { createCanvas, GlobalFonts } = await import('@napi-rs/canvas')
  const w = 300,
    h = 64,
    src = createCanvas(w, h),
    c = src.getContext('2d')
  c.fillStyle = '#ebbc54'
  c.fillRect(0, 0, w, h)
  c.fillStyle = '#222323'
  c.font = '45px "PartScope Slanted"'
  c.fillText('R0BO 29', 10, 48)
  const original = await src.encode('png')
  const params: PrintRow = {
    label: 'R0BO 29',
    ink: '#222323',
    box: [0, 0, w, h],
    channel: 'red',
    polarity: 'dark',
    smooth: 0.2,
    minArea: 0.45,
  }
  const { word, details } = await lettering(original, params)
  const { word: two } = await lettering(original, params)
  assert.equal(two.sha256, word.sha256)
  assert.ok(details.contours >= 11)
  assert.ok(details.points > 90)
  assert.equal(word.font.readUInt32BE(0), 0x00010000)
  const dst = createCanvas(w * 6, h * 6)
  drawWord(dst.getContext('2d'), word, [0, 0, w * 6, h * 6], '#222323')
  assert.equal(GlobalFonts.has(word.family), false)
  const png = await dst.encode('png')
  const actual = await sharp(png).resize(w, h).extractChannel(3).raw().toBuffer()
  const source = await sharp(original).extractChannel(0).raw().toBuffer()
  let foreground = 0,
    rendered = 0,
    intersect = 0
  for (let i = 0; i < source.length; i++) {
    const a = required(source[i]) <= details.threshold,
      b = required(actual[i]) > 127
    foreground += Number(a)
    rendered += Number(b)
    intersect += Number(a && b)
  }
  const f1 = (2 * intersect) / (foreground + rendered)
  t.diagnostic('Synthetic Barlow-BlackItalic · ' + word.contours + ' contours · F1 ' + f1.toFixed(4))
  assert.ok(f1 > 0.972)
  await assert.rejects(lettering(original, { ...params, channel: 'distance' }), /match/)
  await assert.rejects(lettering(original, { ...params, box: [0, 0, 12, 6] }), /对比/)
})

test('visible ends join the measured carrier, reject hidden boards and gauge slots, open holes and optional face lands', async (t) => {
  const { a, s, m, frames, lib, doc } = await workshop(t)
  const before = lib.read(doc.id)
  const first = await a.prefab_edge({ ...edge, expected: (await a.prefab_state()).stamp })
  const left = {
    source: 's-1',
    side: 'left',
    detail: '外缘及上角实测，连接已登记下边原点',
    outline: [
      [3.25, 126],
      [9.25, 120],
      [35.25, 120],
      [35.25, 385],
      [3.25, 385],
    ],
    notches: [{ box: [3.25, 228, 19, 26], detail: '左端边缘圆槽开口可见' }],
    holes: [
      {
        box: [13.25, 144, 12, 12],
        detail: '可见贯穿孔中心与内径',
        ring: { box: [9.25, 140, 20, 20], material: 'copper', detail: '孔的正面外圈有独立铜色边界' },
      },
    ],
  }
  const right = {
    source: 's-1',
    side: 'right',
    detail: '实测右端板耳，未见金属孔环',
    outline: [
      [1304.75, 120],
      [1336.75, 120],
      [1336.75, 385],
      [1304.75, 385],
    ],
    notches: [{ box: [1316.75, 253, 20, 26], detail: '右端卡槽开口和深度' }],
    holes: [{ box: [1314.75, 144, 12, 12], detail: '单个可见通孔且不带环' }],
  }
  const measure = await a.prefab_rim({ ...left, expected: first.stamp, action: 'measure' })
  assert.equal(measure.stamp, first.stamp)
  assert.equal(measure.measured.join, 38.5)
  assert.equal(measure.measured.slots.length, 1)
  assert.ok(required(measure.readings[0]).contrast > 25)
  const flat = {
    box: [13.25, 174, 12, 12],
    detail: '没有字样但声称有铜环',
    ring: { box: [9.25, 170, 20, 20], material: 'gold', detail: '虚构面环必须不予通过' },
  }
  await assert.rejects(a.prefab_rim({ ...left, expected: first.stamp, holes: [flat] }), /阻焊/)
  const detach = left.outline.map(([x, y]) => [x, y === 385 ? 370 : y])
  await assert.rejects(a.prefab_rim({ ...left, expected: first.stamp, outline: detach }), /连续/)
  await assert.rejects(
    a.prefab_rim({
      ...left,
      expected: first.stamp,
      holes: [{ ...left.holes[0], box: [13.25, 226, 12, 12] }],
    }),
    /同心|侵入/,
  )
  const one = await a.prefab_rim({ ...left, expected: first.stamp })
  const two = await a.prefab_rim({ ...right, expected: one.stamp })
  assert.equal(required(two.metrics).parts, 4)
  const covered = { ...parts[0], id: 'plate', marking: '', box: [10, 118, 1320, 260] }
  const saved = await a.prefab_annotate({ parts: [covered], expected: two.stamp })
  const asset = await add(lib, edge.profile)
  const items = ['EDGE', 'EDGE_PCB', 'EDGE_LEFT', 'EDGE_RIGHT', 'plate'].map((owner) => ({
    owner,
    note: '对照原板边与外露段位置',
    ...(owner === 'EDGE' ? { mode: 'library', key: asset.key } : { mode: 'custom' }),
  }))
  const locks = await s.prefab_lock({ expected: saved.stamp, items })
  const group = { owner: 'plate', note: '可见板面遮罩', segments: [{ type: 'plate', corner: 0.25 }] }
  const occluded = await m.prefab_define({ expected: locks.stamp, groups: [group] })
  await assert.rejects(
    m.prefab_push({ expected: occluded.stamp, label: '不应发布隐藏板耳' }),
    /净空不符|通孔|露出段/,
  )
  assert.equal(frames.length, 0)
  const other = await a.prefab_annotate({
    parts: [{ ...covered, box: [38, 118, 1264, 260] }],
    expected: occluded.stamp,
  })
  const ready = await s.prefab_lock({ expected: other.stamp, items: [items.at(-1)] })
  const done = await m.prefab_define({ expected: ready.stamp, groups: [group] })
  await assert.rejects(
    m.prefab_define({ expected: done.stamp, groups: [{ ...group, owner: 'EDGE_RIGHT' }] }),
    /标准件/,
  )
  const out = await m.prefab_push({ expected: done.stamp, label: '开孔与板耳复核' })
  assert.equal(out.ok, true)
  assert.equal(out.report.rims.length, 2)
  assert.deepEqual(
    out.report.rims.map((r) => [r.bores, r.slots, r.rings]),
    [
      [1, 1, 1],
      [1, 1, 0],
    ],
  )
  assert.ok(out.report.rims.every((r) => r.rays > 130 && Math.abs(r.nominal - 1.36) < 0.001))
  assert.equal(frames.length, 1)
  assert.deepEqual(lib.read(doc.id), before)
  t.diagnostic(
    'Visible rim probes ' +
      JSON.stringify(out.report.rims.map(({ owner, seam, rays }) => ({ owner, seam, rays }))),
  )
})
