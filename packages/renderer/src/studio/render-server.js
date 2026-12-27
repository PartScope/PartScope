// Three.js, shaders and recipe modules stay loaded between products. No model,
// typed array, WebGL context or outstanding request should be held in this scope.
export function renderServer(open) {
  let active
  let supported = false
  if (typeof self.requestAnimationFrame === 'function' && typeof OffscreenCanvas === 'function') {
    const probe = new OffscreenCanvas(1, 1).getContext('webgl2')
    supported = !!probe
    probe?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  self.onmessage = ({ data: { port } }) => {
    active?.()
    let closed = false
    const send = (op, value, version) => {
      if (!closed) port.postMessage({ op, value, version })
    }
    const receive = open(send)
    const close = () => {
      if (closed) return
      closed = true
      active = null
      port.onmessage = null
      port.close()
      receive({ data: { op: 'dispose' } })
    }
    active = close
    port.onmessage = (event) => {
      if (event.data.op === 'dispose') close()
      else if (!closed) receive(event)
    }
    send('boot', supported)
  }
}
