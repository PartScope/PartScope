import { msgText } from '@partscope/i18n'
// Keep the hash (product, part and/or builder view) on one recovery attempt.
// A stale tab with unsaved workshop edits gets an explicit choice.
const recoveryKey = 'ps:module-recovery'
function reload() {
  const url = new URL(window.location.href)
  url.searchParams.set('refresh', Date.now().toString(36))
  window.location.replace(url.href)
}
export function enableRecovery() {
  const url = new URL(location.href)
  if (url.searchParams.has('refresh')) {
    url.searchParams.delete('refresh')
    history.replaceState(history.state, '', url.href)
  }
  window.addEventListener('vite:preloadError', (e) => {
    if (!navigator.onLine) return
    const editing =
      /^#\/?(?:workshop|build|community\/manage)(?:\/|$)/.test(location.hash) ||
      !!document.querySelector('dialog[open]')
    let recent = true
    try {
      recent = Date.now() - Number(sessionStorage.getItem(recoveryKey) || 0) < 60000
      if (!recent && !editing) sessionStorage.setItem(recoveryKey, String(Date.now()))
    } catch {
      /* Private browsing may disable session storage. */
    }
    if (!editing && !recent) {
      e.preventDefault()
      reload()
      return
    }
    if (document.getElementById('ps-refresh')) return
    const bar = document.createElement('div')
    bar.id = 'ps-refresh'
    bar.setAttribute('role', 'alert')
    bar.textContent = editing
      ? msgText('shell.newAssetsAreRequiredSaveYourChanges')
      : msgText('shell.couldnTLoadTheViewerAssets')
    const button = document.createElement('button')
    button.textContent = msgText('shell.reloadThisPage')
    button.onclick = reload
    bar.append(button)
    document.body.append(bar)
  })
}
