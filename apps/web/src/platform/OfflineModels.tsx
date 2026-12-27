import { useState, useEffect } from 'react'
import { DownloadCloud, CheckCircle2, Pause } from 'lucide-react'
type Snapshot = { total: number; remaining: number; bytes: number; running: boolean; error?: string }
function send(worker: ServiceWorker, op: string): Promise<Snapshot> {
  return new Promise((ok) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = (e) => {
      channel.port1.close()
      ok(e.data)
    }
    worker.postMessage(op, [channel.port2])
  })
}
export default function OfflineModels() {
  const [worker, connect] = useState<ServiceWorker>()
  const [state, report] = useState<Snapshot>()
  const [error, warn] = useState('')
  const supported = 'serviceWorker' in navigator
  useEffect(() => {
    if (!supported) return
    let disposed = false
    const poll = async () => {
      const target = navigator.serviceWorker.controller
      if (!target) return
      const result = await send(target, 'offline-status')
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
    if (!worker || !state) return
    const op = state.running ? 'offline-stop' : 'offline-all'
    warn('')
    report({ ...state, running: true })
    const status = await send(worker, op)
    report(status)
    if (status.error) warn(status.error)
  }
  if (!supported) return <p>此浏览器或站点地址不支持离线缓存。请使用 HTTPS 或 localhost。</p>
  return (
    <section className="offlineModels">
      {state?.total && state.remaining === 0 ? <CheckCircle2 /> : <DownloadCloud />}
      <div>
        <b>
          {!state
            ? '正在准备缓存'
            : !state.total
              ? '离线缓存不可用'
              : !state.remaining
                ? '整库已保存在此浏览器'
                : '离线图鉴'}
        </b>
        <p>浏览过的资源会自动保存。下载完整图鉴后可离线查看全部公开模型。外部资料链接需要联网。</p>
        {state && state.remaining > 0 && (
          <>
            <progress max={state.total} value={state.total - state.remaining} />
            <p>
              {state.total - state.remaining} / {state.total} 个文件 · 剩余{' '}
              {(state.bytes / 1048576).toFixed(1)} MB
            </p>
            <button type="button" className="filter" onClick={() => void start()}>
              {state.running ? (
                <>
                  <Pause />
                  暂停下载
                </>
              ) : (
                <>下载完整图鉴</>
              )}
            </button>
          </>
        )}
        {(state?.error || error) && <p role="alert">{state?.error || error}</p>}
      </div>
    </section>
  )
}
