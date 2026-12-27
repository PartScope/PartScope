import {copyFileSync,constants,existsSync,readdirSync,readFileSync,mkdirSync,statSync,realpathSync} from 'node:fs'
import {resolve,join,relative,isAbsolute} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {sha,hash,need,atomic,now,safeId} from './util.mjs'
import {Library,objects} from './library.mjs'
import {verifyVersion} from './publish.mjs'
import {stockObjects} from './stock/registry.mjs'
const inside=(dir,p)=>{const rel=relative(dir,p);return !rel.startsWith('..')&&!isAbsolute(rel)}
function fresh(dest,src){
 const next=resolve(dest)
 need(!inside(src,next),'备份和恢复目标应在原目录之外')
 need(!existsSync(next)||readdirSync(next).length===0,'请指定新目录或空目录。不会覆盖已有资料。')
 mkdirSync(next,{recursive:true})
 need(!inside(src,realpathSync(next)),'目标路径指向了原目录，请更换位置')
 return next
}
export function verifyAll(lib){
 const ok=lib.db.prepare('PRAGMA integrity_check').get()
 need(Object.values(ok)[0]==='ok','SQLite 完整性检查失败',409)
 const seen=new Set()
 stockObjects(lib,seen)
 let changes=0,releases=0
 for(const id of lib.ids()){
  let last='',rev=0
  for(const row of lib.db.prepare('SELECT rev,parent FROM revisions WHERE id=? ORDER BY rev').iterate(id)){
   const s=lib.read(id,row.rev)
   need(row.parent===last&&s.rev===++rev,'项目修订关系异常 '+id,409)
   last=s.digest
   for(const key of objects(s.doc))seen.add(key)
   changes++
  }
  const vs=lib.listVersions(id)
  for(const v of vs.versions){
   verifyVersion(lib,id,v.version);releases++
   const m=JSON.parse(lib.db.prepare('SELECT manifest FROM releases WHERE project=? AND version=?').get(id,v.version).manifest)
   for(const f of Object.values(m.files))seen.add(f.sha256)
  }
  need(!vs.active||vs.versions.some(v=>v.version===vs.active.version),'活动指针缺失')
 }
 let bytes=0
 for(const k of seen)bytes+=lib.get(k).length
 return {changes,releases,objects:seen.size,projects:lib.ids().length,bytes,digests:[...seen].sort()}
}
const snapshotFile='workshop.sqlite'
function transfer(src,out,digests){
 for(const digest of digests){
  need(typeof digest==='string'&&/^[0-9a-f]{64}$/.test(digest),'备份文件索引无效')
  const rel=join('objects',digest.slice(0,2),digest),path=join(src,rel)
  need(inside(src,realpathSync(path))&&statSync(path).isFile()&&sha(readFileSync(path))===digest,'备份对象缺失或已经改变 '+digest.slice(0,12))
  mkdirSync(join(out,'objects',digest.slice(0,2)),{recursive:true})
  copyFileSync(path,join(out,rel),constants.COPYFILE_EXCL)
  need(sha(readFileSync(join(out,rel)))===digest,'写入对象未通过校验')
 }
}
export function backup(lib,dest){
 const out=fresh(dest,lib.base),db=join(out,snapshotFile)
 lib.db.prepare('VACUUM INTO ?').run(db)
 const shadow=Object.create(Library.prototype)
 shadow.base=lib.base;shadow.db=new DatabaseSync(db,{readOnly:true})
 let info
 try{info=verifyAll(shadow)}finally{shadow.db.close()}
 transfer(lib.base,out,info.digests)
 const manifest={schema:'PartScope/private/1',created:now(),db:sha(readFileSync(db)),...info}
 const summary={...manifest,digest:hash(manifest)}
 atomic(join(out,'backup.json'),Buffer.from(JSON.stringify(summary,null,2)))
 return {...summary,digests:undefined,path:out}
}
export function recover(src,dest){
 const dir=realpathSync(src),db=join(dir,snapshotFile)
 const {digest,...m}=JSON.parse(readFileSync(join(dir,'backup.json')))
 need(m.schema==='PartScope/private/1'&&hash(m)===digest&&sha(readFileSync(db))===m.db,'备份清单或数据库校验失败')
 const out=fresh(dest,dir)
 transfer(dir,out,m.digests)
 copyFileSync(db,join(out,snapshotFile),constants.COPYFILE_EXCL)
 const test=new Library(out)
 try{
  const info=verifyAll(test)
  need(info.changes===m.changes&&info.objects===m.objects,'恢复结果和备份数量不同')
  return {...info,digests:undefined,path:out}
 }finally{test.close()}
}
