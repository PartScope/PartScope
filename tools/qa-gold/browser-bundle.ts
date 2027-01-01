import { build } from 'vite'

export async function browserBundle(entry: string, name: string) {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    mode: 'studio',
    build: {
      write: false,
      minify: false,
      lib: { entry, name, formats: ['iife'] },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  })
  const bundle = Array.isArray(result) ? result[0] : result
  if (!bundle || !('output' in bundle)) throw Error('No bundle for ' + entry)
  const chunk = bundle.output.find((o) => o.type === 'chunk')
  if (!chunk) throw Error('No script chunk for ' + entry)
  return chunk.code
}
