import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, lstat, readdir, readFile, open } from 'node:fs/promises'
import { join, dirname, relative, resolve, sep } from 'node:path'
import { createGunzip } from 'node:zlib'
import { Transform, Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import yauzl from 'yauzl'
import yazl from 'yazl'
import {
  MAX_FILE,
  MAX_PACKAGE,
  MAX_FILES,
  MAX_JSON,
  PackageError,
  requireValid,
  safePath,
} from '@partscope/contract'

export type Entry = { path: string; bytes: number }
export const normalizeName = (name: string) => name.replaceAll(sep, '/')
export const inside = (root: string, part: string) => {
  const path = resolve(root, part)
  requireValid(path.startsWith(resolve(root) + sep), '文件越出模型包')
  return path
}
export async function jsonFile(path: string): Promise<unknown> {
  const info = await lstat(path)
  requireValid(info.isFile() && info.size <= MAX_JSON, 'JSON 超出大小限制')
  try {
    return JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))
  } catch {
    throw new PackageError('JSON 无法读取 · ' + path.split(sep).at(-1))
  }
}
function budget() {
  const names = new Set<string>()
  let total = 0
  return (path: string, bytes: number) => {
    requireValid(safePath(path), '不支持的模型文件 · ' + path.slice(0, 100))
    const key = path.toLowerCase()
    requireValid(!names.has(key), '模型包中存在重名文件 · ' + path)
    names.add(key)
    requireValid(names.size <= MAX_FILES + 1, '模型包文件过多')
    requireValid(Number.isSafeInteger(bytes) && bytes > 0 && bytes <= MAX_FILE, '资源大小不合法 · ' + path)
    total += bytes
    requireValid(total <= MAX_PACKAGE, '模型包解压后超过上限')
  }
}
export async function entries(root: string) {
  const check = budget(),
    result: Entry[] = []
  requireValid((await lstat(root)).isDirectory(), '需要独立模型目录')
  async function walk(dir: string) {
    for (const info of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, info.name)
      const name = normalizeName(relative(root, path))
      requireValid(!info.isSymbolicLink() && name.length <= 190, '不接受链接或超长路径')
      if (info.isDirectory()) await walk(path)
      else {
        const stat = await lstat(path)
        requireValid(stat.isFile(), '不接受特殊文件')
        check(name, stat.size)
        result.push({ path: name, bytes: stat.size })
      }
    }
  }
  await walk(root)
  return result.sort((a, b) => a.path.localeCompare(b.path, 'en'))
}
export async function copyFolder(root: string, target: string) {
  for (const { path } of await entries(root)) {
    const dst = inside(target, path)
    await mkdir(dirname(dst), { recursive: true })
    await copyFile(inside(root, path), dst)
  }
}
export const limitStream = (limit: number) => {
  let read = 0
  return new Transform({
    transform(chunk: Buffer, _enc, next) {
      read += chunk.length
      if (read > limit) next(new PackageError('数据流超过允许大小', 413))
      else next(null, chunk)
    },
  })
}
export async function extractZip(file: string, dir: string) {
  const stat = await lstat(file)
  requireValid(stat.isFile() && stat.size <= MAX_PACKAGE, '模型包不能超过 768 MiB')
  const check = budget()
  const zip = await new Promise<yauzl.ZipFile>((ok, fail) =>
    yauzl.open(file, { lazyEntries: true, strictFileNames: true, autoClose: false }, (err, z) =>
      err ? fail(new PackageError('无法打开 .psmodel 压缩包')) : ok(z!),
    ),
  )
  try {
    requireValid(zip.entryCount <= MAX_FILES * 2 + 1, '压缩包条目过多')
    await new Promise<void>((ok, fail) => {
      zip.once('end', ok)
      zip.once('error', fail)
      zip.on('entry', (item: yauzl.Entry) => {
        async function unpack() {
          const type = (item.externalFileAttributes >>> 16) & 0xf000
          const path = item.fileName
          requireValid(
            !item.isEncrypted() && (type === 0 || type === 0x8000 || type === 0x4000),
            '仅支持普通文件',
          )
          if (path.endsWith('/')) {
            requireValid(item.uncompressedSize === 0 && safePath(path + 'folder.json'), '不支持的目录名')
            return
          }
          check(path, item.uncompressedSize)
          const out = inside(dir, path)
          await mkdir(dirname(out), { recursive: true })
          const source = await new Promise<NodeJS.ReadableStream>((yes, no) =>
            zip.openReadStream(item, (err, stream) => (err ? no(err) : yes(stream!))),
          )
          await pipeline(source, limitStream(item.uncompressedSize), createWriteStream(out, { flags: 'wx' }))
        }
        unpack()
          .then(() => zip.readEntry())
          .catch(fail)
      })
      zip.readEntry()
    })
  } catch (e) {
    throw e instanceof PackageError ? e : new PackageError('压缩包损坏或含不支持的条目')
  } finally {
    zip.close()
  }
}
export function archive(dir: string, files: Entry[], manifest?: unknown) {
  const z = new yazl.ZipFile()
  z.on('error', (err: Error) => (z.outputStream as Readable).destroy(err))
  if (manifest)
    z.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2) + '\n'), 'manifest.json', {
      mtime: new Date(2000, 0, 1),
    })
  for (const { path } of files) {
    z.addFile(inside(dir, path), path, {
      compress: !/\.(?:gz|webp|jpg|png)$/.test(path),
      mtime: new Date(2000, 0, 1),
    })
  }
  z.end()
  return z.outputStream
}
function glbLength(head: Buffer) {
  requireValid(
    head.length >= 20 &&
      head.readUInt32LE(0) === 0x46546c67 &&
      head.readUInt32LE(4) === 2 &&
      head.readUInt32LE(16) === 0x4e4f534a,
    '请使用完整的 GLB 2.0 模型',
  )
  const length = head.readUInt32LE(12)
  requireValid(length > 0 && length + 20 <= head.readUInt32LE(8) && length <= MAX_JSON, 'GLB 场景头无效')
  return length
}
type SceneNode = { name?: string; extras?: unknown; mesh?: number; children?: number[] }
type SceneIndex = {
  nodes: SceneNode[]
  scene?: number
  scenes: { nodes?: number[] }[]
  meshes: { primitives?: unknown[] }[]
}
const nameOf = (n?: SceneNode) =>
  (record(n?.extras) && typeof n.extras.partscopeId === 'string' && n.extras.partscopeId) || n?.name
// A name left on an empty transform, or on a node outside the active
// scene, cannot stand in for a physical plate. Walk iteratively so even
// cyclic or deeply nested input cannot exhaust the JS stack.
function sceneOwners(doc: SceneIndex) {
  const roots = doc.scenes[doc.scene ?? 0]?.nodes
  const pending = Array.isArray(roots) ? [...roots] : []
  const seen = new Set<number>(),
    live = new Set<number>(),
    parents = new Map<number, number[]>()
  while (pending.length) {
    const index = pending.pop()!
    if (!Number.isInteger(index)) continue
    const node = doc.nodes[index]
    if (!node || seen.has(index)) continue
    seen.add(index)
    const primitives = node.mesh === undefined ? undefined : doc.meshes[node.mesh]?.primitives
    if (Array.isArray(primitives) && primitives.length) live.add(index)
    if (Array.isArray(node.children))
      for (const child of node.children) {
        const list = parents.get(child)
        if (list) list.push(index)
        else parents.set(child, [index])
        pending.push(child)
      }
  }
  const ids = new Set<string>()
  for (const index of live) {
    const name = nameOf(doc.nodes[index])
    if (name) ids.add(name)
    for (const parent of parents.get(index) || []) live.add(parent)
  }
  return ids
}
const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): v is unknown[] => Array.isArray(v)
const indexes = (v: unknown) => v === undefined || (list(v) && v.every(Number.isSafeInteger))
function validScene(
  v: unknown,
): v is SceneIndex & { asset: { version: string }; buffers?: unknown; images?: unknown } {
  return (
    record(v) &&
    record(v.asset) &&
    typeof v.asset.version === 'string' &&
    (v.scene === undefined || Number.isSafeInteger(v.scene)) &&
    list(v.scenes) &&
    v.scenes.every((s) => record(s) && indexes(s.nodes)) &&
    list(v.nodes) &&
    v.nodes.every(
      (n) =>
        record(n) &&
        indexes(n.children) &&
        (n.mesh === undefined || Number.isSafeInteger(n.mesh)) &&
        (n.name === undefined || typeof n.name === 'string'),
    ) &&
    list(v.meshes) &&
    v.meshes.every((m) => record(m) && (m.primitives === undefined || list(m.primitives)))
  )
}
function checkScene(head: Buffer, json: Buffer, bytes: number, physical: boolean) {
  requireValid(head.readUInt32LE(8) === bytes, 'GLB 模型长度不匹配')
  let doc: unknown
  try {
    doc = JSON.parse(json.toString())
  } catch {
    throw new PackageError('GLB 场景头无法解析')
  }
  requireValid(
    validScene(doc) &&
      doc.asset.version === '2.0' &&
      doc.scenes.length &&
      doc.nodes.length &&
      doc.meshes.length,
    'GLB 未提供场景和网格',
  )
  for (const group of [doc.buffers, doc.images]) {
    requireValid(group === undefined || list(group), 'GLB 资源集合无效')
    for (const asset of group || [])
      requireValid(record(asset) && asset.uri === undefined, '请将 GLB 的外部资源内嵌')
  }
  const names = new Set<string>(doc.nodes.map(nameOf).filter((name): name is string => !!name))
  return { names, owners: physical ? sceneOwners(doc) : names }
}
export async function glbHeader(file: string, bytes: number, physical = false) {
  const fd = await open(file, 'r')
  try {
    const head = Buffer.alloc(20)
    await fd.read(head, 0, 20, 0)
    const length = glbLength(head)
    const json = Buffer.alloc(length)
    await fd.read(json, 0, length, 20)
    return checkScene(head, json, bytes, physical)
  } finally {
    await fd.close()
  }
}
export async function gzipModel(file: string, physical = false) {
  // Read only the JSON header into memory. Stream the rest to check the
  // gzip footer, actual GLB length and the expanded size limit.
  const header = Buffer.alloc(20)
  let scene: Buffer | undefined
  let count = 0
  try {
    await pipeline(
      createReadStream(file),
      createGunzip(),
      limitStream(MAX_FILE),
      new Writable({
        write(b: Buffer, _enc, next) {
          try {
            if (count < 20) b.copy(header, count, 0, Math.min(b.length, 20 - count))
            if (count + b.length >= 20) {
              scene ??= Buffer.alloc(glbLength(header))
              if (count < 20 + scene.length) b.copy(scene, Math.max(0, count - 20), Math.max(0, 20 - count))
            }
            count += b.length
            next()
          } catch (e) {
            next(e instanceof Error ? e : new Error(String(e)))
          }
        },
      }),
    )
    requireValid(scene, '缺少试装模型')
    return checkScene(header, scene, count, physical)
  } catch (e) {
    throw e instanceof PackageError ? e : new PackageError('试装文件 gzip 无法解压')
  }
}
export async function picture(file: string) {
  const src = createReadStream(file, { start: 0, end: 15 })
  const bytes: Buffer[] = []
  for await (const piece of src as AsyncIterable<unknown>) {
    requireValid(Buffer.isBuffer(piece), 'Invalid image bytes')
    bytes.push(piece)
  }
  const b = Buffer.concat(bytes)
  requireValid(
    file.endsWith('.webp')
      ? b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP'
      : file.endsWith('.png')
        ? b.length > 8 && b.readUInt32BE(0) === 0x89504e47
        : /\.jpe?g$/.test(file) && b[0] === 255 && b[1] === 216,
    '模型封面无效',
  )
}
