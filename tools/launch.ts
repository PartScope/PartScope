import {
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  lstatSync,
  readlinkSync,
  unlinkSync,
} from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
process.chdir(root)
const portable = existsSync(join(root, 'runtime', 'node.exe'))
if (portable) {
  // Restore npm's local workspace links after ZIP extraction. Only refresh links
  // recorded by the previous launch if the user moved the whole directory.
  const paths: unknown = JSON.parse(readFileSync(join(root, 'runtime', 'workspaces.json'), 'utf8'))
  if (!paths || typeof paths !== 'object' || Array.isArray(paths)) throw Error('Invalid workspace index')
  const links = join(root, 'node_modules', '@partscope')
  mkdirSync(links, { recursive: true })
  for (const [name, relative] of Object.entries(paths as Record<string, unknown>)) {
    if (
      typeof relative !== 'string' ||
      !/^[a-z-]+$/.test(name) ||
      !/^(packages|apps|tools)\/[a-z-]+$/.test(relative)
    )
      throw Error('Invalid workspace entry')
    const src = join(links, name),
      target = join(root, relative)
    const info = lstatSync(src, { throwIfNoEntry: false })
    if (info) {
      if (!info.isSymbolicLink()) throw Error('目录已被占用 ' + src)
      const old = resolve(readlinkSync(src))
      if (old === target) continue
      if (!old.endsWith(join('', relative))) throw Error('请重新解压到空目录，依赖链接与工程不匹配')
      unlinkSync(src)
    }
    symlinkSync(target, src, 'junction')
  }
  process.env.PATH = join(root, 'runtime') + ';' + process.env.PATH
}
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
if (process.argv[2] === 'model') {
  process.argv.splice(2, 1)
  await import('./cli/src/main.ts')
} else {
  process.env.PS_PORTS ||= portable ? '5232' : '5230'
  const port = Number(process.env.PS_PORTS.split(',')[0])
  const url = 'http://127.0.0.1:' + port + '/'
  const check = async () => {
    try {
      const res = await fetch(url + 'api/v1/health', { signal: AbortSignal.timeout(1300) })
      const h: unknown = await res.json()
      return (
        res.ok &&
        !!h &&
        typeof h === 'object' &&
        'service' in h &&
        h.service === 'partscope' &&
        'api' in h &&
        h.api === 1
      )
    } catch {
      return false
    }
  }
  const active = await check()
  if (!active) await import(pathToFileURL(join(root, 'apps', 'api', 'src', 'main.ts')).href)
  if (!active && !(await check())) throw Error('本机服务尚未就绪，请检查端口或安全软件')
  console.log('打开 PartScope · ' + url)
  if (process.platform === 'win32' && process.env.PS_NO_OPEN !== '1') {
    const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    })
    child.on('error', () => console.log('请在浏览器打开 ' + url))
    child.unref()
  }
}
