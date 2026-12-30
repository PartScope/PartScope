// SPDX-License-Identifier: AGPL-3.0-only
import {useEffect,useState} from 'react'
import {sanitize} from '@partscope/fit/selection'
import {sameWiring,readyWiring,wiringFailures} from './wiring-draft.js'

// The rig is the only consumer of an uncommitted routing configuration. Keep
// the last report available to the editor, export, share and undo handlers.
// Each trial owns a fresh config object so late worker replies cannot commit.
export default function useWiringTrial(config,stage,open,commit){
 const [trial,setTrial]=useState(null)
 const current=open&&trial?.base===config?trial:null
 const pending=!!current?.candidate
 const report=pending?current.baseline:stage
 const cancel=()=>setTrial(null)
 const start=routing=>{
  if(pending||!readyWiring(stage,config)||sameWiring(config.routing,routing))return
  const candidate=sanitize({...config,routing},config)
  if(!sameWiring(candidate.routing,routing)){
   setTrial({base:config,failures:[{code:'invalid'}]})
   return
  }
  setTrial({base:config,candidate,baseline:stage})
 }
 useEffect(()=>{
  if(!trial)return
  if(!current){setTrial(null);return}
  if(!pending||stage?.config!==trial.candidate)return
  // On mobile the canvas can be off screen. We need a settled route, not a frame.
  if(!stage.error&&!readyWiring(stage,trial.candidate))return
  const failures=wiringFailures(trial.baseline,stage,trial.candidate.routing)
  if(failures.length)setTrial({base:config,failures})
  else{
   setTrial(null)
   commit(trial.candidate)
  }
 },[config,trial,current,pending,stage,commit])
 return {report,rigConfig:current?.candidate||config,pending,failures:current?.failures,start,cancel}
}
