import {workshopCrew} from './engine/crew/http.mjs'
import {skillOnly,archiveNotice} from './engine/production-mode.mjs'
import {annotationsWithViews,thumbnail} from './engine/crew/annotations.mjs'
import {ViewPool} from './engine/crew/view-pool.mjs'
import {createServer} from 'node:http'
import {serveFactory,projectIndex} from './engine/production/http.mjs'
import {serveSamples} from './engine/samples/http.mjs'
import {serveStock} from './engine/stock/http.mjs'
import {streamFile,privateObject} from './engine/stream.mjs'
import {watchLive,livePresentation,livePath,beginStream,liveFrame,endStream,compactStatus,showDraft} from './engine/live.mjs'
import {readFileSync,existsSync,statSync} from 'node:fs'
import {join,resolve,relative,extname,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {randomBytes} from 'node:crypto'
import {spawn} from 'node:child_process'
import {Library,verifyStorage,defaultBase} from './engine/library.mjs'
import {policy,recipes} from './rules/contract.mjs'
import {need,Problem,root,num,explain,sha,uid,safeId} from './engine/util.mjs'
import {edit,newProject,snapshot as projectSnapshot,summary,sourceOf,pagesOf} from './engine/project.mjs'
import {displayView} from './engine/production/display.mjs'
function snapshot(lib,id){
 const record=projectSnapshot(lib,id)
 const order=lib.db.prepare("SELECT key,json_extract(payload,'$.workflow') AS workflow FROM crew_orders WHERE project=? ORDER BY at DESC LIMIT 1").get(id)
 return {...record,display:displayView(lib,record.doc),workshop:order?.workflow===4?order:undefined}
}
import {rasterPDF,allowedHosts} from './engine/collect.mjs'
import {seed} from './engine/queue.mjs'
import {specimen} from './fixtures/sample.mjs'
import {extractWithAI,runAstra,requested} from './engine/astra.mjs'
import {bomCSV,orderPack} from './engine/workorder.mjs'
import {publish,switchVersion,verifyVersion,releaseBlob,buildZip} from './engine/publish.mjs'
import {backup,verifyAll} from './engine/archive.mjs'

const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8',
 '.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2',
 '.hdr':'application/octet-stream','.glb':'model/gltf-binary','.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8',
 '.csv':'text/csv; charset=utf-8','.pdf':'application/pdf','.zip':'application/zip','.jpg':'image/jpeg','.ico':'image/x-icon',
 '.webmanifest':'application/manifest+json; charset=utf-8','.gz':'application/gzip'}
function reply(res,data,type='application/json; charset=utf-8',status=200){
 let body=Buffer.isBuffer(data)?data:Buffer.from(typeof data==='string'?data:JSON.stringify(data))
 res.writeHead(status,{'Content-Type':type,'Content-Length':body.length})
 res.end(body)
}
function file(res,path){
 return streamFile(res,path,types[extname(path)],{asset:true})
}
function send(res,data,name){
 res.setHeader('Content-Disposition','attachment; filename="'+name+'"')
 reply(res,data,types[extname(name)])
}
async function parse(req){
 const type=String(req.headers['content-type']||'').split(';')[0]
 need(type==='application/json'||type==='application/octet-stream','只接受 JSON 操作或原件字节',415)
 const limit=type==='application/json'?21*1024**2:policy.maxAssetMiB*1024**2+27000
 need(+req.headers['content-length']<=limit,'单次上传超过大小限制',413)
 const chunks=[];let size=0
 for await(const c of req){
  size+=c.length;need(size<=limit,'上传内容过大',413)
  chunks.push(c)
 }
 const body=Buffer.concat(chunks)
 if(type==='application/json')return [JSON.parse(body.toString('utf8'))]
 need(body.length>4,'缺少原始文件')
 const n=body.readUInt32LE()
 need(n<=25000&&n<body.length-4,'上传元数据缺失')
 return [JSON.parse(body.subarray(4,4+n)),body.subarray(4+n)]
}
export async function openWorkshop({dir=defaultBase(),loadExamples=true,verbose=false,portal=false,crewOptions={},webRoot=process.env.PS_PORTAL_DIR}={}){

 const lib=new Library(dir),token=randomBytes(24).toString('hex')
 const stock=serveStock(lib,reply,send)
 const crew=workshopCrew(lib,reply,crewOptions)
 const views=new ViewPool(crew.foreman,false)
 if(loadExamples){
  await seed(lib)
  if(!lib.head('ps-04'))await specimen(lib)
 }
 const samples=serveSamples(lib,reply,portal&&loadExamples)
 const staticRoot=portal?resolve(webRoot||process.env.PS_PORTAL_DIR||join(root,'../web/dist')):join(root,'web')
 if(portal)need(existsSync(join(staticRoot,'index.html')),'请先构建 PartScope 一体工作区')
 const projects=projectIndex(lib)
 const factory=serveFactory(lib,reply,projects)
 async function projectFile(res,id,parts,url){
  const [kind,source,key,name]=parts
  const {doc,rev}=lib.read(id)
  if(kind==='source'){
   const s=sourceOf(doc,source)
   if(key==='image'&&s.display){
    if(url.searchParams.has('hash'))need(url.searchParams.get('hash')===s.display,'原片修订已更新',409,'STALE')
    if(url.searchParams.has('thumb'))return await thumbnail(lib,doc,rev,s,url,res)
    return privateObject(lib,res,s.display,types['.webp'])
   }
   if(key==='board'&&s.board)return reply(res,lib.get(s.data))
   if(key==='search'&&s.extracted){
    const search=(url.searchParams.get('q')||'').trim().toLowerCase()
    need(search.length>=1&&search.length<120,'请使用有效的文内关键词')
    const found=[]
    for(const [i,text] of pagesOf(lib,s).entries()){
     const at=text.toLowerCase().indexOf(search)
     if(at>=0)found.push({page:i+1,snippet:text.slice(Math.max(0,at-26),at+search.length+45)})
    }
    return reply(res,found)
   }
   if(key==='page'&&s.extracted){
    const page=num(name,'页码',1,s.pages);need(Number.isInteger(page),'页码无效')
    return reply(res,{page,text:pagesOf(lib,s)[page-1]})
   }
   if(key==='pdf'&&s.format==='pdf'){
    const page=num(name,'页码',1,s.pages)
    const k='pdf/v2/'+s.hash+'/'+page
    let m=lib.cache(k)
    if(!m||!lib.present(m)){m=lib.put(await rasterPDF(lib.get(s.hash),page));lib.cache(k,m)}
    return privateObject(lib,res,m,types['.png'])
   }
   if(key==='original'){
    const suffix={image:'.'+(s.kind||'img'),pdf:'.pdf',text:'.txt',report:'.json',board:'.txt'}[s.format]
    return send(res,lib.get(s.hash),s.id+suffix)
   }
  }
  if(kind==='model'&&doc.model){
   if(url.searchParams.has('hash'))need(url.searchParams.get('hash')===doc.model.hash,'模型修订已更新，正在刷新',409,'STALE')
   return privateObject(lib,res,doc.model.hash,types['.glb'])
  }
  if(kind==='shot'&&Object.hasOwn(doc.comparisons,source))return privateObject(lib,res,doc.comparisons[source].image,types['.webp'])
  if(kind==='history')return reply(res,lib.history(id))
  if(kind==='order')return send(res,orderPack(lib,id),id+'-work.zip')
  if(kind==='parts')return send(res,Buffer.from(bomCSV(doc.bom.parts)),id+'-parts.csv')
  if(kind==='zip')return send(res,buildZip(lib,id,source),id+'-'+source+(doc.sandbox?'-sample':'')+'.zip')
  if(kind==='verify')return reply(res,source?verifyVersion(lib,id,source):{problems:verifyStorage(lib,doc)})
  throw new Problem('资料资源未找到',404)
 }
 const handle=async(req,res)=>{
  const port=req.socket.localPort
  const host='127.0.0.1:'+port
  try{
   res.setHeader('X-Content-Type-Options','nosniff')
   res.setHeader('Referrer-Policy','no-referrer')
   res.setHeader('Cross-Origin-Resource-Policy','same-origin')
   res.setHeader('Cache-Control','no-store')
   res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; connect-src 'self' blob: data:; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; form-action 'none'")
   need(req.headers.host===host||req.headers.host==='localhost:'+port,'仅允许本机访问',403)
   const origin='http://'+req.headers.host
   if(req.headers.origin)need(req.headers.origin===origin,'仅允许同源操作',403)
   const url=new URL(req.url,origin),path=decodeURIComponent(url.pathname)
   const pieces=path.split('/').filter(Boolean)
   const [top,section,id,op,...rest]=pieces
   const get=req.method==='GET'||req.method==='HEAD'
   if(top==='preview'&&get){
    const version=id==='active'?lib.listVersions(section).active?.version:id
    if(!path.endsWith('/')&&!op){res.writeHead(302,{Location:req.url.split('?')[0]+'/'});res.end();return}
    const key=pieces.slice(3).join('/')||'index.html'
    return reply(res,releaseBlob(lib,section,version,key),types[extname(key)]||'application/octet-stream')
   }
   if(top!=='api'){
    need(get,'仅支持读取静态文件',405)
    if(top==='manual'){
     need(['建模与交付规范.md','Blender制作.md','操作手册.md','点位来源.md','交付接口.md','模型库工具.md'].includes(section),'没有此文档',404)
     return await file(res,join(root,'manual',section))
    }
    const folder=portal&&['world','thumb'].includes(top)?join(root,'web'):staticRoot
    const f=resolve(folder,path==='/'?'index.html':path.slice(1))
    need(!relative(folder,f).startsWith('..')&&/^[a-zA-Z0-9._\/-]+$/.test(path),'路径无效',404)
    return await file(res,f)
   }
   need(!req.headers['sec-fetch-site']||['same-origin','none'].includes(req.headers['sec-fetch-site']),'外部网页不能访问本机资料',403)
   if(get){
    if(section==='annotations'&&id&&!op)return reply(res,await annotationsWithViews(lib,id,url.searchParams.get('rev')))
    if(section==='crew')return await crew.route(res,id,op,url)
    if(section==='relief')return (await import('./engine/production/relief.mjs')).serveRelief(lib,reply,res,id,op,url)
    if(section==='optics'&&id&&op)return reply(res,await (await import('./engine/production/optics.mjs')).opticalWindow(lib,id,op,url.searchParams),'image/jpeg')
    if(section==='optics')return reply(res,(await import('./engine/production/optics.mjs')).studies(lib,id,url.searchParams.get('rev')))
    if(section==='pipeline')return reply(res,(await import('./engine/production/runs.mjs')).overview(lib))
    if(section==='factory')return await factory(res,id,op,url)
    if(section==='samples')return await samples.route(res,id,op,url)
    if(section==='models')return await stock(res,id,op,url)
    if(section==='ping')return reply(res,{service:'PartScope Workshop',base:sha(Buffer.from(lib.base)).slice(0,18),portal})
    if(section==='prefab'&&op==='frame'){
     const digest=url.searchParams.get('hash')
     const {prefabPath}=await import('./engine/crew/prefab/stream.mjs')
     return await streamFile(res,prefabPath(lib,id,digest),types['.glb'],{digest})
    }
    if(section==='live'){
     safeId(id)
     if(op==='events')return watchLive(lib,id,res)
     if(op==='frame'){
      const digest=url.searchParams.get('hash')
      return await streamFile(res,livePath(lib,id,digest),types['.glb'],{digest})
     }
     return reply(res,livePresentation(lib,id,url.searchParams.get('step')))
    }
    if(section==='bootstrap')return reply(res,{token,policy,recipes,samples:samples.rows,projects:projects(),allowedHosts,requested,version:'1.0.0'})
    if(section==='projects'&&!id)return reply(res,projects())
    if(section==='projects'&&id&&!op)return reply(res,snapshot(lib,id))
    if(section==='projects'&&id)return await projectFile(res,id,[op,...rest],url)
    if(section==='sample'&&id==='bom.csv')return send(res,Buffer.from(bomCSV(lib.head('ps-04')?lib.read('ps-04',1).doc.bom.parts.slice(0,2):[])),'parts-template.csv')
    if(section==='sample'&&id==='board.csv')return send(res,Buffer.from('\uFEFFRef,Value,Footprint,Side,X_mm,Y_mm,Pin,Net,PadW,PadH\nC1,100n,0603,front,10,15,1,VREF,0.8,1\nC1,100n,0603,front,11.5,15,2,GND,0.8,1\nTP1,TEST,TP,back,25,15,1,GND,1,1\n'),'points-template.csv')
    throw new Problem('页面不存在',404)
   }
   need(req.method==='POST'&&req.headers['x-ps-key']===token,'请刷新工坊页面再执行写操作',403)
   const [p,bytes]=await parse(req)
   need(p&&typeof p==='object'&&!Array.isArray(p),'参数格式无效')
   if(section==='crew')return await crew.route(res,id,op,url,p,bytes)
   if(section==='probe'||section==='projects'&&op==='ai')need(!skillOnly(lib),archiveNotice,409)
   if(section==='factory')return await factory(res,id,op,url,p)
   if(section==='samples')return await samples.route(res,id,op,url,p)
   if(section==='models')return await stock(res,id,op,url,p,bytes)
   if(section==='live'){
    safeId(id)
    if(op==='start')return reply(res,compactStatus(beginStream(lib,id,p.label)))
    if(op==='draft')return reply(res,compactStatus(await showDraft(lib,id,need(bytes,'需要 GLB 数据'),p.label)))
    if(op==='frame')return reply(res,compactStatus(await liveFrame(lib,id,p.job,need(bytes,'需要 GLB 数据'),{label:p.label})))
    if(op==='finish')return reply(res,compactStatus(endStream(lib,id,p.job,p.failed===true,p.label)))
   }
   if(section==='probe')return reply(res,await runAstra())
   if(section==='check'){const {digests,...out}=verifyAll(lib);return reply(res,out)}
   if(section==='backup'){
    const target=join(dirname(lib.base),'PartScope-backups',new Date().toISOString().slice(0,19).replaceAll(':','-')+'-'+uid('db').slice(-5))
    return reply(res,backup(lib,target))
   }
   if(section==='projects'&&!id){
    const r=newProject(lib,p)
    return reply(res,snapshot(lib,r.doc.id))
   }
   need(section==='projects'&&id&&op,'操作未找到',404)
   let result
   if(op==='publish'){result=await publish(lib,id,p);result.message='已生成 '+result.version+' 版本，可先预览后切换'}
   else if(op==='activate'){result=switchVersion(lib,id,p);result.message='当前活动版本 '+result.version}
   else if(op==='ai')result=await extractWithAI(lib,id,p)
   else result=await edit(lib,id,op,p,bytes)
   return reply(res,{...snapshot(lib,id),message:result.message||result.note,target:result.target||'',version:result.version})
  }catch(err){
   const e=explain(err)
   if(verbose&&e.status>=500)console.error(err)
   if(!res.headersSent)reply(res,{error:e.message,code:e.code,data:e.data},undefined,e.status);else res.end()
  }
 }
 let started=false
 const start=()=>{if(started)return; started=true;crew.start();if(!skillOnly(lib))views.start()}
 const stop=async()=>{if(started){started=false;await Promise.all([views.stop(),crew.stop()])}}
 return {handle,lib,start,stop}
}
export async function boot({port=5198,allowPortChange=false,...options}={}){
 const service=await openWorkshop(options)
 const {lib}=service,server=createServer(service.handle)
 server.requestTimeout=200000
 server.keepAliveTimeout=6000
 const start=at=>new Promise((yes,no)=>{
  function failed(e){server.off('listening',success);no(e)}
  function success(){server.off('error',failed);yes()}
  server.once('error',failed);server.once('listening',success);server.listen(at,'127.0.0.1')
 })
 for(let i=0;i<16;i++)try{await start(port+i);break}catch(e){
  if(e.code!=='EADDRINUSE'||!allowPortChange||i===15){lib.close();throw e}
 }
 const url='http://127.0.0.1:'+server.address().port
 service.start()

 const close=async()=>{await service.stop();return new Promise((ok,fail)=>{server.close(e=>{lib.close();if(e)fail(e);else ok()});server.closeIdleConnections()})}
 return {server,lib,url,close}
}
function openBrowser(url){
 const [cmd,args]=process.platform==='win32'?['rundll32.exe',['url.dll,FileProtocolHandler',url]]:
  process.platform==='darwin'?['open',[url]]:['xdg-open',[url]]
 const p=spawn(cmd,args,{detached:true,stdio:'ignore',windowsHide:true})
 p.once('error',()=>console.log('请在浏览器中打开 '+url));p.unref()
}
async function main(){
 const args=process.argv.slice(2)
 const port=+(args[args.indexOf('--port')+1]&&args.includes('--port')?args[args.indexOf('--port')+1]:process.env.PORT||5198)
 need(Number.isInteger(port)&&port>1024&&port<65515,'选择 1025 至 65514 的端口')
 const open=args.includes('--open')
 if(open)try{
  const u='http://127.0.0.1:'+port
  const r=await fetch(u+'/api/ping',{signal:AbortSignal.timeout(500),redirect:'error'})
  const b=await r.json()
  if(b.service==='PartScope Workshop'&&b.base===sha(Buffer.from(defaultBase())).slice(0,18)){openBrowser(u);return}
 }catch{}
 const s=await boot({port,portal:args.includes('--portal'),allowPortChange:true,loadExamples:!args.includes('--empty'),verbose:args.includes('--verbose'),
  crewOptions:args.includes('--no-views')?{views:false}:{}})
 console.log('PartScope 工坊   '+s.url+'\n资料库    '+s.lib.base+'\n只在本机运行。按 Ctrl+C 停止。')
 if(open)openBrowser(s.url)
 for(const key of ['SIGINT','SIGTERM'])process.once(key,()=>s.close().then(()=>process.exit(0)))
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(explain(e).message,e.message);process.exitCode=1})
