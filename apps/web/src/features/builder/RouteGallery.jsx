// SPDX-License-Identifier: AGPL-3.0-only
import React,{useMemo,useState} from 'react'
import {ArrowLeft,ArrowUpRight,Cable,ChevronRight,PcCase} from 'lucide-react'
import {useLocale} from '@partscope/i18n/react'
import {inventory} from '@partscope/fit/inventory'
import {sanitize} from '@partscope/fit/selection'
import {Photo} from './Selector.jsx'
import plans from './routes.json'
import './route-gallery.css'

function available(index,c) {
 const ids=['board','cpu','memory','drive','gpu','cooler','psu','chassis'].map(k=>c[k])
 for(const k of ['adapters','fans','rotors'])for(const item of c[k]||[])ids.push(item.id)
 return ids.every(id=>index.lookup.has(id))
}
export function routeExample(index,id) {
 const plan=plans.find(row=>row.id===id)
 return plan&&available(index,plan.config)?sanitize({...plan.config,routing:undefined}):undefined
}
export default function RouteGallery({products}){
 const lang=useLocale(),en=lang==='en'
 const index=useMemo(()=>inventory(products),[products])
 const rows=plans.filter(r=>available(index,r.config))
 const groups=[...new Set(rows.map(r=>r.config.chassis))]
 const [choice,setChoice]=useState('')
 const name=id=>index.lookup.get(id)?.name||id
 return <main className="wireGallery">
  <div className="wgWrap">
   <header>
    <a href="#build"><ArrowLeft/>{en?'PC builder':'装机台'}</a>
    <a href={'./routing.html?lang='+lang}>{en?'Interactive cable lab':'走线交互演示'}<ArrowUpRight/></a>
   </header>
   <h1>{en?'Reference builds':'参考装机'} <span>{rows.length}</span></h1>
   <p>{en?'These examples load a parts list. Change a component and the builder recalculates routes from the installed connectors and case openings. Some paths may be blocked or lack verified dimensions. Check cable lengths and header ratings separately.':'打开参考装机可载入配件清单。更换硬件后，装机台按实际安装的接口和机箱开孔重新计算走线。部分路径可能受阻或缺少尺寸依据，线长和接口负载需另行核对。'}</p>
   <nav aria-label={en?'Cases':'筛选机箱'}>
    {['',...groups].map(id=><button key={id} onClick={()=>setChoice(id)} aria-pressed={choice===id}>{id?name(id):en?'All cases':'全部机箱'} <small>{id?rows.filter(r=>r.config.chassis===id).length:rows.length}</small></button>)}
   </nav>
   <div className="wgGrid">
    {rows.filter(({config:c})=>!choice||choice===c.chassis).map(({id,config:c,links})=>
     <a key={id} href={'#build/routes/'+id}>
      <div className="wgTop"><span>#{id}</span><Cable/>{links} {en?'reference connections':'条参考管线'}<ChevronRight/></div>
      <div className="wgMain"><Photo Icon={PcCase} row={index.lookup.get(c.chassis)}/><div>
       <h2>{name(c.chassis)}</h2>
       <strong>{name(c.board)}</strong><div>{name(c.gpu)}</div>
       <div>{name(c.cooler)} · {name(c.psu)}</div>
      </div></div>
      <footer>{[c.caseProfile,c.psuMount&&('PSU '+c.psuMount),c.rail,c.flipRail&&(en?'Reversed radiator':'冷排反装'),c.flipGpuRail&&(en?'Reversed GPU radiator':'显卡冷排反装'),c.fans?.length&&(c.fans.length+(en?' extra fans':' 把加装风扇')),c.adapters?.length&&(c.adapters.length+(en?' cages':' 个硬盘笼'))].filter(Boolean).join(' · ')|| (en?'Standard layout':'标准布局')}</footer>
     </a>)}
   </div>
   {!rows.length&&<p>{en?'No matching hardware in this library.':'当前模型库中没有配件齐全的参考装机。'}</p>}
  </div>
 </main>
}
