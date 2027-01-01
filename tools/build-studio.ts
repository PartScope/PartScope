// An open SPA may request an old lazy chunk hours after a deploy. Publish
// dependencies first, switch the entry page last and keep previous chunks.
import { build } from 'vite'
import { setTimeout as wait } from 'node:timers/promises'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, mkdtemp, readFile, writeFile, readdir, rename, rm } from 'node:fs/promises'
// A running preview, antivirus or browser may briefly hold a Windows
// mapping for a fixed-name file (e.g. the HDR environment). Reusing the
// identical installed file is safe. Never unlink a file being served.
async function swap(from: string, to: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !('code' in error) ||
        typeof error.code !== 'string' ||
        !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)
      )
        throw error
      const existing = await readFile(to).catch(() => null)
      if (existing && existing.equals(await readFile(from))) return
      if (attempt >= 7) throw error
      await wait(25 * 2 ** attempt)
    }
  }
}
const web = fileURLToPath(new URL('../apps/web/', import.meta.url))
const tmp = join(web, '.tmp'),
  dest = join(web, 'dist')
await mkdir(tmp, { recursive: true })
const fresh = await mkdtemp(join(tmp, 'studio-'))
try {
  await build({ root: web, mode: 'studio', build: { outDir: fresh } })
  const files = (await readdir(fresh, { recursive: true, withFileTypes: true }))
    .filter((row) => row.isFile())
    .map((row) =>
      join(row.parentPath, row.name)
        .slice(fresh.length + 1)
        .split(sep)
        .join('/'),
    )
  if (!files.includes('index.html') || !files.some((f) => f.endsWith('.js')))
    throw Error('Build is incomplete')
  const html = await readFile(join(fresh, 'index.html'), 'utf8')
  for (const [, entry] of html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g))
    if (!entry || !files.includes(entry)) throw Error('Missing ' + entry)
  await writeFile(join(fresh, 'release-files.json'), JSON.stringify(files.sort()))
  for (const file of files.filter((f) => f !== 'index.html').concat('index.html')) {
    const to = join(dest, file)
    await mkdir(dirname(to), { recursive: true })
    await swap(join(fresh, file), to)
  }
  await swap(join(fresh, 'release-files.json'), join(tmp, 'release-files.json'))
} finally {
  await rm(fresh, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
}
