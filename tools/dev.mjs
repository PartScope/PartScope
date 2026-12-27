// One foreground dev command, one API, and the Vite proxy. Each process
// terminates with this command and belongs to this project only.
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { projectRoot } from '@partscope/store'
const web = join(projectRoot, 'apps/web')
const require = createRequire(join(web, 'package.json'))
const children = new Set()
let stopping = false
function finish(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill('SIGTERM')
}
function serve(file, cwd, args = [], extras = {}) {
  const proc = spawn(process.execPath, [file, ...args], {
    env: { ...process.env, ...extras },
    cwd,
    windowsHide: true,
    stdio: 'inherit',
  })
  children.add(proc)
  proc.on('error', (err) => {
    console.error(err.message)
    finish(1)
  })
  proc.once('exit', (code) => {
    children.delete(proc)
    finish(code ?? 0)
  })
}
process.once('SIGINT', () => finish(0))
process.once('SIGTERM', () => finish(0))
serve('apps/api/src/main.ts', projectRoot, [], { PS_PORTS: '5241', PS_DEV: '1' })
serve(join(require.resolve('vite/package.json'), '../bin/vite.js'), web, ['--mode', 'studio'])
