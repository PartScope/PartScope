export function viewport(canvas) {
  return { w: canvas.clientWidth, h: canvas.clientHeight, ratio: window.devicePixelRatio || 1 }
}
export function inputEvents(canvas, post, hover = false) {
  const listen = new AbortController()
  const on = (elem, key, fn, opts = {}) => elem.addEventListener(key, fn, { ...opts, signal: listen.signal })
  const old = canvas.style.touchAction
  canvas.style.touchAction = 'none'
  const pointer = (e) => {
    if (e.type === 'pointerdown') canvas.setPointerCapture(e.pointerId)
    if (e.type === 'pointermove' && !hover && !canvas.hasPointerCapture(e.pointerId)) return
    if (e.type === 'wheel') e.preventDefault()
    if (e.type === 'pointerdown') canvas.classList.add('drag')
    if (e.type === 'pointerup' || e.type === 'pointercancel') canvas.classList.remove('drag')
    const rect = canvas.getBoundingClientRect()
    const clientX = e.clientX - rect.left,
      clientY = e.clientY - rect.top
    post('input', {
      type: e.type,
      clientX,
      clientY,
      pageX: clientX,
      pageY: clientY,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      buttons: e.buttons,
      button: e.button,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      deltaY: e.deltaY,
      deltaMode: e.deltaMode,
    })
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'pointerleave', 'wheel'])
    on(canvas, type, pointer, { passive: type !== 'wheel' })
  on(canvas, 'contextmenu', (e) => e.preventDefault())
  for (const type of ['keydown', 'keyup'])
    on(document, type, (e) => {
      if (e.key === 'Control') post('input', { type, key: e.key, code: e.code })
    })
  const visibility = () => post('visibility', document.hidden)
  on(document, 'visibilitychange', visibility)
  visibility()
  const observer = new ResizeObserver(() => post('resize', viewport(canvas)))
  observer.observe(canvas)
  return () => {
    observer.disconnect()
    listen.abort()
    canvas.style.touchAction = old
    canvas.classList.remove('drag')
  }
}
