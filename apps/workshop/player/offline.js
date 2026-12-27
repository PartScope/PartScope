// The workshop's movable "active" alias should always resolve the current version.
export async function setupOffline(button){
 if(!window.isSecureContext||!navigator.serviceWorker||/\/preview\/[^/]+\/active\//.test(location.pathname))return
 const root=new URL('./',location.href).href
 const source=new URL('sw.js',root).href
 const installed=await navigator.serviceWorker.getRegistration(root)
 if(installed?.scope===root&&installed?.active?.scriptURL!==source)return
 button.hidden=false
 const read=sw=>new Promise(resolve=>{
  const {port1,port2}=new MessageChannel()
  const id=setTimeout(()=>{port1.close();resolve(false)},3000)
  port1.onmessage=e=>{clearTimeout(id);port1.close();resolve(!!e.data?.ready)}
  sw.postMessage('status',[port2])
 })
 const done=()=>{button.disabled=true;button.textContent='可离线查看';button.title='本版本已保存到浏览器。可使用浏览器的安装应用功能。'}
 if(installed?.active?.scriptURL===source&&await read(installed.active))done()
 button.onclick=async()=>{
  button.disabled=true;button.textContent='保存中…'
  try{
   if(installed?.active?.scriptURL===source&&!(await read(installed.active)))await installed.unregister()
   const reg=await navigator.serviceWorker.register(source,{scope:root,updateViaCache:'none'})
   const sw=reg.installing||reg.waiting||reg.active
   if(!sw)throw Error()
   await new Promise((resolve,reject)=>{
    const t=setTimeout(reject,120000)
    const check=()=>{if(['activated','redundant'].includes(sw.state)){clearTimeout(t);sw.removeEventListener('statechange',check);sw.state==='activated'?resolve():reject()}}
    sw.addEventListener('statechange',check)
    check()
   })
   if(!(await read(sw)))throw Error()
   done()
  }catch{
   button.disabled=false;button.textContent='重试保存';button.title='请检查网络、浏览器存储空间及版本目录中的文件是否完整'
  }
 }
}
