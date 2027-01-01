import { stripTypeScriptTypes } from 'node:module'
import { ModelStore, projectRoot } from '@partscope/store'
import { readFile, writeFile, readdir, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
const dir = join(projectRoot, 'apps/web/dist-public')
const store = new ModelStore()
try {
  const catalog = await store.snapshot(join(dir, 'models'))
  const files: Record<string, number> = {}
  for (const name of (await readdir(dir, { recursive: true })).sort()) {
    const path = name.split(sep).join('/')
    const info = await stat(join(dir, name))
    if (!info.isFile() || path === 'sw.js') continue
    if (/(^|\/)(private|local|workshop|products|\.stage)\/|\.sqlite|\.map$/.test(path))
      throw Error('不应公开的资源 ' + path)
    files[path] = info.size
  }
  const tag = 'ps1-' + catalog.revision + '-' + Date.now()
  const template = await readFile(join(projectRoot, 'tools/offline-worker.ts'), 'utf8')
  await writeFile(
    join(dir, 'sw.js'),
    'const generation=' +
      JSON.stringify(tag) +
      ', entries=' +
      JSON.stringify(files) +
      ';\n' +
      stripTypeScriptTypes(template),
  )
  console.log(
    '公开站 · ' +
      catalog.products.length +
      ' 款 · ' +
      Object.keys(files).length +
      ' 个文件 · ' +
      (Object.values(files).reduce((s, b) => s + b, 0) / 1048576).toFixed(1) +
      ' MiB',
  )
} finally {
  store.close()
}
