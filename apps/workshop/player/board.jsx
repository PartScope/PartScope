import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Box,Download} from 'lucide-react'
import {Stage} from '@site/features/atlas/Stage.jsx'
import {ProductInfo} from '@site/features/atlas/ProductInfo.jsx'
import {ViewBoundary} from '@site/shared/ViewBoundary.jsx'
import {validateProfile} from '../standard/board.js'
import {setupOffline} from './offline.js'
import '@site/styles.css'
import './board.css'
const read=async file=>{
 const r=await fetch('./'+file)
 if(!r.ok)throw Error('载入失败 '+file)
 return r.json()
}
const root=createRoot(document.getElementById('page'))
function Board({p,def}){
 const chosen=()=>{
  const id=decodeURIComponent(location.hash.slice(1)).split('/').at(-1)
  return /^\d+$/.test(id)&&p.parts[+id]?+id:def.parts.findIndex(q=>q.id===id)
 }
 const [selected,choose]=useState(chosen),[full,setFull]=useState(false),[tab,setTab]=useState(0)
 const [partQuery,setPartQuery]=useState(''),[notice,status]=useState('')
 const install=useRef()
 useEffect(()=>{
  const sync=()=>choose(chosen())
  window.addEventListener('hashchange',sync)
  setupOffline(install.current).catch(()=>{})
  return ()=>window.removeEventListener('hashchange',sync)
 },[])
 const setSelected=i=>{
  choose(i)
  const next=i>=0?'#'+p.id+'/'+i:'#'+p.id
  if(next!==location.hash)history.pushState({},'',next)
 }
 async function share(){
  try{await navigator.clipboard.writeText(location.href);status('已复制当前视角链接')}catch{status('请复制浏览器地址栏中的链接')}
  setTimeout(()=>status(''),2400)
 }
 return <div className="app singleBoard">
  <header className="header"><button className="boardLink" onClick={()=>setSelected(-1)}><Box/>PartScope</button>
   <span>{p.brand} · {p.name}</span><small>v{p.data.version}</small>
   <button ref={install} hidden>离线保存</button>
  </header>
  <main className="workspace">
   <Stage {...{p,selected,setSelected,full,setFull}}/>
   <ProductInfo {...{p,selected,setSelected,tab,setTab,partQuery,setPartQuery,share,def}} standalone>
    <div className="actions"><button className="primary" onClick={()=>{setSelected(-1);setTab(0)}}>返回整板</button><a className="icon" download={p.id+'.glb'} href="./model.glb" aria-label="下载 GLB"><Download/></a></div>
   </ProductInfo>
  </main>
  {notice&&<div className="notice" role="status">{notice}</div>}
 </div>
}
async function start(){
 const [data,def]=await Promise.all([read('product.json'),read('board.json')])
 const issues=validateProfile(def,data)
 if(issues.length)throw Error(issues[0].message)
 window.PS_ASSETS={studio:'./world/studio.hdr',[data.id+'-preview']:data.preview?'./preview.webp':"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'/%3E"}
 const p={...def.catalog,id:data.id,profile:def,data,parts:def.parts.map(({label,title,description})=>[label,title,description]),modelUrl:'./model.glb'}
 document.title=p.name+' · PartScope'
 root.render(<ViewBoundary><Board {...{p,def}}/></ViewBoundary>)
}
start().catch(e=>root.render(<div className="boot"><h2>展示包未能载入</h2><p>{e.message}</p><p>请使用静态 HTTP 服务打开发布目录。</p></div>))
