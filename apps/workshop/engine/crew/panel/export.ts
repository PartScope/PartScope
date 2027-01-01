// Standalone asset packer for an isolated crew cell. Run once from the
// cell root, after the final (full-resolution) workshop live frame:
//    node bench/engine/crew/panel/export.ts
// No library access and no project scripts. The importer distrusts the
// entire package and replays the checks against the host's own archive.
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve, join } from 'node:path'
import {
  readFileSync,
  writeFileSync,
  lstatSync,
  realpathSync,
  existsSync,
  mkdirSync,
  renameSync,
} from 'node:fs'

const panels: Record<string, string> = { 'edition-20': 'edition', 'tachyon-ice': 'ice' }
const fileLimit = {
  'model.glb': 96,
  'bom.json': 16,
  'placements.json': 12,
  'board.json': 10,
  'zone-note.txt': 0.004,
}
const check = (ok: boolean, why: string) => {
  if (!ok) throw Error(why)
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const json = (b: Buffer): unknown => JSON.parse(b.toString('utf8').replace(/^\uFEFF/, ''))
function read(root: string, name: string, limit = 16) {
  const file = join(root, name),
    s = lstatSync(file)
  check(
    s.isFile() &&
      !s.isSymbolicLink() &&
      realpathSync(file) === file &&
      s.size > 0 &&
      s.size <= limit * 1024 ** 2,
    '需要车间内有效的 ' + name,
  )
  const bytes = readFileSync(file)
  check(bytes.length === s.size, '读取期间文件变化，请重试 ' + name)
  return bytes
}
export function packPanel(cwd = process.cwd()) {
  const root = realpathSync(cwd)
  const input = read(root, 'cell-input.json'),
    ctx = json(input) as { id: string; proof: string; rev: number },
    id = ctx.id
  check(Object.hasOwn(panels, id), '仅支持指定板卡车间')
  const version = json(read(root, 'cell.json')) as { id: string; gate: string }
  check(
    version.id === id && version.gate === ctx.proof && Number.isSafeInteger(ctx.rev) && ctx.rev >= 1,
    '车间副本或本轮依据不一致',
  )
  const base = join('bench', panels[id]!, 'art')
  const files: Record<string, string> = {},
    buffers: [string, Buffer][] = []
  const out = join(root, 'panel')
  if (!existsSync(out)) mkdirSync(out)
  check(lstatSync(out).isDirectory() && realpathSync(out) === out, 'panel 必须是车间内的目录')
  const survey = read(root, 'survey.json'),
    supply = read(root, 'supply.json')
  for (const bytes of [survey, supply])
    check((json(bytes) as { proof: string }).proof === ctx.proof, '前序清单已过期')
  for (const [name, max] of Object.entries(fileLimit)) {
    const path =
      name === 'board.json' ? join('station', 'src', 'boards', id + '.board.json') : join(base, name)
    const bytes = read(root, path, max)
    if (name.endsWith('.json')) json(bytes)
    if (name === 'zone-note.txt')
      check(bytes.toString('utf8').trim().length >= 12, '须注明禁放区域、装配顺序和未获证范围')
    files[name] = sha(bytes)
    buffers.push([name, bytes])
  }
  const record = {
    format: 'PartScope/panel/1',
    id,
    proof: ctx.proof,
    rev: ctx.rev,
    input: sha(input),
    survey: sha(survey),
    supply: sha(supply),
    files,
  }
  buffers.push(['manifest.json', Buffer.from(JSON.stringify(record, null, 2) + '\n')])
  // Write the digest list last. Old digests cannot validate a partial update.
  for (const [name, bytes] of buffers) {
    const tmp = join(out, name + '.' + process.pid + '.new')
    writeFileSync(tmp, bytes, { flag: 'wx' })
    renameSync(tmp, join(out, name))
  }
  return record
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]))
  console.log(JSON.stringify(packPanel(), null, 2))
