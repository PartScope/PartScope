import { browserBundle } from './browser-bundle.ts'
declare global {
  interface Window {
    qa: Pick<typeof import('./slot-measure.ts'), 'measure'>
  }
}
import { chromium } from 'playwright-core'
import { writeFile } from 'node:fs/promises'
const script = await browserBundle('tools/qa-gold/slot-measure.ts', 'qa')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
  await page.route('**/measure-assembly', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>PartScope geometry fixture</title>',
    }),
  )
  await page.goto(process.env.QA_ROOT || 'http://127.0.0.1:5230/measure-assembly')
  await page.addScriptTag({ content: script })
  const opt: Parameters<typeof import('./slot-measure.ts').measure>[0] = {
    config: {
      board: 'rog-crosshair-x670e-gene',
      cpu: 'cpu',
      memory: 'kvr56u46bs8-16',
      drive: 's990-2tb-bare',
      gpu: 'waterforce',
      cooler: 'v8-ace-3dhp',
      psu: 'fsp-hydro-ti-pro-1000w',
      chassis: 'masterframe-400-mesh-gold',
      omitCard: false,
      psuMount: '3a',
      hideWires: true,
      coolerTurn: 0,
      rotors: [
        ['cooler', 'front', 'v8-ace-3dhp', 'masterfan-a120-gold', 1],
        ['cooler', 'rear', 'v8-ace-3dhp', 'masterfan-a120-gold', 1],
      ],
    },
    ids: process.argv.slice(3),
  }
  if (!opt.ids.length) opt.ids = ['waterforce', 'geforce-rtx-5070-fe', 'gpu', 'noctua4080', 'pro6000']
  const result = await page.evaluate((opt) => window.qa.measure(opt), opt)
  await writeFile(process.argv[2] || 'slot-probe.json', JSON.stringify(result, null, 2))
  for (const [id, { face, error, parts, flange }] of Object.entries(result))
    console.log(id, face, error, Object.keys(parts).slice(0, 4), flange.length)
} finally {
  await browser.close()
}
