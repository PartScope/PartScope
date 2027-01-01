import assert from 'node:assert/strict'
import test from 'node:test'
import { Script } from 'node:vm'
import { renderReviewPage } from '../apps/workshop/tools/ps-review.ts'

test('offline review contains a runnable TypeScript client, two locales and inert data', () => {
  const title = '</script><script>throw new Error("unsafe")</script>'
  const page = renderReviewPage({
    at: '2026-01-01T08:00:00Z',
    home: 'http://localhost/#workshop/crew',
    rows: [
      {
        slot: 1,
        id: 'fixture',
        name: 'Offline model',
        brand: undefined,
        sku: undefined,
        category: 'board',
        frame: 0,
        state: 'assigned',
        references: 0,
        live: '#live/fixture',
        chat: '#workshop/crew/fixture',
        issue: 'Awaiting a frame or recheck',
        issueKey: 'review.waiting',
      },
    ],
    media: {},
    extra: [{ title, text: 'Review', link: null }],
  })
  assert.doesNotMatch(page, /\/\*REVIEW_(?:DATA|SCRIPT)\*\//)
  assert.ok(!page.includes(title))
  const script = page.match(/<script type="module">([^]*?)<\/script>/)?.[1]
  assert.ok(script)
  assert.doesNotThrow(() => new Script(script))
  const record = page.match(/<script type="application\/json" id="records">([^]*?)<\/script>/)?.[1]
  assert.ok(record)
  const parsed: unknown = JSON.parse(record)
  assert.ok(parsed && typeof parsed === 'object' && 'extra' in parsed)
  assert.deepEqual(parsed.extra, [{ title, text: 'Review', link: null }])
  assert.match(record, /Model review/)
  assert.match(record, /模型复核/)
})
