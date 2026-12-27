import {workshopRoot} from '@partscope/store'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,readFileSync,existsSync,statSync,realpathSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {need,atomic,sha,hash,safeId,now,root,Problem} from './util.mjs'

const json=x=>JSON.stringify(x)
export const defaultBase=workshopRoot
export class Library{
 constructor(dir=defaultBase()){
  mkdirSync(dir,{recursive:true})
  this.base=realpathSync(dir)
  this.db=new DatabaseSync(join(this.base,'workshop.sqlite'))
  this.db.exec(`PRAGMA busy_timeout=6000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS revisions(
      id TEXT NOT NULL, rev INTEGER NOT NULL, at TEXT NOT NULL, note TEXT NOT NULL, content TEXT NOT NULL,
      digest TEXT NOT NULL, parent TEXT NOT NULL, PRIMARY KEY(id,rev));
    CREATE TABLE IF NOT EXISTS releases(
      project TEXT NOT NULL, version TEXT NOT NULL, at TEXT NOT NULL, rev INTEGER NOT NULL, digest TEXT NOT NULL,
      manifest TEXT NOT NULL, PRIMARY KEY(project,version));
    CREATE TABLE IF NOT EXISTS active(project TEXT PRIMARY KEY, version TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events(
      seq INTEGER PRIMARY KEY, project TEXT NOT NULL, at TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS cached(key TEXT PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS stock(
      key TEXT PRIMARY KEY, id TEXT NOT NULL, version TEXT NOT NULL,
      record TEXT NOT NULL, digest TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS stock_traces(
      job TEXT NOT NULL, seq INTEGER NOT NULL, project TEXT NOT NULL, at TEXT NOT NULL,
      action TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(job,seq));
    CREATE TABLE IF NOT EXISTS factory_runs(
      job TEXT PRIMARY KEY, project TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS factory_project ON factory_runs(project,at DESC);
    CREATE TABLE IF NOT EXISTS stock_staging(
      ticket TEXT PRIMARY KEY, session TEXT NOT NULL, record TEXT NOT NULL, digest TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS attempts(project TEXT, link TEXT, at TEXT, state TEXT, message TEXT,
      PRIMARY KEY(project,link));
  `)
  this.cachedBoards=new Map()
 }
 close(){this.db.close()}
 tx(callback){
  this.db.exec('BEGIN IMMEDIATE')
  try{const out=callback();this.db.exec('COMMIT');return out}
  catch(e){this.db.exec('ROLLBACK');throw e}
 }
 ids(){return this.db.prepare('SELECT DISTINCT id FROM revisions ORDER BY id').all().map(v=>v.id)}
 read(id,rev){
  safeId(id)
  const r=rev!=null?this.db.prepare('SELECT * FROM revisions WHERE id=? AND rev=?').get(id,rev):
   this.db.prepare('SELECT * FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1').get(id)
  need(r,'项目或修订不存在',404,'NOT_FOUND')
  const doc=JSON.parse(r.content)
  need(doc.id===id,'项目编号不匹配，请从备份恢复',409,'CORRUPT')
  return {doc,rev:r.rev,at:r.at,digest:r.digest,note:r.note}
 }
 history(id){
  return this.db.prepare('SELECT rev,at,note,digest,parent FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 300').all(safeId(id))
 }
 head(id){return this.db.prepare('SELECT rev,digest FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1').get(safeId(id))}
 compare(id,rev){
  const current=this.head(id)
  need(Number.isInteger(rev)&&rev===(current?.rev||0),current?'另一个窗口已经修改了该项目，请刷新后再试':'项目尚未建立',409,'STALE',{rev:current?.rev||0})
  return current
 }
 commit(doc,expected,note){
  const digest=hash(doc),id=safeId(doc.id)
  return this.tx(()=>{
   const current=this.compare(id,expected)
   if(digest===current?.digest)return this.read(id)
   const data=json(doc)
   need(Buffer.byteLength(data)<=20*1024*1024,'单个项目清单超过 20 MB，请分批拆分')
   this.db.prepare('INSERT INTO revisions VALUES (?,?,?,?,?,?,?)').run(id,expected+1,now(),note,data,digest,current?.digest||'')
   return this.read(id)
  })
 }
 restore(id,rev,fromRev){
  const prev=this.read(id,fromRev)
  prev.doc.approval=null
  return this.commit(prev.doc,rev,'恢复到修订 '+fromRev+'，保留后续历史')
 }
 cache(key,value){
  if(value!==undefined)this.db.prepare('INSERT OR REPLACE INTO cached VALUES (?,?)').run(key,json(value))
  else {const r=this.db.prepare('SELECT payload FROM cached WHERE key=?').get(key);return r&&JSON.parse(r.payload)}
 }
 path(digest){
  need(typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest),'资料指纹无效',400)
  return join(this.base,'objects',digest.slice(0,2),digest)
 }
 put(bytes){
  const digest=sha(bytes),path=this.path(digest)
  if(!existsSync(path)||statSync(path).size!==bytes.length)atomic(path,bytes)
  return digest
 }
 putJSON(data){return this.put(Buffer.from(json(data)))}
 present(digest){return !!digest&&existsSync(this.path(digest))&&statSync(this.path(digest)).isFile()}
 get(digest){
  need(this.present(digest),'原件缺失，请重新导入同一文件',409,'MISSING')
  const b=readFileSync(this.path(digest))
  return b
 }
 data(digest){return JSON.parse(this.get(digest).toString('utf8'))}
 board(source){
  need(source?.format==='board'&&source?.data,'没有可用的点位图')
  const k=source.data
  if(!this.cachedBoards.has(k)){
   if(this.cachedBoards.size>2)this.cachedBoards.delete(this.cachedBoards.keys().next().value)
   this.cachedBoards.set(k,this.data(k))
  }
  return this.cachedBoards.get(k)
 }
 listVersions(id){
  const active=this.db.prepare('SELECT version,at FROM active WHERE project=?').get(id)
  const versions=this.db.prepare('SELECT version,at,rev,digest FROM releases WHERE project=? ORDER BY at DESC').all(id)
  const log=this.db.prepare('SELECT action,target,at FROM events WHERE project=? ORDER BY seq DESC LIMIT 40').all(id)
  return {active,versions,log}
 }
 log(id,action,which){
  this.db.prepare('INSERT INTO events(project,at,action,target) VALUES(?,?,?,?)').run(id,now(),action,which)
 }
 attempt(id,link,state,message){
  this.db.prepare('INSERT OR REPLACE INTO attempts VALUES (?,?,?,?,?)').run(id,link,now(),state,message)
 }
 attempts(id){
  return this.db.prepare('SELECT link,at,state,message FROM attempts WHERE project=? ORDER BY at DESC').all(id)
 }
}
export function objects(doc){
 const seen=new Set()
 for(const s of doc.sources)for(const k of ['hash','display','extracted','data'])if(s[k])seen.add(s[k])
 if(doc.model?.hash){seen.add(doc.model.hash);seen.add(doc.model.data)}
 if(doc.model?.cell)seen.add(doc.model.cell)
 if(doc.model?.geometry)seen.add(doc.model.geometry)
 if(doc.stock?.placements)seen.add(doc.stock.placements)
 if(doc.factory){
  const f=doc.factory
  for(const v of [f.plan,f.inventory,f.selections,f.receipt?.witness,f.imprint?.model,f.imprint?.order])if(v)seen.add(v)
 }
 if(doc.optics?.transferSources)seen.add(doc.optics.transferSources)
 if(doc.optics?.transfer){const {order,image,table}=doc.optics.transfer;seen.add(order);seen.add(image);seen.add(table)}
 for(const row of doc.optics?.surfaces||[]){seen.add(row.model);seen.add(row.basis)}
 if(doc.profile?.blob)seen.add(doc.profile.blob)
 for(const q of doc.stock?.locks||[]){seen.add(q.model);if(q.original)seen.add(q.original)}
 for(const r of Object.values(doc.comparisons))if(r.image)seen.add(r.image)
 return [...seen]
}
export function verifyStorage(lib,doc){
 const problems=[]
 for(const d of objects(doc))try{lib.get(d)}catch(e){problems.push({hash:d,error:e.message})}
 return problems
}
