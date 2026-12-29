// Per-frame camera plans. No per-board names or absolute world origins.
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {readJSON} from './common.mjs'
import {displacements} from '../../lib/motion-space.js'
import {spreadCovers} from '@partscope/renderer/boards/spread'

export function readSocketInputs(dir){
 const local=name=>existsSync(resolve(dir,name))?readJSON(resolve(dir,name)):undefined
 return {def:local('board.json'),arrays:local('contacts.json')?.arrays||[]}
}
export function socketPlans(p,{def,arrays}){
 if(!def?.views?.explode||!arrays?.length)return
 const model={components:p.components,skill:{explodeSpace:p.explodeSpace||'world'}}
 const byId=new Map(p.components.map(q=>[q.id,q]))
 const overview=spreadCovers(def.views.explode,def,byId),offset={...overview.offset}
 const t=overview.amount||1,shift=displacements(model,t)
 const sockets={}
 const positions=id=>byId.get(id).center.map((v,i)=>v+(i===1?-1:1)*shift.get(id)[i]+(offset[id]?.[i]||0))
 for(const {owner,covers=[],openLinkage}of arrays){
  const body=byId.get(owner),cap=byId.get(covers[0])
  if(!body||!cap||!covers.every(k=>byId.has(k)))continue
  const [x,y,z]=positions(owner),[u,v,w]=positions(cap.id)
  const width=(body.size[0]+cap.size[0])*.5+9
  if(Math.abs(x-u)<width&&Math.abs(y-v)<(body.size[1]+cap.size[1])*.5+9){
   // Slide an already lifted cap and every attached label together. Use
   // the side opposite the camera so that the projected opening stays free.
   const sign=overview.direction?.[0]>0?-1:1
   const dx=x-u+sign*(width+Math.max(0,w-z)*.18)
   for(const k of covers){
    const [a,b,c]=offset[k]||[0,0,0]
    offset[k]=[a+dx,b,c]
   }
  }
  const main=def.shots?.[owner]?.main
  const around=Array.isArray(main?.frame)?main.frame:[main?.frame||owner]
  const frame=[...new Set([...around,owner,...covers])].filter(id=>byId.has(id))
  const opening=positions(cap.id)[0]-x
  const direction=[-.11*Math.sign(opening),-.105,1]
  const detail={...main,view:'detail',target:owner,frame:main?.frame||owner,direction:main?.direction||direction,hidden:[...covers],lit:[]}
  if(openLinkage){
   const linkage=def.shots?.[openLinkage]?.main?.linkage
   if(!linkage?.tracks?.[openLinkage]||linkage.states?.at(-1)?.[1]!==1||
      !Object.keys(linkage.tracks).every(id=>byId.has(id))||covers.includes(openLinkage)||
      linkage.tracks[owner])throw Error('压框需要使用图鉴中可操作的完整开合机构')
   Object.assign(detail,{linkage,joint:1})
  }
  const closed={view:'detail',frame,target:owner,direction,hidden:[],fit:1.24,lit:[]}
  sockets[owner]={detail,covered:closed,lift:{view:'explode',amount:t,frame,target:owner,direction,hidden:[],fit:1.2,lit:[]}}
 }
 if(!Object.keys(sockets).length)return
 for(const shot of Object.values(sockets))shot.lift.offset=offset
 return {explode:{...overview,offset},sockets}
}
