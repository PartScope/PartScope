import {workerData,parentPort} from 'node:worker_threads'
import {Library} from '../library.mjs'
import {runOne} from './runs.mjs'
const {base,entry}=workerData,lib=new Library(base)
try{parentPort.postMessage(await runOne(lib,entry))}
catch(e){parentPort.postMessage({error:e.message})}
finally{lib.close()}
