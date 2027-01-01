import { browserBundle } from './browser-bundle.ts'
declare global {
  interface Window {
    meshQA: Pick<typeof import('./mesh-sample.ts'), 'audit'>
  }
}
import { chromium } from 'playwright-core'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
const origin = process.env.PS_URL || 'http://127.0.0.1:5230/'
const out = process.env.PS_QA || 'storage/checks/installed'
const ids = process.argv.slice(2)
import { loadProducts } from './catalog.ts'
const products = await loadProducts(origin + 'models/catalog.json')
const script = await browserBundle('tools/qa-gold/mesh-sample.ts', 'meshQA')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
type Sample = Awaited<ReturnType<typeof import('./mesh-sample.ts').audit>>
const records: (Omit<Sample, 'shading'> | { id: string; compact: boolean; errors: string[] })[] = []
await mkdir(out, { recursive: true })
try {
  for (const p of products) {
    if (ids.length && !ids.includes(p.id)) continue
    for (const compact of p.fitUrl && process.env.PS_FULL_ONLY !== '1' ? [false, true] : [false]) {
      const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
      try {
        await page.route('**/model-inspect', (r) =>
          r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>PartScope geometry</title>' }),
        )
        await page.goto(origin + 'model-inspect')
        await page.addScriptTag({ content: script })
        const info = await page.evaluate(({ id, compact }) => window.meshQA.audit(id, compact), {
          id: p.id,
          compact,
        })
        await writeFile(
          join(out, p.id + (compact ? '-compact' : '') + '.json'),
          JSON.stringify(info, null, 1),
        )
        const { shading: _shading, ...summary } = info
        records.push(summary)
        console.log(
          p.id,
          compact ? 'compact' : 'full',
          info.triangles,
          info.errors.length,
          info.joints.length,
        )
      } catch (error) {
        records.push({ id: p.id, compact, errors: [String(error)] })
        console.log('FAILED', p.id, String(error).slice(0, 170))
      } finally {
        await page.close()
      }
    }
  }
} finally {
  await browser.close()
  await writeFile(join(out, 'report.json'), JSON.stringify(records, null, 2))
}
const failed = records.filter((q) => q.errors.length)
console.log(records.length + ' assembly loads, ' + failed.length + ' with errors')
if (failed.length) process.exitCode = 1
