import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
export default defineConfig(({ mode }) => {
  const dedicated = mode === 'board' || mode === 'unify'
  const site = resolve(
    process.env.PS_SITE_SOURCE ||
      (existsSync('../web/src/features/atlas/Stage.tsx') ? '../web' : '../PartScope'),
    'src',
  )
  return {
    root: 'player',
    base: './',
    publicDir: false,
    resolve: { alias: { '@site': site }, dedupe: ['react', 'react-dom', 'three', 'lucide-react'] },
    plugins: dedicated
      ? [
          {
            name: 'partscope-board',
            enforce: 'pre',
            resolveId(spec: string, from: string) {
              if (
                from &&
                from.replaceAll('\\', '/').startsWith(site.replaceAll('\\', '/')) &&
                (['./boards/index.ts', './viewer.ts'].includes(spec) ||
                  (spec === './index.ts' && from.endsWith('package-view.ts')))
              )
                return resolve('player/standalone-shim.ts')
              return null
            },
            transformIndexHtml: {
              order: 'pre',
              handler: (html: string) =>
                html
                  .replace('./entry.ts', './board.tsx')
                  .replace('content="light"', 'content="dark"')
                  .replace('#106a72', '#131519')
                  .replace('PartScope · 产品检视', 'PartScope · 主板图鉴')
                  .replace(
                    /<main id="page">[\s\S]*?<\/main>/,
                    '<div id="page"><div class="boot">正在打开模型…</div></div>',
                  ),
            },
          },
        ]
      : [],
    build: {
      outDir: resolve(dedicated ? 'board-dist' : 'player-dist'),
      emptyOutDir: true,
      chunkSizeWarningLimit: 1600,
      assetsInlineLimit: 2048,
    },
  }
})
