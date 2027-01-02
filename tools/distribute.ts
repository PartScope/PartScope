import { stripTypeScriptTypes } from 'node:module'
import { createWriteStream } from 'node:fs'
import { readFile, stat, mkdir, readdir, rename } from 'node:fs/promises'
import { join, resolve, basename, dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { pipeline } from 'node:stream/promises'
import { randomUUID } from 'node:crypto'
import yazl from 'yazl'
import brands from '../apps/web/src/branding/brands.json' with { type: 'json' }
import { ModelStore, projectRoot } from '@partscope/store'

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    prepared: { type: 'string' },
    library: { type: 'string' },
    deliveries: { type: 'string' },
  },
})
const selected = positionals[0]
const names = {
  source: 'PartScope-Source',
  win: 'PartScope-Windows-x64',
  site: 'PartScope-Web',
  packages: 'PartScope-Models',
}
if (!selected || !Object.hasOwn(names, selected)) throw Error('Select source, win, site or packages')
const type = selected as keyof typeof names
const output = resolve(opts.out || join(projectRoot, 'storage', 'releases'), names[type] + '.zip')
const json = async (p: string): Promise<unknown> => JSON.parse(await readFile(p, 'utf8'))
const archive = new Map<string, Buffer | string>()
function enqueue(path: string, source: Buffer | string) {
  const key = names[type] + '/' + path
  if (
    !path ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.split('/').some((p) => p === '..' || p === '.env.local' || p === '.env' || p === '.git')
  )
    throw Error('Unexpected path ' + path)
  if (archive.has(key)) throw Error('Duplicate file ' + key)
  archive.set(key, source)
}
const command = (input: string) => Buffer.from(input.replace(/\r?\n/g, '\r\n'))
async function file(path: string, src = join(projectRoot, path)) {
  if (!(await stat(src)).isFile()) throw Error('Expected a regular file ' + path)
  enqueue(path, path.endsWith('.cmd') ? command(await readFile(src, 'utf8')) : src)
}
async function addGuide(stem: string) {
  for (const suffix of ['', '.zh-CN']) {
    let text = await readFile(join(projectRoot, 'docs', stem + suffix + '.md'), 'utf8')
    for (const ext of ['.md', '.zh-CN.md']) {
      text = text
        .replaceAll('](' + stem + ext + ')', '](README' + ext + ')')
        .replaceAll(
          '](processors' + ext + ')',
          '](https://github.com/PartScope/PartScope/blob/main/docs/processors' + ext + ')',
        )
    }
    enqueue('README' + suffix + '.md', Buffer.from(text))
  }
}
async function walk(
  from: string,
  to: string,
  exclude: (path: string, name: string) => boolean = () => false,
) {
  const rows = (await readdir(from, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))
  for (const row of rows) {
    const target = to ? to + '/' + row.name : row.name
    if (exclude(target, row.name) || row.isSymbolicLink()) continue
    const src = join(from, row.name)
    if (row.isDirectory()) await walk(src, target, exclude)
    else if (row.isFile()) await file(target, src)
  }
}
const publicMarks = new Set(Object.values(brands).map((mark) => 'apps/web/src/branding/marks/' + mark.file))
const sourceExclusions = (path: string, base: string) =>
  [
    '.tmp',
    '.git',
    '.codex',
    '.npmrc',
    'private',
    'secrets',
    'sandbox',
    '.vite',
    '.wrangler',
    '__pycache__',
    'node_modules',
    'storage',
    'coverage',
    '.cache',
    'dist-public',
    'dist',
    '.DS_Store',
    'Thumbs.db',
  ].includes(base) ||
  /^(?:\.(?:env|dev\.vars)(?:\..*)?|id_(?:ed25519|rsa))$/i.test(base) ||
  /\.(?:pyc|log|sqlite.*|bak|tmp|pem|key|p12|pfx|jks|kdbx)$/i.test(base) ||
  (path.startsWith('apps/web/src/branding/marks/') && !publicMarks.has(path)) ||
  /^apps\/workshop\/(?:lib\/type\/marks|products|work|web|player-dist|board-dist|reader\/player\.js)(?:$|\/)/.test(
    path,
  )
if (type === 'source' || type === 'win') {
  for (const rel of ['apps', 'functions', 'packages', 'tools', 'docs', 'tests', '.github', '.agents'])
    await walk(join(projectRoot, rel), rel, sourceExclusions)
  for (const rel of [
    'README.md',
    'README.zh-CN.md',
    'AGENTS.md',
    'LICENSE',
    'NOTICE.md',
    'CONTRIBUTING.md',
    'CONTRIBUTING.zh-CN.md',
    'SECURITY.md',
    '.node-version',
    '.gitattributes',
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    '.editorconfig',
    '.gitignore',
    '.env.example',
    '.prettierrc.json',
    'start.cmd',
    'model.cmd',
  ])
    await file(rel)
}
if (type === 'win') {
  if (!opts.prepared || !opts.library) throw Error('Windows requires --prepared and --library')
  const prep = resolve(opts.prepared),
    libPath = resolve(opts.library)
  const links: Record<string, string> = {}
  for (const family of ['packages', 'apps', 'tools']) {
    const dirs = await readdir(join(projectRoot, family), { withFileTypes: true })
    for (const d of dirs.filter((d) => d.isDirectory() && d.name !== 'node_modules')) {
      const path = family + '/' + d.name
      const m = await json(join(projectRoot, path, 'package.json')).catch(() => null)
      if (
        !m ||
        typeof m !== 'object' ||
        !('name' in m) ||
        typeof m.name !== 'string' ||
        !m.name.startsWith('@partscope/')
      )
        continue
      links[m.name.slice(11)] = path
      const nested = join(path, 'node_modules')
      if (await stat(join(prep, nested)).catch(() => null))
        await walk(join(prep, nested), path + '/node_modules')
    }
  }
  if (!links.store || !links.workshop) throw Error('Local workspaces unavailable')
  await walk(join(prep, 'node_modules'), 'node_modules', (_, name) =>
    ['.bin', '@partscope', '.package-lock.json'].includes(name),
  )
  await file('runtime/node.exe', join(prep, 'runtime/node.exe'))
  await file('runtime/LICENSE.txt', join(prep, 'runtime/LICENSE.txt'))
  enqueue('runtime/workspaces.json', Buffer.from(JSON.stringify(links, null, 2)))
  const modelStore = new ModelStore(libPath)
  try {
    const inventory = modelStore.inventory()
    const publicItems = modelStore.catalog('static').products
    if (
      inventory.items.length !== publicItems.length ||
      inventory.items.some((p) => p.scope !== 'public' || p.releases.length !== 1)
    )
      throw Error('Use a clean public import')
    for (const item of inventory.items) {
      const manifest = modelStore.files(item.id)
      if (manifest.files.some((f) => f.path.startsWith('private/')))
        throw Error('Use sanitized public packages only')
      const rel = 'library/public/' + manifest.category + '/' + manifest.id + '/' + manifest.version + '/'
      for (const part of ['manifest.json', ...manifest.files.map((f) => f.path)])
        await file(rel + part, join(modelStore.location(manifest), part))
    }
  } finally {
    modelStore.close()
  }
  if (await stat(join(libPath, 'index.sqlite-wal')).catch(() => null))
    throw Error('Close writers before distributing')
  await file('library/index.sqlite', join(libPath, 'index.sqlite'))
  for (const rel of ['web', 'player-dist', 'board-dist'])
    await walk(join(projectRoot, 'apps/workshop', rel), 'apps/workshop/' + rel)
  await file('apps/workshop/reader/player.js')
  const files = await json(join(projectRoot, 'apps/web/.tmp/release-files.json'))
  if (!Array.isArray(files)) throw Error('Invalid release list')
  for (const rel of files as unknown[]) {
    if (typeof rel !== 'string') throw Error('Invalid release path')
    await file('apps/web/dist/' + rel)
  }
}
if (type === 'site') {
  await file('LICENSE')
  await file('NOTICE.md')
  await walk(join(projectRoot, 'apps/web/dist-public'), 'site')
  enqueue(
    'serve.mjs',
    Buffer.from(stripTypeScriptTypes(await readFile(join(projectRoot, 'tools/static-server.ts'), 'utf8'))),
  )
  enqueue('start.cmd', command('@echo off\ncd /d "%~dp0"\nnode serve.mjs 5231\nif errorlevel 1 pause\n'))
  await addGuide('public-site')
}
if (type === 'packages') {
  const dir = resolve(opts.deliveries || join(projectRoot, 'deliveries'))
  await walk(dir, '', (path) => path.includes('.') && !path.endsWith('.psmodel') && path !== 'catalog.json')
  await addGuide('install-models')
}
await mkdir(dirname(output), { recursive: true })
const tmp = join(dirname(output), '.' + randomUUID() + '.tmp')
const zip = new yazl.ZipFile()
const done = pipeline(zip.outputStream, createWriteStream(tmp, { flags: 'wx' }))
zip.on('error', (e: Error) => zip.outputStream.emit('error', e))
for (const [key, source] of archive) {
  const options = { compressionLevel: /\.(?:psmodel|webp|png|gz|jpg|woff2|jpeg|zip|mp4)$/i.test(key) ? 0 : 4 }
  if (Buffer.isBuffer(source)) zip.addBuffer(source, key, options)
  else zip.addFile(source, key, options)
}
zip.end()
await done
await rename(tmp, output)
console.log(basename(output), archive.size, 'files', ((await stat(output)).size / 1048576).toFixed(1), 'MiB')
