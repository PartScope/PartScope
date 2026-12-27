import {mountStage,modes} from '../lib/stage.js'
import '../lib/type.css'
import './sheet.css'
import {setupOffline} from './offline.js'
window.PS_ASSETS={...window.PS_ASSETS,studio:"./world/studio.hdr"}
const $=id=>document.getElementById(id)
const el=(tag,t)=>{const x=document.createElement(tag);x.textContent=t;return x}
let stage,selection=''
const grades={verified:'原厂或实测',corroborated:'多源印证',inferred:'推定',observed:'可见',unknown:'未知'}
async function run(){
 const raw=await fetch('./product.json'),data=await raw.json()
 const {width,height,depth}=data.dimensions
 document.title=data.name+' · PartScope'
 $('version').textContent=data.draft?'制作中 · 分件预览':data.sandbox?'校验演练 · 非商品':'v'+data.version
 if(!data.draft)setupOffline($('type')).catch(()=>{})
 $('make').textContent=data.manufacturer+'  /  '+data.variant
 $('title').textContent=data.name
 $('numbers').textContent=[width,height,depth].join(' × ')+' mm'
 $('range').oninput=e=>stage?.act('explode',e.target.value)
 $('reset').onclick=()=>stage?.act('reset')
 $('all').onclick=()=>stage?.act('restore')
 $('focus').onclick=()=>stage?.act('focus',selection)
 const modeNodes={}
 for(const [id,label] of Object.entries(modes)){
  const b=el('button',label)
  $('tools').append(b);b.onclick=()=>stage?.act('view',id);modeNodes[id]=b
 }
 const ui=new Map()
 for(const p of data.components.filter(a=>a.hotspot)){
  const row=el('div','')
  const b=el('button',p.label)
  b.append(el('small',p.id));b.onclick=()=>stage?.act('select',p.id)
  const h=el('button','隐藏')
  h.onclick=()=>stage?.act('mute',p.id)
  row.append(b,h);$('parts').append(row);ui.set(p.id,{b,h})
 }
 $('count').textContent=ui.size+' 个可选部件'
 for(const f of data.specs){
  const row=el('div','')
  row.append(el('small',f.field),el('b',f.value),el('span',grades[f.level]+(f.scope==='sample'?' · 样本':'')||''))
  $('facts').append(row)
 }
 $('scope').textContent=data.notice
 stage=mountStage($('display'),'./model.glb',data,s=>{
  const p=data.components.find(o=>o.id===s.target)
  selection=s.target
  $('now').hidden=!p
  if(p){
   $('now').querySelector('h2').textContent=p.label
   $('now').querySelector('small').textContent=p.size.join(' × ')+' mm · '+grades[p.level]
   $('now').querySelector('p').textContent=p.description
  }
  $('feedback').textContent=s.error||(!s.loaded?'加载本地模型…':s.ibl===false?'环境贴图不可用':'')
  $('feedback').hidden=!$('feedback').textContent
  for(const [id,{b,h}] of ui){
   b.classList.toggle('current',id===s.target);h.textContent=s.muted.includes(id)?'显示':'隐藏'
  }
  for(const [id,b] of Object.entries(modeNodes))b.classList.toggle('current',id===s.view)
  $('range').value=String(s.amount)
 })
}
run().catch(()=>{$('feedback').textContent='无法加载。请通过 HTTP 访问完整的展示目录，并确认浏览器支持 WebGL 2。'})
window.addEventListener('pagehide',event=>{if(!event.persisted)stage?.close()})
