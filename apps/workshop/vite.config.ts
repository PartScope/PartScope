import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
export default defineConfig({
  root: 'ui',
  base: './',
  plugins: [react()],
  build: { outDir: resolve('web'), emptyOutDir: true, chunkSizeWarningLimit: 1600, assetsInlineLimit: 2048 },
})
