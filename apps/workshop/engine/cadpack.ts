import type { SourceMeta } from './project-types.ts'
import { spawnSync } from 'node:child_process'
import { join, posix } from 'node:path'
import { existsSync, mkdtempSync, writeFileSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { unzipSync } from 'fflate'
import { Problem, need, sha } from './util.ts'
import { policy } from '../rules/contract.ts'
import { accessOf } from '../lib/access.ts'

const cap = policy.maxSourceMiB * 1024 * 1024
const cad = /\.(?:cad|gcd|brd|kicad_pcb|bvr|bdv|asc|fz|csv|tsv)$/i
const fileEntry = (name: string) =>
  !name.startsWith('__MACOSX/') && !posix.basename(name).startsWith('._') && cad.test(name)
export function packFormat(bytes: Buffer) {
  if (bytes.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]))) return 'ZIP'
  if (
    bytes.subarray(0, 7).equals(Buffer.from('526172211a0700', 'hex')) ||
    bytes.subarray(0, 8).equals(Buffer.from('526172211a070100', 'hex'))
  )
    return 'RAR'
  if (bytes.subarray(0, 6).equals(Buffer.from('377abcaf271c', 'hex'))) return '7Z'
  return null
}
function checkName(name: string | undefined) {
  need(
    name &&
      name.length <= 256 &&
      // oxlint-disable-next-line no-control-regex -- Archive names cannot contain ASCII control characters.
      !/[\u0000-\u001f\\*?[\]:]/u.test(name) &&
      !name.startsWith('-') &&
      !name.startsWith('/') &&
      !name.split('/').includes('..'),
    '压缩包文件名异常，请先用原始工具单独导出点位原件',
  )
  return name
}
function one(entries: string[]) {
  need(
    entries.length === 1,
    entries.length
      ? '压缩包内有多份点位数据，请只导入与项目版次匹配的一份'
      : '压缩包里没有可读取的明文点位文件，请单独导入 CAD 或坐标表',
  )
  return checkName(entries[0])
}
function unpackZip(bytes: Buffer) {
  const found: string[] = []
  let count = 0
  const files = unzipSync(bytes, {
    filter(entry) {
      need(++count <= 128, '包内文件过多，请单独导入工程文件')
      if (!fileEntry(entry.name)) return false
      found.push(entry.name)
      one(found)
      need(entry.originalSize > 0 && entry.originalSize <= cap, '展开后的点位文件为空或超过 64 MB')
      return true
    },
  })
  const name = one(found)
  const data = files[name]
  need(data, '压缩包里没有可读取的明文点位文件')
  return { body: Buffer.from(data), name }
}
// Archive contents are never written to a directory. Only a named data stream
// is consumed, with a size cap, no command shell and no interactive prompts.
function unpackNative(bytes: Buffer) {
  const exe =
    process.platform === 'win32'
      ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
      : '/usr/bin/bsdtar'
  need(existsSync(exe), '本机未找到 bsdtar，请单独导入解压后的点位文件')
  function read(args: string[], maxBuffer: number) {
    const r = spawnSync(exe, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 12000,
      windowsHide: true,
      maxBuffer,
      shell: false,
    })
    need(!r.error && r.status === 0, '本机无法解析此压缩格式。请用原站提供的工具打开并单独导入明文点位文件。')
    return r.stdout
  }
  // libarchive needs random access for solid 7z. Keep only the input container
  // in an isolated temporary folder. Extract the selected member to stdout.
  const folder = mkdtempSync(join(tmpdir(), 'ps-read-')),
    archive = join(folder, 'board.bin')
  try {
    writeFileSync(archive, bytes, { flag: 'wx', mode: 0o600 })
    const items = read(['-tf', archive], 65536).toString().split(/\r?\n/).filter(Boolean)
    need(items.length <= 128, '包内文件过多，请单独导入点位文件')
    const name = one(items.filter(fileEntry))
    return { name, body: read(['-xOf', archive, '--', name], cap) }
  } finally {
    rmSync(archive, { force: true })
    rmdirSync(folder)
  }
}
export function extractBoardPack(bytes: Buffer, meta: SourceMeta = {}) {
  const type = packFormat(bytes)
  if (!type) return null
  let result: { body: Buffer<ArrayBuffer>; name: string }
  try {
    result = type === 'ZIP' ? unpackZip(bytes) : unpackNative(bytes)
  } catch (e) {
    if (e instanceof Problem) throw e
    throw new Problem('压缩包损坏或受保护，请导入原始明文点位文件')
  }
  const { name, body } = result
  need(body.length && body.length <= cap && !packFormat(body), '禁止嵌套或超限的点位包，请单独导出明文数据')
  const hash = sha(bytes)
  const expected = type === 'ZIP' && meta.url ? accessOf(meta)?.sha : ''
  need(
    !expected || expected === hash,
    '压缩包指纹与下载页公示值不一致，请复核来源和硬件版次，或作为独立来源重新登记。',
    409,
    'CHANGED',
  )
  return {
    body,
    container: { type, hash, size: bytes.length, member: posix.basename(name), matched: !!expected },
  }
}
