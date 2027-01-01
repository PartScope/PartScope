import { rolldown } from 'rolldown'
import { fileURLToPath } from 'node:url'
const path = (file: string) => fileURLToPath(new URL('../reader/' + file, import.meta.url))
const build = await rolldown({ input: path('reader.ts'), platform: 'browser' })
try {
  await build.write({ file: path('player.js'), format: 'iife', minify: true })
} finally {
  await build.close()
}
