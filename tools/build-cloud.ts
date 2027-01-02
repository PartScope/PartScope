// SPDX-License-Identifier: AGPL-3.0-only
// An isolated static build. No model library, database, or workshop is opened.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { registryURL } from '../packages/renderer/src/remote.ts'

const web = fileURLToPath(new URL('../apps/web/', import.meta.url))
export const out = join(
  web,
  process.env.PS_COMMUNITY_PREVIEW === '1' ? '.tmp/community-static' : 'dist-public',
)
const registry = registryURL(
  process.env.PARTSCOPE_CATALOG || 'https://partscope-models.madtom.us/catalog.json',
)
const revision = () => {
  const value = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA
  if (value && /^[0-9a-f]{40}$/.test(value)) return value
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: web,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}
process.env.VITE_PARTSCOPE_CATALOG = registry
process.env.VITE_PARTSCOPE_REVISION = revision()
// Independent downloads stay static. Pages can serve a single server route.
const community = process.env.PARTSCOPE_COMMUNITY === '1'
process.env.VITE_PARTSCOPE_COMMUNITY = community ? '1' : '0'
await build({
  root: web,
  mode: 'public',
  envDir: false,
  build: { outDir: out, license: { fileName: 'THIRD-PARTY.md' } },
})
copyFileSync(new URL('../LICENSE', import.meta.url), join(out, 'LICENSE.txt'))
writeFileSync(
  join(out, 'NOTICE.md'),
  readFileSync(new URL('../NOTICE.md', import.meta.url), 'utf8')
    .replaceAll('](LICENSE)', '](LICENSE.txt)')
    .replace('`LICENSE`', '`LICENSE.txt`'),
)
writeFileSync(
  join(out, 'remote.json'),
  JSON.stringify({ registry, revision: process.env.VITE_PARTSCOPE_REVISION }) + '\n',
)
writeFileSync(
  join(out, '404.html'),
  '<!doctype html><meta charset="utf-8"><title>PartScope</title><h1>404</h1><a href="/">PartScope</a>',
)
writeFileSync(
  join(out, '_headers'),
  `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/sw.js
  Cache-Control: no-cache, must-revalidate
/remote.json
  Cache-Control: no-cache, must-revalidate
/release.json
  Cache-Control: no-store
/index.html
  Cache-Control: no-cache, must-revalidate
/
  Cache-Control: no-cache, must-revalidate
`,
)
function inventory() {
  return readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(out, join(e.parentPath, e.name)).split(sep).join('/'))
    .sort()
}
const entries = inventory().filter((p) => !['_headers', 'sw.js', '404.html', 'release.json'].includes(p))
const hash = createHash('sha256')
for (const path of entries) {
  if (!/^(assets\/[\w.-]+|[\w.-]+)$/.test(path)) throw Error('Unexpected public file ' + path)
  hash.update(path).update(readFileSync(join(out, path)))
}
const generation = hash.digest('hex').slice(0, 18)
// Identify the actual bundle, including rebuilds with different feature flags at one commit.
// Keep the tiny probe outside the offline shell. Only the document knows which UI it loaded.
const index = join(out, 'index.html')
writeFileSync(
  index,
  readFileSync(index, 'utf8').replace(
    '</head>',
    `<meta name="partscope-release" content="${generation}"/>\n</head>`,
  ),
)
writeFileSync(join(out, 'release.json'), JSON.stringify({ generation }) + '\n')
const worker = fileURLToPath(new URL('cloud-worker.ts', import.meta.url))
await build({
  configFile: false,
  publicDir: false,
  envDir: false,
  root: web,
  define: {
    __CLOUD__: JSON.stringify({
      generation,
      registry,
      // Sample data loads only when someone opens the separate routing page.
      entries: entries
        .filter((p) => p !== 'routing.html' && !p.startsWith('assets/routing-'))
        .map((p) => (p === 'index.html' ? './' : './' + p)),
    }),
  },
  build: {
    outDir: out,
    emptyOutDir: false,
    target: 'es2022',
    lib: { entry: worker, formats: ['iife'], name: 'PartScopeOffline', fileName: () => 'sw.js' },
  },
})
if (community)
  writeFileSync(
    join(out, '_routes.json'),
    JSON.stringify({ version: 1, include: ['/api/community'], exclude: [] }) + '\n',
  )
const files = inventory()
if (files.length > 20000 || files.some((p) => statSync(join(out, p)).size > 25 * 1024 * 1024))
  throw Error('Cloudflare Pages Free static limits exceeded')
console.log('PartScope', generation, files.length, 'files, remote catalog:', registry)
