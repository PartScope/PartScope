import { z } from 'zod'
import { required } from './assertions.ts'
// No server, library or worker. Browser requests are fulfilled from memory.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { build, normalizePath } from 'vite'
import { currentTasks, recipients, queueProgress, needsReview, tier, stageLink } from '../ui/crewWorkflow.ts'
import { failureStatus } from '../ui/MessageStatus.ts'

const names = {
  collect: '资料与尺寸',
  layout: '配准与标注',
  build: '公共件建模与预览',
  deliver: '复核与交付',
  model: '模型装配',
  identify: '身份核对',
  teardown: '拆解取证',
  donorModel: '授权样板装配',
}
const phases = Object.fromEntries(
  Object.entries(names).map(([role, label], i) => [
    role,
    {
      label,
      work: '核对' + label,
      partial: role === 'donorModel',
      deps: i > 0 && i < 4 ? [Object.keys(names)[i - 1]] : [],
    },
  ]),
)
const steps = ['collect', 'layout', 'build', 'deliver']
const at = '2026-01-02T12:36:00Z'
const delivery = {
  level: 'L2',
  title: '外观与接口模型',
  token: 'fixture',
  scope: '正面与外露接口，未观察到背面布局。',
  revision: 72,
  parts: 284,
  triangles: 512238,
  created: at,
  reviewRequired: true,
  warnings: [
    { code: 'view', message: '缺少同版本背面实拍，内部结构待核实。' },
    { code: 'case', message: '外壳右侧为估算厚度，需补同版侧面实测。' },
  ],
}
const make = <D>(index: number, state: string, sequence: string[], d: D) => {
  const key = 'run-' + index,
    id = 'fixture-' + index
  const tasks = Object.fromEntries(
    steps
      .map(
        (role, i) =>
          [
            role,
            {
              role,
              state: sequence[i] ?? 'queued',
              issues: sequence[i] === 'blocked' ? ['缺少同版背面与散热器底部实拍。'] : [],
              calls: 5,
              attempts: i + 1,
            },
          ] as const,
      )
      .reverse(),
  )
  return {
    workflow: 4,
    key,
    id,
    rev: 74,
    state,
    tasks,
    created: at,
    delivery: d,
    name: '测试工单 ' + index + ' · Graphics Reference 6080 Studio Edition',
    model: '本机工作流',
    timeline: {
      items: [
        { id: 'history', role: 'teardown', kind: 'issue', at, text: '历史图像不完整' },
        {
          id: 'text',
          role: 'collect',
          kind: 'done',
          at,
          text: '已找到同型号的产品规格页，外观尺寸与机械图一致。',
        },
        { id: 'frame', role: 'build', kind: 'frame', at, text: '散热器、接口与外罩', detail: { seq: 7 } },
      ],
    },
    chat: {
      items: [
        {
          id: 'message',
          at,
          note: '帮我确认显示接口与外壳的间隙。',
          answer: '已记录，外轮廓与安装点已对齐。背面细节还要补一张同版本的照片。',
          mode: 'ask',
          state: 'done',
        },
      ],
    },
    events: [],
    usage: { output: 300 },
    count: sequence.filter((s) => s === 'done').length,
    total: 4,
    ready: [],
    running: steps.filter((r) => required(tasks[r]).state === 'running'),
    last: '已保存当前步骤',
    seat: state === 'running' ? { slot: 1, since: at } : null,
    validation: {
      issues: [],
      assembly: 'waiting',
      comparison: Array.from({ length: 8 }, (_, i) => ({ view: i })),
      machine: 'waiting',
      passed: 0,
    },
  }
}
const blocked = make(1, 'blocked', ['done', 'done', 'done', 'blocked'], delivery)
Object.assign(blocked, { donor: { scope: 'old branch' }, prefab: { done: 1, total: 4 } })
const running = make(2, 'running', ['done', 'running', 'queued', 'queued'], null)
const review = make(3, 'review', ['done', 'done', 'done', 'done'], {
  ...delivery,
  level: 'L3',
  warnings: [],
  preview: '/api/crew/run-3/stage-view?token=custom',
  download: '/api/crew/run-3/stage-pack?token=custom',
})
const legacy = {
  ...make(4, 'paused', [], { token: 'archive', facts: 7, scope: '资料备份' }),
  workflow: undefined,
  total: 13,
  tasks: { model: { role: 'model', state: 'done', issues: [], attempts: 2 } },
}
const signed = make(5, 'signed', ['done', 'done', 'done', 'done'], {
  ...delivery,
  level: 'L1',
  reviewRequired: false,
})
const migrated = make(6, 'paused', ['done', 'done', 'blocked', 'queued'], {
  hash: 'model',
  modelRev: 52,
  at,
  token: 'old',
  scope: '已检入装配',
  parts: 8,
})
assert.ok(migrated.timeline.items[0] != null)
Object.assign(migrated.timeline.items[0], { role: 'build', legacyRole: 'model' })
const rows = [blocked, running, review, legacy, signed, migrated]
const catalog = {
  orders: rows.map(({ tasks: _tasks, timeline: _timeline, chat: _chat, ...row }) => row),
  capacity: 8,
  seats: 1,
  seatCapacity: 8,
  phases,
}
assert.deepEqual(
  currentTasks(blocked).map((t) => t.role),
  steps,
)
assert.deepEqual(
  recipients(running, phases).map((t) => t.role),
  steps,
)
assert.equal(needsReview(blocked), true)
assert.equal(needsReview(signed), false)
for (const state of ['running', 'queued']) {
  const active = { ...running, state, delivery }
  assert.equal(needsReview(active), false)
  assert.equal(tier(active), 'L2')
  assert.ok(stageLink(active, 'pack'))
}
assert.equal(tier(legacy), '')
assert.equal(queueProgress(blocked), '3 / 4')
assert.equal(queueProgress(legacy), '')
assert.equal(stageLink(blocked, 'view'), '/api/crew/run-1/stage-view?token=fixture')
assert.equal(stageLink(review, 'pack'), review.delivery.download)
assert.equal(failureStatus(blocked, { kind: 'issue', role: 'teardown' }).past, true)

const key = 'workshop-ui-entry'
const entry = normalizePath(fileURLToPath(new URL('../ui/Embedded.tsx', import.meta.url)))
const module =
  'import React from "react";import {createRoot} from "react-dom/client";import Embedded from ' +
  JSON.stringify(entry) +
  ';createRoot(document.getElementById("test-root")).render(React.createElement(Embedded))'
const bundle = await build({
  root: fileURLToPath(new URL('..', import.meta.url)),
  mode: 'studio',
  configFile: false,
  publicDir: false,
  envFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: key,
      resolveId: (id: string) => (id === key ? key : null),
      load: (id: string) => (id === key ? module : null),
    },
  ],
  build: { write: false, minify: false, target: 'es2022', rollupOptions: { input: key } },
})
assert.ok('output' in bundle)
const assets = new Map(bundle.output.map((q) => ['/' + q.fileName, q]))
const styles = bundle.output
  .filter((q) => q.fileName.endsWith('.css'))
  .map((q) => '<link rel="stylesheet" href="/' + q.fileName + '">')
  .join('')
const script = required(bundle.output.find((q) => q.type === 'chunk' && q.isEntry)).fileName
const html =
  '<!DOCTYPE html><html lang="zh-CN"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  styles +
  '<body style="margin:0"><div id="test-root" style="height:100dvh"></div><script type="module" src="/' +
  script +
  '"></script></body></html>'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const origin = 'https://workshop.invalid'
const refused: string[] = [],
  posts: Record<string, unknown>[] = [],
  errors: string[] = []
try {
  const ctx = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
    offline: true,
  })
  await ctx.addInitScript(() => {
    Object.defineProperty(window, 'EventSource', {
      value: class {
        constructor() {
          Reflect.set(window, 'mockStream', this)
        }
        close() {}
      },
    })
  })
  await ctx.route('**/*', async (route) => {
    const request = route.request(),
      u = new URL(request.url()),
      path = u.pathname
    if (u.origin === origin) {
      if (request.method() === 'POST' && /^\/api\/crew\/run-\d+\/chat$/.test(path)) {
        posts.push({ ...z.record(z.string(), z.unknown()).parse(request.postDataJSON()), path })
        return route.fulfill({ json: { id: 'synthetic', delivery: 'queued' } })
      }
      if (request.method() === 'GET') {
        if (path === '/') return route.fulfill({ contentType: 'text/html;charset=utf-8', body: html })
        if (assets.has(path)) {
          const f = required(assets.get(path))
          return route.fulfill({
            contentType: f.type === 'chunk' ? 'application/javascript' : 'text/css',
            body: f.type === 'chunk' ? f.code : Buffer.from(f.source),
          })
        }
        if (path === '/api/bootstrap')
          return route.fulfill({
            json: {
              projects: rows.map((p) => ({ id: p.id, name: p.name })),
              policy: {},
              recipes: {},
              samples: [],
            },
          })
        if (path === '/api/crew') return route.fulfill({ json: catalog })
        const ticket = rows.find((r) => path === '/api/crew/' + r.key)
        if (ticket) return route.fulfill({ json: ticket })
        if (path.endsWith('/history'))
          return route.fulfill({
            json: { starts: 3, retries: 0, returns: 0, advances: 2, frames: 4, repeated: [] },
          })
        if (path.endsWith('/stage-versions'))
          return route.fulfill({
            json: {
              versions: [
                { token: 'fixture', rev: 72, parts: 284, at },
                { token: 'archive', rev: 50, at },
              ],
            },
          })
        if (path.endsWith('/stage-view'))
          return route.fulfill({ contentType: 'text/html', body: '<p>Mock model</p>' })
      }
    }
    refused.push(request.method() + ' ' + u.href)
    return route.abort()
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(5200)
  page.on('pageerror', (e) => errors.push(e.message))
  const loc = (s: string) => page.locator(s)
  const shot = async (name: string) => {
    if (process.argv.includes('--inspect'))
      console.log(
        'SCREEN ' + name + ' ' + (await page.screenshot({ type: 'jpeg', quality: 76 })).toString('base64'),
      )
  }
  const enter = async (num: number) => {
    await page.goto(origin + '/#workshop/crew/run-' + num, { waitUntil: 'domcontentloaded' })
    await loc('.cc-head')
      .filter({ hasText: '测试工单 ' + num })
      .waitFor()
  }
  const check = async (width: number, height: number) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    for (const sel of [
      '.crew',
      '.cc-room',
      '.cc-head',
      '.cc-compose',
      '.cc-scroll',
      '.wf-path',
      '.wf-delivery',
    ]) {
      const el = loc(sel)
      if (!(await el.count())) continue
      const size = await el.evaluate((s) => [
        s.clientWidth,
        s.scrollWidth,
        s.clientHeight,
        s.getBoundingClientRect().bottom,
      ])
      assert.ok(required(size[1]) <= required(size[0]) + 1, sel + ' overflow at ' + width + ' ' + size)
      assert.ok(
        required(size[2]) > 0 && required(size[3]) <= required(height) + 1,
        sel + ' unreachable at ' + width + ' ' + size,
      )
    }
  }
  try {
    await enter(1)
    assert.equal(await loc('.wf-path button').count(), 4)
    assert.equal(await loc('.cc-reference').count(), 0)
    assert.equal(await loc('.cc-history').count(), 1)
    assert.equal(await loc('.wf-note').textContent(), '待人工复检2')
    assert.equal(await loc('.cc-head [data-status]').getAttribute('data-status'), 'blocked')
    assert.equal(await loc('.cc-head a[aria-label=实时预览]').getAttribute('href'), '#live/fixture-1')
    assert.equal(
      await loc('.cw-list [aria-current]')
        .innerText()
        .then((t) => t.includes('3 / 4')),
      true,
    )
    assert.equal((await loc('.cw-list').innerText()).includes('/ 13'), false)
    await loc('.cw-meter .seatEntry').click()
    assert.equal(await loc('.seatDialog[open] .seatRow').count(), 8)
    await loc('.seatDialog[open] [aria-label="关闭工位设置"]').click()
    await check(1440, 900)
    await shot('desktop')
    await loc('.wf-repair summary').click()
    await loc('.wf-repair').getByText('在对话中补充').click()
    assert.equal(await page.getByLabel('收件工位').inputValue(), 'deliver')
    assert.equal(await page.getByLabel('消息意图').inputValue(), 'edit')
    await loc('.wf-repair summary').click()
    await loc('.wf-note').click()
    const notes = loc('.wf-sheet')
    assert.equal(await notes.locator('li').count(), 2)
    assert.equal(await notes.getByText('查看证据').getAttribute('href'), '#workshop/fixture-1/sources')
    await notes.locator('.cc-stage-open').click()
    await loc('.stage-reader iframe').waitFor()
    assert.equal(await loc('.stage-reader iframe').getAttribute('src'), stageLink(blocked, 'view'))
    await page.getByLabel('切换保存版本').selectOption('archive')
    assert.equal(
      await loc('.stage-reader iframe').getAttribute('src'),
      '/api/crew/run-1/stage-view?token=archive',
    )
    await page.getByLabel('关闭阶段交付').click()
    await loc('.stage-reader').waitFor({ state: 'hidden' })
    await page.getByLabel('关闭交付说明').click()
    await loc('.wf-path [data-step=build] button').click()
    await loc('.cw-step[data-role=build] [aria-expanded=true]').waitFor()
    assert.equal(await loc('.cw-step').count(), 4)
    await shot('drawer')
    await loc('.cw-step[data-role=build] .wf-return').click()
    const target = page.getByLabel('收件工位'),
      mode = page.getByLabel('消息意图')
    assert.equal(await target.inputValue(), 'build')
    assert.equal(await mode.inputValue(), 'edit')
    assert.match(required(await loc('.cc-intent').textContent()), /重开/)
    assert.equal(posts.length, 0)
    const send = async (note: string, expected: Record<string, unknown>) => {
      const n = posts.length
      await loc('.cc-compose textarea').fill(note)
      await loc('.cc-send').click()
      await page.waitForFunction(
        () =>
          document
            .querySelector('.ps-native')
            ?.shadowRoot?.querySelector<HTMLTextAreaElement>('.cc-compose textarea')?.value === '',
      )
      assert.equal(posts.length, n + 1)
      for (const [key, value] of Object.entries(expected)) assert.equal(required(posts.at(-1))[key], value)
    }
    await send('示例问题', { target: 'build', mode: 'edit', restart: true, path: '/api/crew/run-1/chat' })
    await mode.selectOption('ask')
    await send('请仅解释差异', { mode: 'ask', restart: false })
    await page.getByLabel('筛选建模工单').selectOption('review')
    assert.equal(await loc('.cw-list>a').count(), 2)
    await page.getByLabel('筛选建模工单').selectOption('preview')
    assert.equal(await loc('.cw-list>a').count(), 4)
    await page.getByLabel('筛选建模工单').selectOption('all')
    for (const [w, h] of [
      [1130, 780],
      [903, 700],
      [730, 650],
      [645, 700],
      [501, 780],
      [390, 844],
      [360, 680],
      [320, 640],
      [720, 400],
    ] as const) {
      await check(w, h)
      assert.ok(w != null)
      if ([390, 320].includes(w)) await shot('mobile-' + w)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await loc('.wf-first').click()
    await notes.waitFor()
    await shot('notes')
    await page.keyboard.press('Escape')
    await loc('.cc-navButton').click()
    await loc('.cw-list a[href$="run-2"]').click()
    await loc('.cc-head').filter({ hasText: '测试工单 2' }).waitFor()
    assert.deepEqual(
      await target.locator('option').evaluateAll((list) =>
        list.map((o) => {
          if (!(o instanceof HTMLOptionElement)) throw Error('Expected option')
          return o.value
        }),
      ),
      ['', ...steps],
    )
    assert.equal(await loc('.wf-delivery').count(), 0)
    assert.equal(
      await loc('.wf-path [aria-current=step]')
        .getAttribute('title')
        .then((x) => required(x).includes('配准与标注')),
      true,
    )
    await send('请核对长度', { mode: 'auto', target: '', restart: false })
    await target.selectOption('deliver')
    await mode.selectOption('edit')
    assert.match(required(await loc('.cc-intent').textContent()), /排队/)
    await send('交付前请核对背面', {
      target: 'deliver',
      mode: 'edit',
      restart: false,
      path: '/api/crew/run-2/chat',
    })
    await enter(3)
    await check(390, 844)
    await shot('review')
    await loc('.wf-note').click()
    assert.equal(await notes.getByText('验收对照').getAttribute('href'), '#workshop/fixture-3/review')
    assert.equal(await notes.locator('[download]').getAttribute('href'), review.delivery.download)
    await page.keyboard.press('Escape')
    await enter(4)
    assert.equal(await loc('.wf-path,.wf-delivery').count(), 0)
    assert.equal(await loc('.cc-head .cc-stage-open').textContent(), '阶段交付')
    assert.deepEqual(
      await target.locator('option').evaluateAll((list) =>
        list.map((o) => {
          if (!(o instanceof HTMLOptionElement)) throw Error('Expected option')
          return o.value
        }),
      ),
      ['', 'model'],
    )
    await enter(5)
    assert.equal(await mode.locator('[value=edit]').count(), 0)
    await check(320, 640)
    await enter(6)
    assert.match(required(await loc('.cc-history summary').textContent()), /模型装配.*历史记录/)
    assert.match(required(await loc('.wf-delivery').textContent()), /已检入装配r52/)
    assert.equal(await loc('.wf-delivery .wf-note').textContent(), '交付说明')
    await check(320, 640)
    await loc('.wf-path [data-step=build] button').click()
    await loc('.wf-return').click()
    await check(320, 640)
    await shot('narrow-feedback')
    assert.equal(await target.inputValue(), 'build')
    assert.deepEqual(errors, [])
    assert.deepEqual(refused, [])
    console.log(
      'PASS 4 roles, legacy, 8 seats, live, level preview, review, simulated feedback and narrow layouts',
    )
  } catch (e) {
    console.log('ERRORS', errors, refused)
    await shot('failure')
    throw e
  }
} finally {
  await browser.close()
}
