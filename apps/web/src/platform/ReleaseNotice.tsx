// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { RefreshCw } from 'lucide-react'
import { msgText } from '@partscope/i18n'
import { useLocale } from '@partscope/i18n/react'

// The running document can be older than its controller. Never use the controller's
// version as the baseline or a first install as evidence that an update is available.
function watchRelease(notify: (id: string) => void) {
  const current = document.querySelector<HTMLMetaElement>('meta[name="partscope-release"]')?.content
  if (!current || location.protocol === 'file:') return
  const workers = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined
  const lifetime = new AbortController()
  const { signal } = lifetime
  let last = current
  let pending = false
  async function check() {
    if (pending || document.hidden || !navigator.onLine) return
    pending = true
    const request = new AbortController()
    const timeout = window.setTimeout(() => request.abort(), 8000)
    const cancel = () => request.abort()
    signal.addEventListener('abort', cancel, { once: true })
    try {
      const response = await fetch('./release.json', {
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: request.signal,
      })
      if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) return
      const data: unknown = await response.json()
      if (!data || typeof data !== 'object' || !('generation' in data)) return
      const next = data.generation
      if (typeof next !== 'string' || !/^[0-9a-f]{18}$/.test(next) || next === last || signal.aborted) return
      last = next
      notify(next === current ? '' : next)
      // Refresh the offline copy too, without reloading any open tab or touching drafts.
      void workers
        ?.getRegistration()
        .then((registration) => registration?.update())
        .catch(() => {})
    } catch {
      // Intermittent connectivity, an offline launch and failed probes are not updates.
    } finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      pending = false
    }
  }
  const timer = window.setInterval(check, 60_000)
  document.addEventListener('visibilitychange', check, { signal })
  window.addEventListener('focus', check, { signal })
  window.addEventListener('online', check, { signal })
  window.addEventListener(
    'pageshow',
    (event) => {
      if (event.persisted) void check()
    },
    { signal },
  )
  workers?.addEventListener('controllerchange', check, { signal })
  void check()
  return () => {
    clearInterval(timer)
    lifetime.abort()
  }
}

export function ReleaseNotice() {
  useLocale()
  const { pathname } = useLocation()
  const [release, setRelease] = useState('')
  const [later, defer] = useState('')
  useEffect(() => watchRelease(setRelease), [])
  if (!release || later === release) return null
  const editing = pathname.startsWith('/build') || pathname === '/community/manage'
  return (
    <aside className="psUpdate" aria-label={msgText('shell.updateAvailable')}>
      <div role="status">
        <RefreshCw aria-hidden="true" />
        <div>
          <strong>{msgText('shell.updateAvailable')}</strong>
          {editing && <small>{msgText('shell.updateSaveFirst')}</small>}
        </div>
      </div>
      <button type="button" className="psUpdateNow" onClick={() => location.reload()}>
        {msgText('shell.updateNow')}
      </button>
      <button type="button" onClick={() => defer(release)}>
        {msgText('shell.updateLater')}
      </button>
    </aside>
  )
}
