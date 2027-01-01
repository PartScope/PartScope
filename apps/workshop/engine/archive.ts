import {
  copyFileSync,
  constants,
  existsSync,
  readdirSync,
  readFileSync,
  mkdirSync,
  statSync,
  realpathSync,
} from 'node:fs'
import { resolve, join, relative, isAbsolute } from 'node:path'
import { z } from 'zod'
import { sha, hash, need, atomic, now } from './util.ts'
import { Library, objects } from './library.ts'
import { releaseInfo, verifyVersion } from './publish.ts'
import { stockObjects } from './stock/registry.ts'
const inside = (dir: string, p: string) => {
  const rel = relative(dir, p)
  return !rel.startsWith('..') && !isAbsolute(rel)
}
function fresh(dest: string, src: string) {
  const next = resolve(dest)
  need(!inside(src, next), '备份和恢复目标应在原目录之外')
  need(!existsSync(next) || readdirSync(next).length === 0, '请指定新目录或空目录。不会覆盖已有资料。')
  mkdirSync(next, { recursive: true })
  need(!inside(src, realpathSync(next)), '目标路径指向了原目录，请更换位置')
  return next
}
export function verifyAll(lib: Library) {
  const ok = lib.db.prepare('PRAGMA integrity_check').get()
  need(ok && Object.values(ok)[0] === 'ok', 'SQLite 完整性检查失败', 409)
  const seen = new Set<string>()
  stockObjects(lib, seen)
  let changes = 0,
    releases = 0
  for (const id of lib.ids()) {
    let last = '',
      rev = 0
    for (const row of lib.db
      .prepare('SELECT rev,parent FROM revisions WHERE id=? ORDER BY rev')
      .iterate(id)) {
      need(typeof row.rev === 'number', '项目修订关系异常 ' + id, 409)
      const s = lib.read(id, row.rev)
      need(row.parent === last && s.rev === ++rev, '项目修订关系异常 ' + id, 409)
      last = s.digest
      for (const key of objects(s.doc)) seen.add(key)
      changes++
    }
    const vs = lib.listVersions(id)
    for (const v of vs.versions) {
      verifyVersion(lib, id, v.version)
      releases++
      const { manifest: m } = releaseInfo(lib, id, v.version)
      for (const f of Object.values(m.files)) seen.add(f.sha256)
    }
    need(!vs.active || vs.versions.some((v) => v.version === vs.active?.version), '活动指针缺失')
  }
  let bytes = 0
  for (const k of seen) bytes += lib.get(k).length
  return {
    changes,
    releases,
    objects: seen.size,
    projects: lib.ids().length,
    bytes,
    digests: [...seen].sort(),
  }
}
const snapshotFile = 'workshop.sqlite'
function transfer(src: string, out: string, digests: string[]) {
  for (const digest of digests) {
    need(typeof digest === 'string' && /^[0-9a-f]{64}$/.test(digest), '备份文件索引无效')
    const rel = join('objects', digest.slice(0, 2), digest),
      path = join(src, rel)
    need(
      inside(src, realpathSync(path)) && statSync(path).isFile() && sha(readFileSync(path)) === digest,
      '备份对象缺失或已经改变 ' + digest.slice(0, 12),
    )
    mkdirSync(join(out, 'objects', digest.slice(0, 2)), { recursive: true })
    copyFileSync(path, join(out, rel), constants.COPYFILE_EXCL)
    need(sha(readFileSync(join(out, rel))) === digest, '写入对象未通过校验')
  }
}
export function backup(lib: Library, dest: string) {
  const out = fresh(dest, lib.base),
    db = join(out, snapshotFile)
  lib.db.prepare('VACUUM INTO ?').run(db)
  const shadow = new Library(lib.base, { snapshot: db })
  let info: {
    changes: number
    releases: number
    objects: number
    projects: number
    bytes: number
    digests: string[]
  }
  try {
    info = verifyAll(shadow)
  } finally {
    shadow.close()
  }
  transfer(lib.base, out, info.digests)
  const manifest = { schema: 'PartScope/private/1', created: now(), db: sha(readFileSync(db)), ...info }
  const summary = { ...manifest, digest: hash(manifest) }
  atomic(join(out, 'backup.json'), Buffer.from(JSON.stringify(summary, null, 2)))
  return { ...summary, digests: undefined, path: out }
}
const backupIndex = z.strictObject({
  schema: z.literal('PartScope/private/1'),
  created: z.string(),
  db: z.string(),
  digest: z.string(),
  changes: z.number(),
  releases: z.number(),
  objects: z.number(),
  projects: z.number(),
  bytes: z.number(),
  digests: z.array(z.string()),
})
export function recover(src: string, dest: string) {
  const dir = realpathSync(src),
    db = join(dir, snapshotFile)
  const data = backupIndex.safeParse(JSON.parse(readFileSync(join(dir, 'backup.json'), 'utf8')))
  need(data.success, '备份清单或数据库校验失败')
  const { digest, ...m } = data.data
  need(
    m.schema === 'PartScope/private/1' && hash(m) === digest && sha(readFileSync(db)) === m.db,
    '备份清单或数据库校验失败',
  )
  const out = fresh(dest, dir)
  transfer(dir, out, m.digests)
  copyFileSync(db, join(out, snapshotFile), constants.COPYFILE_EXCL)
  const test = new Library(out)
  try {
    const info = verifyAll(test)
    need(info.changes === m.changes && info.objects === m.objects, '恢复结果和备份数量不同')
    return { ...info, digests: undefined, path: out }
  } finally {
    test.close()
  }
}
