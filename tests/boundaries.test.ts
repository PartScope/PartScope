import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { projectRoot } from '@partscope/store'
const code = /\.(?:tsx?|mjs|jsx?)$/
test('shared runtime packages do not depend on an app, product tree, or migration input', async () => {
  for (const key of ['contract', 'fit', 'renderer', 'store', 'publisher']) {
    const src = join(projectRoot, 'packages', key, 'src')
    for (const f of (await readdir(src, { recursive: true })).filter((file) => code.test(file))) {
      const body = await readFile(join(src, f), 'utf8')
      for (const [, spec] of body.matchAll(/(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
        assert.doesNotMatch(
          spec!,
          /^(?:@partscope\/(?:web|api|workshop)\b)|(?:^|\/)(?:apps|tools\/migrate|products|library)\//,
          f,
        )
      }
    }
  }
})
test('public graphics folder ships no standalone product models', async () => {
  const files = await readdir(join(projectRoot, 'apps/web/public'), { recursive: true })
  assert.deepEqual(
    files.filter((f) => /\.(?:glb|gltf|psmodel|sqlite|step)\b/i.test(f)),
    [],
  )
})
