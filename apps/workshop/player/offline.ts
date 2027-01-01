import { msgText } from '@partscope/i18n'
// The workshop's movable "active" alias should always resolve the current version.
export async function setupOffline(button: HTMLButtonElement | null) {
  if (
    !button ||
    !window.isSecureContext ||
    !navigator.serviceWorker ||
    /\/preview\/[^/]+\/active\//.test(location.pathname)
  )
    return
  const root = new URL('./', location.href).href
  const source = new URL('sw.js', root).href
  const installed = await navigator.serviceWorker.getRegistration(root)
  if (installed?.scope === root && installed?.active?.scriptURL !== source) return
  button.hidden = false
  const read = (sw: ServiceWorker) =>
    new Promise<boolean>((resolve) => {
      const { port1, port2 } = new MessageChannel()
      const id = setTimeout(() => {
        port1.close()
        resolve(false)
      }, 3000)
      port1.onmessage = (e: MessageEvent<{ ready?: boolean }>) => {
        clearTimeout(id)
        port1.close()
        resolve(!!e.data?.ready)
      }
      sw.postMessage('status', [port2])
    })
  const done = () => {
    button.disabled = true
    button.textContent = msgText('atlas.viewerOfflineReady')
    button.title = msgText('atlas.viewerOfflineNote')
  }
  if (installed?.active?.scriptURL === source && (await read(installed.active))) done()
  button.onclick = async () => {
    button.disabled = true
    button.textContent = msgText('atlas.viewerSaving')
    try {
      if (installed?.active?.scriptURL === source && !(await read(installed.active)))
        await installed.unregister()
      const reg = await navigator.serviceWorker.register(source, { scope: root, updateViaCache: 'none' })
      const sw = reg.installing || reg.waiting || reg.active
      if (!sw) throw Error()
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(reject, 120000)
        const check = () => {
          if (['activated', 'redundant'].includes(sw.state)) {
            clearTimeout(t)
            sw.removeEventListener('statechange', check)
            if (sw.state === 'activated') resolve()
            else reject()
          }
        }
        sw.addEventListener('statechange', check)
        check()
      })
      if (!(await read(sw))) throw Error()
      done()
    } catch {
      button.disabled = false
      button.textContent = msgText('atlas.viewerRetry')
      button.title = msgText('atlas.viewerCheckFiles')
    }
  }
}
