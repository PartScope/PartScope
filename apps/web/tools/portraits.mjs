// Local asset generator used by catalogue refreshes and by the workshop on publish.
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import {readFileSync,existsSync} from 'node:fs'
import {chromium} from 'playwright-core'
import sharp from 'sharp'
import {build} from 'vite'
import products from '../src/platform/data.ts'
import views from './portrait-views.json' with {type:'json'}
const project=fileURLToPath(new URL('../',import.meta.url))
const sortedTypes=['board','cpu','gpu','ram','ssd','fan','psu','chassis']
async function client(){
 const bundle=await build({root:project,configFile:false,publicDir:false,logLevel:'error',build:{write:false,minify:true,lib:{
  entry:join(project,'tools/portrait-scene.js'),name:'Portrait',formats:['iife'],fileName:'portrait'
 }}})
 return [bundle].flat().flatMap(out=>out.output).find(entry=>entry.type==='chunk'&&entry.isEntry).code
}
async function compose(png,{id}){
 const {data,info}=await sharp(png).ensureAlpha().raw().toBuffer({resolveWithObject:true})
 const {width:w,height:h}=info
 let l=w,t=h,r=-1,b=-1,n=0,sum=0
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const k=(j*w+i)*4
  if(data[k+3]<22)continue
  n++;sum+=data[k]*.213+data[k+1]*.715+data[k+2]*.072
  l=Math.min(l,i);r=Math.max(r,i);t=Math.min(t,j);b=Math.max(b,j)
 }
 if(n<w*h*.017||l<=0||t<=0||r>=w-1||b>=h-1||sum/n<8)throw Error('空白、过暗或轮廓碰边 '+id)
 const side=768,pad=30,span=side-2*pad
 const img=await sharp(png).extract({left:l-1,top:t-1,width:r-l+3,height:b-t+3}).resize(span,span,{fit:'contain',background:'#00000000'}).extend({left:pad,right:pad,top:pad,bottom:pad,background:'#00000000'}).webp({quality:94,alphaQuality:100,smartSubsample:true}).toBuffer()
 return {img,brightness:Math.round(sum/n),fill:Math.round(100*n/((r-l+1)*(b-t+1)))}
}
export async function withStudio(work){
 const js=await client()
 let page,browser,bytes,errors=[],count=0
 // Serve a closed set of in-memory assets over loopback. The large board
 // GLBs exceed the DevTools single-message limit when sent as route.fulfill().
 const server=createServer((req,res)=>{
  const path=req.url.split('?')[0]
  const send=(type,buffer)=>{res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','Content-Length':Buffer.byteLength(buffer)});res.end(buffer)}
  if(req.headers.host!=='127.0.0.1:'+server.address().port||req.method!=='GET'){res.writeHead(403).end();return}
  if(path==='/')return send('text/html; charset=utf-8','<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"></head><body><script src="/studio.js"></script></body></html>')
  if(path==='/studio.js')return send('text/javascript; charset=utf-8',js)
  if(path==='/render.glb'&&bytes)return send('model/gltf-binary',bytes)
  const match=path.match(/^\/assets\/(?:[a-z0-9_-]+\/)*[a-z0-9_.-]+\.(hdr|webp|png|jpeg|jpg|svg|json)$/i)
  if(match){
   const file=join(project,'public',path)
   if(existsSync(file))return send(({hdr:'application/octet-stream',svg:'image/svg+xml',json:'application/json',jpg:'image/jpeg'})[match[1]]||'image/'+match[1],readFileSync(file))
  }
  errors.push(path);res.writeHead(404).end()
 })
 await new Promise((done,fail)=>server.once('error',fail).listen(0,'127.0.0.1',done))
 async function fresh(){
  await page?.close().catch(()=>{})
  if(!browser?.isConnected())browser=await chromium.launch({channel:process.env.PS_CHROME||'chrome',args:['--enable-gpu','--use-angle=d3d11']})
  page=await browser.newPage({serviceWorkers:'block'})
  page.on('pageerror',e=>errors.push(e.message+' '+e.stack?.slice(0,170)))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))})
  await page.goto('http://127.0.0.1:'+server.address().port+'/')
  if(errors.length)throw Error(errors.join(' · '))
 }
 async function draw({id,category,type=sortedTypes.indexOf(category),model,turn=0,adjust=0}){
  errors=[]
  if(!page||page.isClosed()||!browser?.isConnected()||++count%12===0)await fresh()
  try{
   bytes=typeof model==='string'?readFileSync(model):model
   const view=views[id]
   const capture=await page.evaluate(input=>window.makePortrait(input),{id,type,model:!!bytes,turn:view?.turn??turn,back:view?.back,adjust,p:!bytes?JSON.parse(JSON.stringify(products.find(p=>p.id===id))):null})
   if(errors.length)throw Error(errors.join(' · '))
   return {...await compose(Buffer.from(capture.png,'base64'),{id}),angle:capture.turn}
  }finally{bytes=null}
 }
 try{return await work(draw)}finally{server.close();server.closeAllConnections();await browser?.close()}
}
export async function portrait(row){return withStudio(draw=>draw(row).then(result=>result.img))}
