import { samplePart, sampleSource } from './project-fixtures.ts'
import type { Source } from '../engine/project-types.ts'
import type { AnnotationData } from '../ui/AnnotationMap.ts'
import type { AnnotationSource } from '../engine/crew/view-types.ts'
import type { PreviewState, PreviewImage } from './annotation-ui-runner.ts'
import { required } from './assertions.ts'
import type { Page, Locator } from 'playwright-core'
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { design } from '../engine/project.ts'
import { sha } from '../engine/util.ts'
import { preview } from './annotation-ui-runner.ts'
import { focusBox, nearest, prepareAnnotations } from '../ui/AnnotationMap.ts'

type TestSource = Source & Partial<AnnotationSource> & { side: string }
type TestData = AnnotationData & {
  schema: string
  id: string
  rev: number
  version: string
  digest: string
  proof: string
  order: { key: string; version: number; state: string; running: string[] }
  issues: string[]
  missing: string[]
  donor?: AnnotationData & { version: string; digest: string; proof: string }
}
async function fixture() {
  const sources: TestSource[] = []
  const doc = {
    ...design({
      id: 'ui-survey',
      category: 'gpu',
      identity: {
        name: 'Optical reference coupon',
        manufacturer: 'PartScope Lab',
        sku: 'Lab-87',
        width: 100,
        height: 60,
        depth: 8,
      },
    }),
    sources,
  }
  const photos = new Map<string, Buffer<ArrayBuffer>>()
  for (const side of ['front', 'back']) {
    const bytes = await sharp({
      create: { width: 1000, height: 600, channels: 3, background: side === 'front' ? '#38413b' : '#382e3b' },
    })
      .png()
      .toBuffer()
    const id = 's-' + side,
      hash = sha(bytes)
    photos.set(id, bytes)
    doc.sources.push({
      ...sampleSource(hash, {
        id,
        label: side + ' fixture',
        role: 'photo',
        format: 'image',
        width: 1000,
        height: 600,
      }),
      side,
    })
    doc.align[id] = {
      hash,
      side,
      width: 100,
      height: 60,
      H: side === 'front' ? [0.1, 0, 0, 0, 0.1, 0, 0, 0, 1] : [-0.1, 0, 100, 0, 0.1, 0, 0, 0, 1],
      inverse: side === 'front' ? [10, 0, 0, 0, 10, 0, 0, 0, 1] : [-10, 0, 1000, 0, 10, 0, 0, 0, 1],
    }
  }
  const point = (id: string, label: string, x: number, y: number, side = 'front') => ({
    id,
    label,
    category: 'part',
    side,
    source: 's-' + side,
    px: [x, y],
    mm: [(side === 'front' ? x : 1000 - x) / 10, y / 10],
    box: null,
    radius: null,
    size: null,
    rotation: null,
  })
  const data: TestData = {
    schema: 'PartScope/annotations/1',
    id: doc.id,
    rev: 7,
    version: 'version-one',
    digest: 'placement-abc',
    proof: 'basis-original',
    kind: 'cell',
    state: 'current',
    order: { key: 'run-123', version: 41, state: 'ready', running: [] },
    issues: [],
    missing: [],
    sources: doc.sources,
    parts: [
      point('core', '测试核心', 500, 300),
      ...Array.from({ length: 52 }, (_, i) =>
        point('C' + i, '贴片电容 ' + i, 50 + (i % 13) * 65, 30 + Math.floor(i / 13) * 48),
      ),
      { ...point('behind-17', '背面存储', 600, 255, 'back'), note: '只记录中心，参考 REF-17' },
    ],
    zones: [{ ...point('drill', '固定孔', 630, 480), category: 'zone', note: '半径约 2 mm，范围未核实' }],
  }
  return { doc, data, image: (s: PreviewImage) => required(photos.get(s.id)) }
}

test('registered pixels are authoritative and unmeasured regions stay point-only', async () => {
  const { doc, data } = await fixture()
  const map = prepareAnnotations(doc, data)
  assert.deepEqual(map.lost, [])
  assert.deepEqual(
    map.images.map((q) => [q.side, q.parts, q.zones]),
    [
      ['front', 53, 1],
      ['back', 1, 0],
    ],
  )
  assert.deepEqual(required(map.rows.find((q) => q.id === 'behind-17')).px, [600, 255])
  assert.equal(required(map.rows.at(-1)).corners, undefined)
  assert.equal(required(nearest(map.rows, [630, 480], 0.5)).id, 'drill')
  assert.equal(nearest(map.rows, [660, 480], 0.5), undefined)
  assert.equal(focusBox(required(map.images[0]), required(map.rows[0])).w, 320)
  const p = data.parts.at(-1)
  assert.ok(p != null)
  p.px = null
  p.size = [4, 6]
  p.rotation = 90
  const z = data.zones[0]
  assert.ok(z != null)
  z.radius = 2
  z.px = null
  const stable = prepareAnnotations(doc, data)
  assert.deepEqual(stable.lost, [])
  assert.equal(required(stable.rows.at(-1)?.corners).length, 48)
  assert.ok(Math.abs(required(stable.rows.at(-1)).px[0] - 630) < 1e-5)
  const behind = stable.rows.find((q) => q.id === 'behind-17')
  assert.ok(behind != null)
  assert.ok(Math.abs(behind.px[0] - 600) < 1e-5)
  assert.ok(Math.abs(required(behind.frame).w - 60) < 1e-5)
  assert.equal(required(nearest([behind], [623, 255], 5)).id, 'behind-17')
  assert.deepEqual(prepareAnnotations(doc, { ...data, state: 'stale' }).lost, ['behind-17', 'drill'])
  z.px = [630, 480]
  const revoked = structuredClone(doc)
  assert.ok(revoked.sources[1] != null)
  revoked.sources[1].hash = 'new'
  assert.deepEqual(prepareAnnotations(revoked, data).lost, ['behind-17'])
  assert.ok(revoked.sources[0] != null)
  revoked.sources[0].quarantine = 'revoked'
  assert.equal(prepareAnnotations(revoked, data).rows.length, 0)
})

const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))),
      ),
  )
const fit = async (page: Page) => {
  await frames(page)
  return parseFloat(await page.locator('.annPhoto .planeNav span').innerText())
}
const btn = (page: Page | Locator, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })
const marker = (page: Page, id: string) => page.locator('[data-marker="' + id + '"][aria-pressed=true]')
const safeSession = (state: PreviewState) => {
  assert.deepEqual(state.errors, [])
  assert.deepEqual(state.refused, [])
}

test(
  'real workshop tab supports mouse-only targeting, both faces, evidence, filters, refresh and drawer',
  { timeout: 60000 },
  async () => {
    const source = await fixture()
    const { data } = source
    await preview({
      ...source,
      visit: async (page: Page, state) => {
        assert.equal(await page.locator('.annRows [data-marker]').count(), 48)
        assert.match(await page.locator('.annInspector header').innerText(), /只读/)
        await page.locator('.annPhoto canvas').click()
        await marker(page, 'core').waitFor()
        assert.ok((await fit(page)) > 2)
        await btn(page, '适应窗口').click()
        assert.equal(await fit(page), 1)
        await btn(page, '下一页标注').click()
        assert.equal(await page.locator('.annRows [data-marker]').count(), 6)
        const search = page.locator('.annSearch input')
        await search.fill('behind-17')
        await search.press('Enter')
        await marker(page, 'behind-17').waitFor()
        await page.locator('.annOverlay').waitFor({ state: 'hidden' })
        assert.match(await page.locator('.annPhotoChoice button[aria-pressed=true]').innerText(), /背面/)
        assert.ok((await fit(page)) > 2)
        await btn(page, '查看依据').click()
        const modal = page.locator('.annProvenance')
        const detail = await modal.innerText()
        for (const s of [
          '600 , 255 px',
          '40 , 25.5 mm',
          'version-one',
          'placement-abc',
          'basis-original',
          'REF-17',
        ])
          assert.ok(detail.includes(s), s)
        await page.keyboard.press('Escape')
        await modal.waitFor({ state: 'hidden' })
        state.data = {
          ...data,
          version: 'version-two',
          parts: [...data.parts, { ...required(data.parts[1]), id: 'addition' }],
        }
        await btn(page, '刷新工位标注').click()
        await page.locator('.annotationModes small').filter({ hasText: '56' }).waitFor()
        assert.equal(await search.inputValue(), 'behind-17')
        await marker(page, 'behind-17').waitFor()
        await page.locator('.annRibbon button').filter({ hasText: '清除筛选' }).click()
        await btn(page.locator('.annPhotoChoice'), /^正面/).click()
        await page.locator('.annLayers button').filter({ hasText: '禁区' }).click()
        assert.equal(await page.locator('.annRows [data-marker]').count(), 1)
        await page.locator('[data-marker=drill]').click()
        assert.match(await page.locator('.annSelection').innerText(), /固定孔/)
        await btn(page, '只看原片').click()
        await btn(page, '显示工位标注').click()
        await page.locator('.annLayers button').filter({ hasText: '全部' }).click()
        await btn(page, /手工清单/).click()
        await btn(page, '新增零件').click()
        await page.locator('dialog[open]').waitFor()
        await page.keyboard.press('Escape')
        await btn(page, /^工位标注/).click()
        await page.setViewportSize({ width: 390, height: 790 })
        await btn(page, '搜索与清单').click()
        await search.fill('REF-17')
        await page.locator('[data-marker=behind-17]').click()
        await page.locator('.annLocator').waitFor()
        for (const sel of ['.annDesk', '.annLayers', '.annTools']) {
          const overflow = await page.locator(sel).evaluate((e) => e.scrollWidth - e.clientWidth)
          assert.ok(overflow <= 1, sel + ' overflows by ' + overflow)
        }
        state.stale = true
        await btn(page, '刷新工位标注').click()
        await page.locator('.annAlert').filter({ hasText: '工单修订已更新' }).waitFor()
        state.stale = false
        state.rev = 8
        state.data = { ...state.data, version: 'version-three', rev: 8 }
        await btn(page, '刷新工位标注').click()
        await page.locator('.annVersion b').filter({ hasText: 'r8' }).waitFor()
        await page.locator('.annAlert').waitFor({ state: 'hidden' })
        await page.locator('.annLocator').filter({ hasText: 'behind-17' }).waitFor()
        safeSession(state)
      },
    })
  },
)

test(
  'a manual BOM keeps priority and is never replaced by the read-only worker',
  { timeout: 60000 },
  async () => {
    const source = await fixture()
    source.doc.bom.parts.push(
      samplePart('M1', {
        name: '人工确认',
        kind: 'other',
        side: 'front',
        x: 10,
        y: 20,
        z: 0.2,
        w: 8,
        h: 6,
        d: 0.4,
        angle: 0,
        material: 'mask',
      }),
    )
    await preview({
      ...source,
      visit: async (page: Page, state) => {
        await page.locator('.assemblyWork').waitFor()
        await btn(page, /^工位标注/).waitFor()
        assert.match(await page.locator('.bomList').innerText(), /人工确认/)
        await btn(page, /^工位标注/).click()
        await page.locator('.annRows').waitFor()
        await btn(page, /手工清单/).click()
        assert.equal(await page.locator('.bomList button').count(), 1)
        safeSession(state)
      },
    })
  },
)

test('a first worker result does not dismiss an open manual form', { timeout: 60000 }, async () => {
  const source = await fixture(),
    data = source.data
  source.data = { ...data, version: 'none', kind: 'none', state: 'empty', sources: [], parts: [], zones: [] }
  await preview({
    ...source,
    visit: async (page: Page, state) => {
      await btn(page, '新增零件').click()
      await page.locator('dialog[open]').waitFor()
      state.data = data
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await page.locator('.annotationModes').waitFor()
      assert.equal(await page.locator('dialog[open]').count(), 1)
      await page.keyboard.press('Escape')
      await btn(page, /^工位标注/).click()
      await page.locator('.annRows').waitFor()
      safeSession(state)
    },
  })
})

test(
  'a donor uses an independent authorized photograph and never projects onto the target',
  { timeout: 60000 },
  async () => {
    const source = await fixture()
    const { data, doc } = source
    const aux = { ...required(doc.sources[1]), id: 'sample-b', label: '分离的测试样板' }
    const row = {
      ...required(data.parts[0]),
      id: 'DNR_TEST',
      label: '推断示例',
      source: aux.id,
      sourceHash: aux.hash,
      px: [230, 125],
      side: 'back',
    }
    data.kind = 'prefab'
    data.state = 'draft'
    data.donor = {
      kind: 'donor',
      level: 'inferred',
      state: 'draft',
      proof: 'sample-proof',
      digest: 'sample-digest',
      version: 'sample-version',
      sources: [aux],
      parts: [row],
      zones: [],
    }
    const sample = { ...data.donor, order: data.order }
    assert.equal(required(prepareAnnotations(doc, sample).rows[0]).px[0], 230)
    assert.equal(prepareAnnotations(doc, { ...sample, parts: [{ ...row, px: null }] }).rows.length, 0)
    assert.equal(prepareAnnotations(doc, { ...sample, level: 'verified' }).rows.length, 0)
    assert.equal(prepareAnnotations(doc, { ...sample, order: { key: '../tools' } }).rows.length, 0)
    assert.equal(
      prepareAnnotations(doc, { ...sample, parts: [{ ...row, sourceHash: 'other' }] }).rows.length,
      0,
    )
    assert.equal(prepareAnnotations(doc, { ...sample, state: 'stale' }).rows.length, 0)
    await preview({
      ...source,
      image: (s) => source.image(s === aux ? required(doc.sources[1]) : s),
      visit: async (page: Page, state) => {
        assert.equal(await page.locator('[data-marker=DNR_TEST]').count(), 0)
        await btn(page, /^授权参照/).click()
        await page.locator('.annDonor').waitFor()
        await page.locator('[data-marker=DNR_TEST]').click()
        await page.locator('.annRibbon').waitFor()
        assert.equal(await page.locator('[data-marker=core]').count(), 0)
        assert.ok(state.requests.includes('/api/crew/run-123/donor-image'))
        await btn(page, '查看依据').click()
        assert.equal(await btn(page, '检查配准').count(), 0)
        assert.match(await page.locator('.annProvenance').innerText(), /推定中心/)
        await page.keyboard.press('Escape')
        await btn(page, /^工位标注/).click()
        await page.locator('[data-marker=core]').waitFor()
        assert.equal(await page.locator('[data-marker=DNR_TEST]').count(), 0)
        safeSession(state)
      },
    })
  },
)

async function gallery() {
  const base = await fixture(),
    { data, doc } = base
  const source = required(doc.sources[0])
  for (const p of [...data.parts, ...data.zones])
    p.sourceHash = required(doc.sources.find((s) => s.id === p.source)).hash
  doc.sources.forEach((s) => {
    s.mode = 'native'
    s.photoState = 'measured'
    s.category = s.side
    s.role = 'photo'
    s.view = s.side
    s.thumb = 'yes'
    s.display = s.hash
  })
  const lookup = new Map<string, Buffer>()
  const gallery: [string, string, string][] = [
    ['relocated', 'projection', 'front'],
    ['macro', 'measurement', 'detail'],
    ['free', 'reference', 'bare'],
    ...Array.from({ length: 16 }, (_, n): [string, string, string] => ['free-' + n, 'reference', 'angle']),
  ]
  for (const [i, [id, mode, view]] of gallery.entries()) {
    const bytes = await sharp({
      create: { width: 1000, height: 600, channels: 3, background: { r: 31 + i * 7, g: 70, b: 66 } },
    })
      .png()
      .toBuffer()
    const hash = sha(bytes),
      s = {
        ...source,
        id,
        hash,
        display: hash,
        label: '证据 ' + id,
        mode,
        view,
        category: view === 'detail' ? 'detail' : 'teardown',
        role: 'teardown',
        side: 'front',
        photoState:
          mode === 'projection'
            ? 'projection'
            : mode === 'measurement'
              ? 'measured'
              : id === 'free'
                ? 'deferred'
                : 'pending',
        viewNote: id === 'free' ? '该角度缺少标定依据' : '',
        canProject: mode === 'projection',
        registered: mode !== 'reference',
      }
    doc.sources.push(s)
    lookup.set(id, bytes)
    if (mode === 'projection') doc.align[id] = { ...required(doc.align[source.id]), hash }
  }
  const record = (id: string, type: string, source: string, mode: string, px: number[]) => ({
    id,
    type,
    source,
    sourceHash: required(doc.sources.find((s) => s.id === source)).hash,
    mode,
    px,
    verified: true,
    note: '独立依据 ' + source,
  })
  assert.ok(source != null)
  data.observations = [
    {
      ...record('core', 'parts', 'relocated', 'projection', [355, 250]),
      from: source.id,
      fromHash: source.hash,
      fromPx: [500, 300],
    },
    { ...record('core', 'parts', 'macro', 'measurement', [320, 272]), box: [280, 220, 80, 104] },
    { ...record('aux-1', 'aux', 'macro', 'measurement', [100, 590]), label: '独立量测' },
  ]
  return { ...base, image: (s: PreviewImage) => lookup.get(s.id) || base.image(s) }
}
test('only document-bound independent samples may overlay alternate views', async () => {
  const { doc, data } = await gallery()
  const m = prepareAnnotations(doc, data)
  assert.equal(m.images.length, 21)
  assert.equal(m.rows.length, 55)
  assert.equal(m.independent.length, 1)
  assert.deepEqual(m.lost, [])
  assert.equal(required(m.rows[0]?.views).length, 3)
  const placement = required(m.photos.get('relocated')).entries[0]
  assert.ok(placement != null)
  assert.deepEqual(placement.px, [355, 250])
  assert.equal(placement.mode, 'projection')
  assert.equal(required(m.photos.get('macro')?.entries[0]?.frame).w, 80)
  assert.equal(required(m.photos.get('macro')?.entries[1]).mm, null)
  assert.equal(required(m.photos.get('free')).entries.length, 0)
  const o = required(data.observations?.[0])
  const noPixel = { ...o }
  Object.assign(noPixel, { px: null })
  const forced = [
    { ...o, source: 'free', sourceHash: required(doc.sources.find((q) => q.id === 'free')).hash },
    { ...o, verified: false },
    { ...o, sourceHash: sha('wrong') },
    noPixel,
    { ...o, from: 's-back' },
    { ...o, fromHash: sha('unrelated') },
    { ...o, fromPx: [500, 302] },
  ]
  const modified = prepareAnnotations(doc, { ...data, observations: forced })
  assert.equal(modified.images.length, 21)
  assert.equal(modified.lost.length, 7)
  assert.equal(required(modified.photos.get('relocated')).index.size, 0)
  assert.equal(required(modified.photos.get('free')).entries.length, 0)
  assert.equal(
    required(prepareAnnotations(doc, { ...data, state: 'stale' }).photos.get('macro')).index.size,
    0,
  )
})
test(
  'mouse-only filmstrip retains selection, compares different coordinates and leaves an uncalibrated photo clear',
  { timeout: 60000 },
  async () => {
    const source = await gallery()
    await preview({
      ...source,
      visit: async (page: Page, state) => {
        const panel = (mode: string) => page.locator('[data-pane=A][data-evidence=' + mode + ']')
        const thumbnail = (id: string) => page.locator('[data-photo=' + id + ']')
        await panel('native').waitFor()
        const phase = page.getByRole('combobox', { name: '按照片工位进度筛选' })
        await phase.selectOption('projection')
        await panel('projection').waitFor()
        assert.equal(await page.locator('.annTrack img').count(), 1)
        await phase.selectOption('deferred')
        await panel('reference').waitFor()
        assert.match(required(await page.locator('.annChoose').getAttribute('title')), /缺少标定依据/)
        await phase.selectOption('')
        await page.locator('[data-photo=s-front]').click()
        await panel('native').waitFor()
        assert.ok((await page.locator('.annTrack img').count()) <= 9)
        await btn(page, '下一组照片').click()
        assert.equal(await thumbnail('s-front').count(), 0)
        await btn(page, '上一组照片').click()
        await thumbnail('s-front').waitFor()
        await page.locator('[data-marker=core]').click()
        await thumbnail('relocated').click()
        await panel('projection').waitFor()
        await marker(page, 'core').waitFor()
        assert.ok((await fit(page)) > 2)
        await btn(page, '查看依据').click()
        assert.match(await page.locator('.annProvenance').innerText(), /355 , 250 px/)
        await page.keyboard.press('Escape')
        await btn(page, '设为对照 证据 macro').click()
        await page.locator('[data-pane=B][data-evidence=measurement] .annLocator').waitFor()
        await btn(page, '交换主图与对照图').click()
        await panel('measurement').waitFor()
        await btn(page, '结束对照').click()
        await thumbnail('free').click()
        await panel('reference').waitFor()
        await page.locator('.annReturn').waitFor()
        assert.equal(await page.locator('.annLocator').count(), 0)
        assert.match(await page.locator('.annSelection').innerText(), /core/)
        await btn(page, '放大').click()
        assert.ok((await fit(page)) > 1)
        await btn(page, '查看标注来源与版本').click()
        assert.equal(await btn(page, '检查配准').count(), 0)
        assert.doesNotMatch(await page.locator('.annProvenance').innerText(), /原片位置/)
        await page.keyboard.press('Escape')
        await page.locator('.annReturn').click()
        await panel('native').waitFor()
        await btn(page, /有关联/).click()
        assert.equal(await page.locator('.annTrack img').count(), 3)
        await btn(page, '下一张照片').click()
        await panel('measurement').or(panel('projection')).waitFor()
        await btn(page, /局部/).click()
        await panel('measurement').waitFor()
        await page.locator('.annLayers button').filter({ hasText: '量测' }).click()
        await page.locator('[data-marker=aux-1]').click()
        assert.match(await page.locator('.annMeasure').innerText(), /590 px/)
        assert.equal(await page.locator('.annRows [data-marker]').count(), 1)
        assert.ok(state.photos.some((t) => t.thumb))
        assert.ok(
          state.photos.every(
            (t) => t.hash === required(source.doc.sources.find((q) => q.id === t.id)).display,
          ),
        )
        await btn(page, '并排对照').click()
        for (const width of [1024, 730, 390, 320]) {
          await page.setViewportSize({ width, height: 790 })
          await frames(page)
          for (const sel of ['.annLayers', '.annTools', '.annDeck', '.annDesk', '.annTrack']) {
            const dx = await page.locator(sel).evaluate((e) => e.scrollWidth - e.clientWidth)
            assert.ok(dx <= 1, sel + ' width ' + width + ' overflow ' + dx)
          }
        }
        await btn(page, '收起缩略图').click()
        assert.equal(await page.locator('.annTrack').count(), 0)
        await btn(page, '展开缩略图').click()
        safeSession(state)
      },
    })
  },
)

test(
  're-registration leaves the photos usable, hides previous positions and restores a surviving selection',
  { timeout: 60000 },
  async () => {
    const source = await gallery()
    const { data, doc } = source
    const refreshing = {
      ...data,
      rebasing: true,
      version: 'rebasing',
      state: 'draft',
      sources: data.sources.map((s) => ({ ...s, photoState: 'recheck', photoLabel: '待重审' })),
    }
    const old = prepareAnnotations(doc, refreshing)
    assert.equal(old.rows.length, 0)
    assert.equal(old.independent.length, 0)
    assert.ok(old.images.every((s) => !s.index.size))
    await preview({
      ...source,
      visit: async (page: Page, state) => {
        await page.locator('[data-marker=core]').click()
        state.data = refreshing
        await btn(page, '刷新工位标注').click()
        await page.locator('.annAlert').filter({ hasText: '旧点位已隐藏' }).waitFor()
        assert.equal(await page.locator('[data-marker]').count(), 0)
        assert.equal(await page.locator('.annLocator').count(), 0)
        await btn(page, '并排对照').click()
        await page.locator('[data-pane=B][data-evidence=reference] .annRibbon').waitFor()
        await btn(page, '结束对照').click()
        state.data = { ...data, version: 'refreshed' }
        await btn(page, '刷新工位标注').click()
        await marker(page, 'core').waitFor()
        await page.locator('.annLocator').waitFor()
        safeSession(state)
      },
    })
  },
)
