import { parseArgs } from 'node:util'
import { basename, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, stat, writeFile, rm, open, realpath } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { actions, commandSchema, parse, requireValid, jsonSchema, PackageError } from '@partscope/contract'
import type { Manifest } from '@partscope/contract'
import { ModelStore, archive, inspect, copyFolder, extractZip } from '@partscope/store'
import { seal } from '@partscope/publisher'

const help = `PartScope 模型包管理
npm run model -- <操作> [参数] [--root 模型库目录] [--json]

  list                               列出模型、状态和版本
  show <编号> [版本]                  查看交付清单
  history                            查看最近的版本切换记录
  schema [--out 文件]                 导出 manifest.json 的 JSON Schema
  check <目录或 .psmodel>             独立检查，不安装
  verify [编号] [版本]                回读模型库，默认检查全部版本
  unpack <包> --out 新目录             解开模型包并复核
  seal <草稿目录> [--version 1.0.1]    重建资源清单
  pack <草稿目录> --out 文件.psmodel   导出经核对的公开包
  export <编号> [版本] --out 文件       从模型库导出公开包
  export-all --out 新目录              按品类导出在用的公开包
  install <目录或 .psmodel> [--stage]  安装，--stage 保留当前启用版本
  install-all <包目录> [--stage]        逐个安装，跳过已安装版本
  switch <编号> <版本>                切换版本
  enable | disable <编号>             启用或停用
  remove | restore <编号>             可恢复卸载或重新启用

公开包不含 private/。仅本机备份可对 pack 或 export 指定 --local。
所有写文件命令均拒绝覆盖已有交付包。用 --root 可在独立库内演练。`

function arg(value: string | undefined, name: string) {
  requireValid(value, '请指定' + name)
  return value
}
async function check(path: string) {
  if ((await stat(path)).isDirectory()) return (await inspect(path)).manifest
  const temp = await mkdtemp(join(tmpdir(), 'ps-check-'))
  try {
    await extractZip(path, temp)
    return (await inspect(temp)).manifest
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
async function independent(path: string) {
  let here = await realpath(path)
  while (dirname(here) !== here) {
    requireValid(!existsSync(join(here, 'index.sqlite')), '请在模型库以外的独立草稿目录编辑')
    here = dirname(here)
  }
}
async function outputFile(out: string, get: () => Promise<NodeJS.ReadableStream>) {
  const dest = resolve(out)
  requireValid(dest.endsWith('.psmodel'), '导出文件需要 .psmodel 后缀')
  await mkdir(dirname(dest), { recursive: true })
  await independent(dirname(dest))
  const fd = await open(dest, 'wx')
  try {
    await pipeline(await get(), fd.createWriteStream())
    const m = await check(dest)
    return { id: m.id, version: m.version, file: dest, bytes: (await stat(dest)).size }
  } catch (e) {
    await fd.close()
    await rm(dest, { force: true })
    throw e
  } finally {
    await fd.close()
  }
}
async function folder(parent: string, fill: (temp: string) => Promise<unknown>) {
  const temp = resolve(parent)
  await mkdir(dirname(temp), { recursive: true })
  await independent(dirname(temp))
  await mkdir(temp)
  // Preserve a partial export if a caller needs to diagnose an interruption.
  return fill(temp)
}
async function main() {
  const {
    positionals: [op, id, version, ...rest],
    values: flags,
  } = parseArgs({
    allowPositionals: true,
    options: {
      root: { type: 'string' },
      out: { type: 'string' },
      version: { type: 'string' },
      stage: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      local: { type: 'boolean' },
    },
  })
  if (!op || op === 'help' || flags.help) return console.log(help)
  requireValid(!rest.length, '参数过多')
  const print = (value: unknown) => console.log(JSON.stringify(value, null, flags.json ? 0 : 2))
  const source = () => arg(id, '目录或文件')
  const out = () => arg(flags.out, '--out 导出路径')
  const key = () => arg(id, '模型编号')
  if (op === 'schema') {
    if (!flags.out) return print(jsonSchema)
    await writeFile(out(), JSON.stringify(jsonSchema, null, 2) + '\n', { flag: 'wx' })
    return print({ schema: out() })
  }
  if (op === 'check') return print(await check(source()))
  if (op === 'unpack') {
    const path = resolve(source())
    const m = await check(path)
    return folder(out(), async (temp) => {
      if ((await stat(path)).isDirectory()) await copyFolder(path, temp)
      else await extractZip(path, temp)
      await inspect(temp)
      print({ id: m.id, version: m.version, path: temp })
    })
  }
  if (op === 'seal') {
    await independent(source())
    return print(await seal(source(), flags.version))
  }
  if (op === 'pack') {
    const path = resolve(source()),
      m = (await inspect(path)).manifest
    requireValid(flags.local || m.scope === 'public', '本机模型仅可用 --local 备份')
    const files = flags.local ? m.files : m.files.filter((f) => !f.path.startsWith('private/'))
    return print(await outputFile(out(), async () => archive(path, files, { ...m, files })))
  }
  const store = new ModelStore(flags.root)
  const exportOne = (m: Manifest, path: string) =>
    outputFile(path, () => store.download(m.id, m.version, !!flags.local))
  try {
    if (op === 'list') {
      const snapshot = store.inventory()
      if (flags.json) return print(snapshot)
      for (const m of snapshot.items)
        console.log([m.state, m.category, m.scope, m.id + '@' + m.version, m.brand + ' ' + m.name].join('\t'))
      return console.log('共 ' + snapshot.items.length + ' 款 · 模型库版本 ' + snapshot.revision)
    }
    if (op === 'history') return print(store.log())
    if (op === 'show') return print(store.files(key(), version))
    if (op === 'verify') {
      const items = id
        ? [store.files(id, version)]
        : store.inventory().items.flatMap((m) => m.releases.map((v) => store.files(m.id, v.version)))
      const failures: { id: string; version: string; reason: string }[] = []
      for (const m of items) {
        try {
          await store.verify(m.id, m.version)
        } catch (e) {
          failures.push({ id: m.id, version: m.version, reason: e instanceof Error ? e.message : String(e) })
        }
      }
      print({ checked: items.length, ok: items.length - failures.length, failures })
      if (failures.length) process.exitCode = 1
      return
    }
    if (op === 'export') return print(await exportOne(store.files(key(), version), out()))
    if (op === 'export-all') {
      requireValid(!flags.local, '请使用单件 export --local，将本机备份与公开包分开存放')
      const snapshot = store.inventory()
      return await folder(out(), async (temp) => {
        const items: (Pick<Manifest, 'id' | 'brand' | 'name' | 'category' | 'version'> & {
          file: string
          bytes: number
        })[] = []
        for (const m of snapshot.items.filter((p) => p.state === 'enabled' && p.scope === 'public')) {
          const name = m.category + '/' + m.id + '-' + m.version + '.psmodel'
          const { bytes } = await exportOne(store.files(m.id, m.version), join(temp, name))
          items.push({
            id: m.id,
            brand: m.brand,
            name: m.name,
            category: m.category,
            version: m.version,
            file: name,
            bytes,
          })
          if (!flags.json) console.log(items.length, name)
        }
        await writeFile(
          join(temp, 'catalog.json'),
          JSON.stringify({ revision: snapshot.revision, items }, null, 2) + '\n',
          { flag: 'wx' },
        )
        print({ exported: items.length, path: temp })
      })
    }
    if (op === 'install') return print(await store.install(source(), { activate: !flags.stage }))
    if (op === 'install-all') {
      const root = resolve(source())
      const files = (await readdir(root, { recursive: true })).filter((f) => f.endsWith('.psmodel')).sort()
      requireValid(files.length, '目录中没有 .psmodel 文件')
      const rows: (
        | Awaited<ReturnType<typeof store.install>>
        | { file: string; skipped: true }
        | { file: string; error: string }
      )[] = []
      const installed = new Set(
        store.inventory().items.flatMap((m) => m.releases.map((v) => m.id + '@' + v.version)),
      )
      for (const f of files) {
        try {
          const file = join(root, f),
            m = await check(file),
            k = m.id + '@' + m.version
          if (installed.has(k)) {
            rows.push({ file: f, skipped: true })
            continue
          }
          rows.push(await store.install(file, { activate: !flags.stage }))
          installed.add(k)
        } catch (e) {
          rows.push({ file: basename(f), error: e instanceof Error ? e.message : String(e) })
          process.exitCode = 1
        }
      }
      return print(rows)
    }
    if (actions.some((a) => a === op))
      return print(store.change(key(), parse(commandSchema, { action: op, version }, '模型操作')))
    throw new PackageError('没有这个命令，使用 npm run model -- help 查看用法')
  } finally {
    store.close()
  }
}
main().catch((e: unknown) => {
  console.error(
    e instanceof Error && 'code' in e && e.code === 'EEXIST'
      ? '输出目标已存在，请换一个路径。'
      : e instanceof Error
        ? e.message
        : String(e),
  )
  process.exitCode = 1
})
