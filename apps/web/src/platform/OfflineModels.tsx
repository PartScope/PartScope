import { $t } from '@partscope/i18n'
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
function send(worker: ServiceWorker, op: string): Promise<Snapshot> {
  return new Promise((ok) => {
    const channel = new MessageChannel()
    const finish = (value: Snapshot) => {
      clearTimeout(timer)
      channel.port1.close()
      ok(value)
    }
    const timeout = () =>
      finish({ total: 0, remaining: 0, bytes: 0, running: false, error: '缓存服务暂时没有响应，正在重试。' })
    const timer = setTimeout(timeout, 10000)
    channel.port1.onmessage = (e) => finish(e.data)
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
            error: '请检查网络与浏览器存储权限，再刷新页面。',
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
  if (!supported) return <p>{$t('此浏览器或站点地址不支持离线缓存。请使用 HTTPS 或 localhost。')}</p>
  return (
    <section className="offlineModels">
      {state?.total && state.remaining === 0 ? <CheckCircle2 /> : <DownloadCloud />}
      <div>
        <b>
          {$t(
            !state
              ? '正在准备缓存'
              : !state.total
                ? '离线缓存不可用'
                : !state.remaining
                  ? '整库已保存在此浏览器'
                  : state.paused && !state.running
                    ? '下载已暂停'
                    : '离线图鉴',
          )}
        </b>
        <p>{$t('浏览过的资源会自动保存。下载完整图鉴后可离线查看全部公开模型。外部资料链接需要联网。')}</p>
        {state && state.remaining > 0 && (
          <>
            <progress
              aria-label={$t('图鉴文件下载进度')}
              max={state.total}
              value={state.total - state.remaining}
            />
            <p>
              {state.total - state.remaining} / {$t(state.total)} {$t('个文件 · 剩余')}{' '}
              {(state.bytes / 1048576).toFixed(1)} MiB
            </p>
            <button
              type="button"
              className="filter"
              disabled={pending || (state.running && state.paused)}
              onClick={() => void start()}
            >
              {$t(
                state.running ? (
                  <>
                    <Pause />
                    {$t(state.paused ? '正在暂停' : '暂停下载')}
                  </>
                ) : state.error ? (
                  '重试下载'
                ) : state.paused ? (
                  '继续下载'
                ) : (
                  '下载完整图鉴'
                ),
              )}
            </button>
          </>
        )}
        {state?.error && <p role="alert">{$t(state.error)}</p>}
      </div>
    </section>
  )
}
