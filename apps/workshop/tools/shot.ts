import { chromium } from 'playwright-core'
import { boot } from '../server.ts'
import { mkdirSync } from 'node:fs'
const [views, width, height] = process.argv.slice(2)
if (!views) throw Error('Missing list of views')
const viewport = { width: Number(width) || 1520, height: Number(height) || 900 }
const s = await boot({ port: 0, dir: '../../storage/workshop', verbose: true, loadExamples: false })
const b = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11', '--force_high_performance_gpu'],
})
const p = await b.newPage({ viewport, reducedMotion: 'reduce' })
p.on('pageerror', (e) => console.log('PAGE', e.message.slice(0, 400)))
p.on('response', (r) => {
  if (r.status() >= 400) console.log('RESP', r.status(), r.url().slice(0, 150))
})
p.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text().slice(0, 300))
})
mkdirSync('../qa', { recursive: true })
try {
  for (const hash of views.split(',')) {
    await p.goto(s.url + '/#' + hash)
    await p.waitForTimeout(/model|review/.test(hash) ? 3700 : 720)
    await p.screenshot({
      path: '../qa/' + hash.replace(/[^a-z0-9_.-]/gi, '-') + '-' + viewport.width + '.png',
    })
  }
} finally {
  await b.close()
  await s.close()
}
