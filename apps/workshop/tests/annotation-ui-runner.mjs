// Bundle a private test entry in memory. The local server exposes only
// this one synthetic shell and its compiled JS, never workshop records.
// API replies (including images) stay in an isolated browser context.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {build,normalizePath} from 'vite'
import {chromium} from 'playwright-core'
import {policy,recipes} from '../rules/contract.mjs'

const root=fileURLToPath(new URL('..',import.meta.url))
export async function preview({doc,data,image,visit,route='bom',supplement}){
 const id=doc.id,key='annotation-ui-entry',entry=normalizePath(fileURLToPath(new URL('../ui/Embedded.jsx',import.meta.url)))
 const module='import React from "react";import {createRoot} from "react-dom/client";import Embedded from '+JSON.stringify(entry)+';createRoot(document.getElementById("test-root")).render(React.createElement(Embedded))'
 const bundle=await build({root,configFile:false,mode:'studio',publicDir:false,envFile:false,logLevel:'error',
  plugins:[{name:key,resolveId:id=>id===key?key:null,load:id=>id===key?module:null}],
  build:{write:false,minify:false,target:'es2022',rollupOptions:{input:key}}})
 const scripts=new Map(bundle.output.map(q=>['/'+q.fileName,q]))
 const start=bundle.output.find(q=>q.isEntry).fileName
 const server=createServer((req,res)=>{
  if(req.url==='/'){
   res.setHeader('Content-Type','text/html;charset=utf-8')
   return res.end('<!DOCTYPE html><html lang="zh-CN"><meta name="viewport" content="width=device-width, initial-scale=1"><body style="margin:0"><div id="test-root" style="height:100dvh"></div><script type="module" src="/'+start+'"></script></body></html>')
  }
  const asset=scripts.get(req.url)
  if(!asset){res.writeHead(404);return res.end()}
  res.setHeader('Content-Type','application/javascript')
  res.end(asset.code)
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const base='http://127.0.0.1:'+server.address().port
 let browser
 try{
  for(const channel of ['chrome','msedge',null]){
   try{browser=await chromium.launch({headless:true,...(channel?{channel}:{})});break}catch{}
  }
  if(!browser)throw Error('Chrome, Edge or Chromium is required for the independent UI test')
  const ctx=await browser.newContext({ locale: 'zh-CN', viewport:{width:1440,height:900},serviceWorkers:'block'})
  const project={id,name:doc.identity.name,category:doc.category,manufacturer:doc.identity.manufacturer,photos:2}
  const audit={stages:policy.stages.map(([id,label,help])=>({id,label,help,count:0})),issues:[],warnings:[],ready:false}
  const state={data,errors:[],refused:[],requests:[],photos:[]}
  await ctx.route('**/*',async route=>{
   const request=route.request(),u=new URL(request.url()),path=u.pathname
   if(request.method()!=='GET'||u.origin!==base){state.refused.push(path);return route.abort()}
   if(path==='/'||scripts.has(path))return route.continue()
   if(!path.startsWith('/api/'))return route.fulfill({status:204})
   state.requests.push(path)
   if(path==='/api/bootstrap')return route.fulfill({json:{projects:[project],policy,recipes,samples:[]}})
   if(path==='/api/projects')return route.fulfill({json:[project]})
   if(path==='/api/projects/'+id)return route.fulfill({json:{rev:state.rev??data.rev,doc,audit}})
   if(supplement&&path==='/api/crew/compare'&&u.searchParams.get('project')===id){
    const {body,mime}=await supplement(u)
    if(!body)return route.fulfill({status:404,json:{error:'Unknown comparison'}})
    return route.fulfill(mime?{body,contentType:mime}:{json:body})
   }
   if(path==='/api/annotations/'+id)return route.fulfill(state.stale?{status:409,json:{error:'修订变化'}}:{json:state.data})
   if(path==='/api/live/'+id+'/events')return route.fulfill({status:204})
   const approved=state.data.donor
   if(approved&&path==='/api/crew/'+state.data.order.key+'/donor-image'){
    const item=approved.sources.find(s=>s.id===u.searchParams.get('source')&&s.hash===u.searchParams.get('hash'))
    if(item)return route.fulfill({contentType:'image/png',body:await image(item)})
   }
   const src=path.match(/^\/api\/projects\/[^/]+\/source\/([^/]+)\/image$/)
   if(src){
    const item=doc.sources.find(s=>s.id===src[1]&&s.format==='image'&&!s.quarantine)
    if(item){
     state.photos.push({id:item.id,hash:u.searchParams.get('hash'),thumb:u.searchParams.get('thumb')==='1'})
     return route.fulfill({contentType:item.mime||'image/png',body:await image(item,u.searchParams)})
    }
   }
   state.refused.push(path)
   return route.fulfill({status:404,json:{error:'No such fixture'}})
  })
  const page=await ctx.newPage()
  page.setDefaultTimeout(9500)
  page.on('pageerror',e=>state.errors.push(e.message))
  await page.goto(base+'/#workshop/'+id+'/'+route,{waitUntil:'domcontentloaded'})
  await page.locator(route==='bom'?'.annDesk,.assemblyWork,.fatal h2':'.sourceNav,.fatal h2').first().waitFor()
  await page.locator('.annOverlay').waitFor({state:'hidden'})
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))))
  return await visit(page,state)
 }finally{await browser?.close();server.closeAllConnections();server.close()}
}
