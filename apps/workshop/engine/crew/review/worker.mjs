// Keep the worker entry independent of the importable metrology module.
// Both the receipt replayer and inspection use the same aperture solver.
import {parentPort,workerData} from 'node:worker_threads'
import {Library} from '../../library.mjs'
import {need} from '../../util.mjs'
import {contentDigest} from '../../audit.mjs'
import {measure} from './measure.mjs'
import {admission} from './gates.mjs'

if(workerData?.scope==='crew-inspect/1'&&parentPort){
 const lib=new Library(workerData.base)
 let message
 try{
  const {doc}=lib.read(workerData.id,workerData.rev)
  need(contentDigest(doc)===workerData.content,'工单版本已变化')
  if(workerData.admission||(!doc.sandbox&&!workerData.lines)){
   const gate=admission(lib,doc)
   need(!gate.issues.length&&workerData.admission===gate.stamp,
    gate.issues[0]?.issue||'复测前收据或上游见证已经变化',409,'STALE')
  }
  message={value:await measure(lib,doc,workerData.lines)}
 }catch(e){message={failure:String(e.message).slice(0,1500),code:e.code}}
 finally{lib.close()}
 parentPort.postMessage(message)
}
