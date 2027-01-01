// Reinstall the trusted *tools only*. Never execute a worker's scripts
// or overwrite its product edits. Use only on the four local lab copies.
import fs from 'node:fs'
import { join, resolve, relative, dirname } from 'node:path'
import { root, safeId, sha, need, atomic } from '../engine/util.ts'
const folder = resolve(root, '..')
const products = ['pro6000', 'noctua4080', 'edition-20', 'tachyon-ice']
for (const id of process.argv.slice(2)) {
  need(products.includes(safeId(id)), '未知的独立车间')
  const site = resolve(folder, 'crew-cells', id)
  need(fs.realpathSync(site) === site && fs.existsSync(join(site, 'cell.json')), '未找到指定的独立工位')
  const sync = (f: string) => {
    const a = join(folder, f),
      b = join(site, f)
    need(
      fs.realpathSync(a) === a && fs.statSync(a).isFile() && !relative(site, b).startsWith('..'),
      '只可同步本地构建工具',
    )
    const parent = dirname(b)
    let p = parent
    while (!fs.existsSync(p)) p = dirname(p)
    need(fs.realpathSync(p) === p, '拒绝工位内的文件夹重定向')
    fs.mkdirSync(parent, { recursive: true })
    const data = fs.readFileSync(a)
    if (fs.existsSync(b)) {
      need(fs.realpathSync(b) === b && fs.statSync(b).isFile(), '拒绝重定向或不合规的工具文件')
      if (sha(data) === sha(fs.readFileSync(b))) return
    }
    atomic(b, data)
    console.log(id, '工具同步', f)
  }
  const batch = (dir: string, test: RegExp) =>
    fs
      .readdirSync(join(folder, dir))
      .filter((f) => test.test(f))
      .forEach((f) => sync(join(dir, f)))
  // Private cells may still have legacy module names. Choose by existence
  // so a broken TypeScript module never causes a silent rollback.
  const script = (base: string) => sync(base + (fs.existsSync(join(folder, base + '.ts')) ? '.ts' : '.mjs'))
  const scripts = (dir: string) => {
    const names = fs
      .readdirSync(join(folder, dir))
      .filter((f) => /\.(ts|mjs)$/.test(f) && !f.endsWith('.d.ts'))
    for (const base of new Set(names.map((f) => f.replace(/\.(ts|mjs)$/, '')))) script(join(dir, base))
  }
  batch('bench/recipes', /^lock\.json$/)
  if (['.ts', '.mjs'].some((ext) => fs.existsSync(join(folder, 'bench/recipes/samples' + ext))))
    script('bench/recipes/samples')
  if (id === 'edition-20' || id === 'tachyon-ice') {
    for (const file of ['mounted', 'glb', 'assembly', 'fit-record']) script(join('bench/engine', file))
    scripts('bench/engine/crew/panel')
  } else {
    if (id === 'noctua4080') script('station/test/sweep')
    scripts('bench/engine/crew/cert')
    batch('station/public/assets', new RegExp('^' + id + '-ink-[a-f0-9]{14}\\.webp$'))
  }
}
