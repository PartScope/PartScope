import { $t } from '@partscope/i18n'
import React from 'react'
import marks from './brands.json'
import {brandKey} from './brand-key.js'

// Keep separate files so switching a product loads only its own logo.
const assets=import.meta.glob('./marks/*',{eager:true,query:'?url&no-inline',import:'default'})

export function Vendor({p}){
 const key=brandKey(p.brand)
 const custom=p.brandMark
 const mark=custom?{w:custom.width||84,cn:custom.cn||p.cn||'',tone:custom.tone==='color'?'color':'mono'}:Object.hasOwn(marks,key)&&marks[key]
 const src=custom?.src||(mark?.file&&assets['./marks/'+mark.file])
 const [failed,fail]=React.useState('')
 // Some workshop entries use cn for a category or model name. Only carry
 // sample status and co-brand credits through to the catalog header.
 const raw=String(p.cn||'')
 const cn=mark?(raw.includes(' × ')?raw.replace(/\s+联名电源$/,''):mark.cn):raw
 const brand=$t(p.brand)
 const label=$t(cn)
 const caption=label?.startsWith(brand+' · ')?label.slice(brand.length+3):label
 const title=[caption!==brand?caption:'',mark&&p._bundle?.scope==='local'?$t('本机样品'):''].filter(Boolean).join(' · ')
 return <>
  {src&&failed!==src
   ?<img className={'vendor '+(mark.tone||'mono')} data-vendor={key} width={mark.w} height="28"
      src={src} alt={$t(p.brand)} title={$t(p.brand)} onError={()=>fail(src)}/>
   :<b className="vendorFallback">{$t(p.brand)}</b>}
  {title&&<span className="vendorName" title={title}>{title}</span>}
 </>
}
