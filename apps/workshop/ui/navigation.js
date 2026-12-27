import {useLayoutEffect} from 'react'

// Project and station lists have their own scrollports. Never move the site
// shell while bringing a deep-linked selection into view.
export function revealSelection(list){
 const item=list?.querySelector('[aria-current="page"]')
 if(!item||!list.clientHeight)return
 const parent=list.getBoundingClientRect(),line=item.getBoundingClientRect()
 if(line.top<parent.top||line.bottom>parent.bottom)
  list.scrollTop+=line.top-parent.top-(parent.height-line.height)/2
}

// Scope tab order to an open mobile panel. Native dialogs take priority.
export function usePanelFocus(ref,open,selector,close){
 useLayoutEffect(()=>{
  const panel=ref.current?.querySelector(selector)
  if(!open||!panel)return
  const root=panel.getRootNode(),previous=root.activeElement
  const controls=()=>[...panel.querySelectorAll('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex="0"]')].filter(el=>el.getClientRects().length&&el.tabIndex>=0)
  function keydown(e){
   if(root.querySelector('dialog[open]')||e.defaultPrevented)return
   if(e.key==='Escape'){e.preventDefault();close();return}
   if(e.key!=='Tab')return
   const items=controls(),first=items[0],last=items.at(-1)
   if(!first)return
   if(!panel.contains(root.activeElement)||root.activeElement===(e.shiftKey?first:last)){
    e.preventDefault()
    ;(e.shiftKey?last:first).focus()
   }
  }
  const entry=panel.querySelector('[aria-current="page"]')||controls()[0]
  entry?.focus({preventScroll:true})
  panel.addEventListener('keydown',keydown)
  return ()=>{
   panel.removeEventListener('keydown',keydown)
   if(previous?.isConnected)previous.focus({preventScroll:true})
  }
 },[ref,open,selector,close])
}
