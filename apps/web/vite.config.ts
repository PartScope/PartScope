import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { defineConfig, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
const file = (value: string) => fileURLToPath(new URL(value, import.meta.url))
export default defineConfig(({ mode }) => {
  const studio = mode === 'studio'
  const proxy = Object.fromEntries(
    ['/api', '/models', '/world', '/thumb', '/manual', '/preview'].map((route) => [
      route,
      {
        target: 'http://127.0.0.1:5241',
        changeOrigin: true,
        configure: (server) =>
          server.on('proxyReq', (req) => {
            if (req.getHeader('origin')) req.setHeader('origin', 'http://127.0.0.1:5241')
          }),
      } satisfies ProxyOptions,
    ]),
  )
  return {
    base: './',
    plugins: [
      react(),
      {
        name: 'partscope:studio-worker',
        generateBundle() {
          if (studio)
            this.emitFile({
              type: 'asset',
              fileName: 'sw.js',
              source: stripTypeScriptTypes(readFileSync(file('src/platform/studio-worker.ts'), 'utf8')),
            })
        },
      },
    ],
    worker: { format: 'es' },
    resolve: {
      dedupe: ['react', 'react-dom', 'three', 'lucide-react'],
      alias: { '@partscope/workshop': studio ? file('../workshop/ui/Embedded.tsx') : file('src/noDesk.tsx') },
    },
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
    build: {
      ...(!studio && {
        rollupOptions: {
          input: { app: file('index.html'), routing: file('routing.html') },
          output: {
            assetFileNames: (asset) =>
              asset.originalFileNames.some((p) => p.replaceAll('\\', '/').includes('cable-lab/media/'))
                ? 'assets/routing-[name]-[hash][extname]'
                : 'assets/[name]-[hash][extname]',
          },
        },
      }),
      outDir: studio ? 'dist' : 'dist-public',
      chunkSizeWarningLimit: 1800,
      target: 'es2022',
      sourcemap: false,
    },
  }
})
