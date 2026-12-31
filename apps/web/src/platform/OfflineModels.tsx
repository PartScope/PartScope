import { $t, msgText } from '@partscope/i18n'
import { useState, useEffect } from 'react'
import { DownloadCloud, CheckCircle2, Pause } from 'lucide-react'
type Snapshot = {
  total: number
  remaining: number
  bytes: number
  running: boolean
  paused?: boolean
  error?: string
}
function snapshot(v: unknown): v is Snapshot {
  if (typeof v !== 'object' || v === null) return false
  return (
    'total' in v &&
    typeof v.total === 'number' &&
    'remaining' in v &&
    typeof v.remaining === 'number' &&
    'bytes' in v &&
    typeof v.bytes === 'number' &&
    'running' in v &&
    typeof v.running === 'boolean' &&
    (!('paused' in v) || typeof v.paused === 'boolean') &&
    (!('error' in v) || typeof v.error === 'string')
  )
}
function send(worker: ServiceWorker, op: string): Promise<Snapshot> {
  return new Promise((ok) => {
    const channel = new MessageChannel()
    const finish = (value: Snapshot) => {
      clearTimeout(timer)
      channel.port1.close()
      ok(value)
    }
    const timeout = () =>
      finish({
        total: 0,
        remaining: 0,
        bytes: 0,
        running: false,
        error: msgText('shell.theCacheServiceIsNotRespondingRetrying'),
      })
    const timer = setTimeout(timeout, 10000)
    channel.port1.onmessage = (e: MessageEvent<unknown>) => (snapshot(e.data) ? finish(e.data) : timeout())
    try {
      worker.postMessage(op, [channel.port2])
    } catch {
      timeout()
    }
  })
}
export default function OfflineModels() {
  const [worker, connect] = useState<ServiceWorker>()
  const [state, report] = useState<Snapshot>()
  const [pending, wait] = useState(false)
  const supported = 'serviceWorker' in navigator
  useEffect(() => {
    if (!supported) return
    let disposed = false
    let checking = false
    const since = Date.now()
    const poll = async () => {
      const target = navigator.serviceWorker.controller
      if (checking) return
      if (!target) {
        if (Date.now() - since > 12000)
          report({
            total: 0,
            remaining: 0,
            bytes: 0,
            running: false,
            error: msgText('shell.checkYourConnectionAndBrowserStoragePermissions'),
          })
        return
      }
      checking = true
      const result = await send(target, 'offline-status')
      checking = false
      if (!disposed) {
        report(result)
        connect(target)
      }
    }
    void poll()
    const id = setInterval(() => void poll(), 1300)
    return () => {
      disposed = true
      clearInterval(id)
    }
  }, [supported])
  const start = async () => {
    if (!worker || !state || pending) return
    const op = state.running ? 'offline-stop' : 'offline-all'
    wait(true)
    const status = await send(worker, op)
    report(status)
    wait(false)
  }
  if (!supported) return <p>{msgText('shell.offlineStorageIsUnavailableHereUseHttps')}</p>
  return (
    <section className="offlineModels">
      {state?.total && state.remaining === 0 ? <CheckCircle2 /> : <DownloadCloud />}
      <div>
        <b>
          {!state
            ? msgText('shell.preparingCache')
            : !state.total
              ? msgText('shell.offlineCacheUnavailable')
              : !state.remaining
                ? msgText('shell.allModelsAreSavedInThisBrowser')
                : state.paused && !state.running
                  ? msgText('shell.downloadPaused')
                  : msgText('shell.offlineAtlas')}
        </b>
        <p>{msgText('shell.viewedAssetsAreSavedAutomaticallyDownloadThe')}</p>
        {state && state.remaining > 0 && (
          <>
            <progress
              aria-label={msgText('shell.atlasDownloadProgress')}
              max={state.total}
              value={state.total - state.remaining}
            />
            <p>
              {state.total - state.remaining} / {$t(state.total)} {msgText('shell.filesRemaining')}{' '}
              {(state.bytes / 1048576).toFixed(1)} MiB
            </p>
            <button
              type="button"
              className="filter"
              disabled={pending || (state.running && state.paused)}
              onClick={() => void start()}
            >
              {state.running
                ? $t(
                    <>
                      <Pause />
                      {state.paused ? msgText('shell.pausing') : msgText('shell.pauseDownload')}
                    </>,
                  )
                : state.error
                  ? msgText('shell.retryDownload')
                  : state.paused
                    ? msgText('shell.resumeDownload')
                    : msgText('shell.downloadEntireAtlas')}
            </button>
          </>
        )}
        {state?.error && <p role="alert">{$t(state.error)}</p>}
      </div>
    </section>
  )
}
