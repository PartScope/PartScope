import type { RenderJob, Message } from './messages.ts'
// Only code is shared between successive visits. Each mount gets an isolated
// port, canvas and scene. Destroying the worker at every switch can synchronously
// stall Chromium's main thread while a GPU command buffer is still flushing.
export function renderPool<In, Out>(create: () => Worker) {
  let spare: Worker | null = null,
    retire: ReturnType<typeof setTimeout> | undefined
  function release() {
    clearTimeout(retire)
    spare?.terminate()
    spare = null
  }
  if (import.meta.hot) import.meta.hot.dispose(release)
  return () => {
    clearTimeout(retire)
    const thread = spare || create()
    spare = null
    const { port1, port2 } = new MessageChannel()
    const connection: RenderJob<In, Out> = {
      postMessage: (msg, transfer = []) => port1.postMessage(msg, transfer),
      end(failed = false) {
        if (closed) return
        closed = true
        clearTimeout(handshake)
        connection.onmessage = connection.onerror = null
        thread.onerror = null
        port1.postMessage({ op: 'dispose' })
        port1.close()
        if (failed || spare) {
          thread.terminate()
          return
        }
        spare = thread
        retire = setTimeout(release, 25000)
      },
    }
    let closed = false
    const error = (event: { message: string; preventDefault?: () => void }) => {
      event.preventDefault?.()
      connection.onerror?.(event)
    }
    const handshake = setTimeout(() => error({ message: '渲染线程未就绪' }), 15000)
    thread.onerror = error
    port1.onmessageerror = () => error({ message: '渲染数据无法解码' })
    port1.onmessage = (
      event: MessageEvent<Message<Out> | { op: 'boot'; value: boolean; version?: undefined }>,
    ) => {
      if (event.data.op === 'boot') clearTimeout(handshake)
      connection.onmessage?.(event)
    }
    thread.postMessage({ port: port2 }, [port2])
    return connection
  }
}
