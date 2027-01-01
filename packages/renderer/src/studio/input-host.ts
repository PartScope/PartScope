import type { InputOperations } from './messages.ts'
type InputSender = (
  ...args: { [K in keyof InputOperations]: [K, InputOperations[K]] }[keyof InputOperations]
) => void
export function viewport(canvas: HTMLCanvasElement) {
  return { w: canvas.clientWidth, h: canvas.clientHeight, ratio: window.devicePixelRatio || 1 }
}
export function inputEvents(canvas: HTMLCanvasElement, post: InputSender, hover = false) {
  const listen = new AbortController()
  const on = <K extends keyof GlobalEventHandlersEventMap>(
    elem: GlobalEventHandlers,
    key: K,
    fn: (e: GlobalEventHandlersEventMap[K]) => void,
    opts: AddEventListenerOptions = {},
  ) => elem.addEventListener(key, fn, { ...opts, signal: listen.signal })
  const old = canvas.style.touchAction
  canvas.style.touchAction = 'none'
  const pointer = (e: PointerEvent | WheelEvent) => {
    if (e.type === 'pointerdown' && 'pointerId' in e) canvas.setPointerCapture(e.pointerId)
    if (e.type === 'pointermove' && 'pointerId' in e && !hover && !canvas.hasPointerCapture(e.pointerId))
      return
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
      pointerId: 'pointerId' in e ? e.pointerId : undefined,
      pointerType: 'pointerType' in e ? e.pointerType : undefined,
      buttons: e.buttons,
      button: e.button,
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      deltaY: 'deltaY' in e ? e.deltaY : undefined,
      deltaMode: 'deltaMode' in e ? e.deltaMode : undefined,
    })
  }
  for (const type of [
    'pointerdown',
    'pointermove',
    'pointerup',
    'pointercancel',
    'pointerleave',
    'wheel',
  ] as const)
    on(canvas, type, pointer, { passive: type !== 'wheel' })
  on(canvas, 'contextmenu', (e) => e.preventDefault())
  for (const type of ['keydown', 'keyup'] as const)
    on(document, type, (e) => {
      if (e.key === 'Control') post('input', { type, key: e.key, code: e.code })
    })
  const visibility = () => post('visibility', document.hidden)
  document.addEventListener('visibilitychange', visibility, { signal: listen.signal })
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
