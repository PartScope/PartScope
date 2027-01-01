import type { InputPayload } from './messages.ts'
// OrbitControls' pointer adapter. Pointer capture, focus and default browser
// actions always stay on the real canvas in the host.
export type PointerSample = Pick<PointerEvent, 'clientX' | 'clientY' | 'button' | 'buttons'> & {
  pointerType?: string
}
export function pointerSample(e: Event): e is Event & PointerSample {
  return (
    'clientX' in e &&
    typeof e.clientX === 'number' &&
    'clientY' in e &&
    typeof e.clientY === 'number' &&
    'button' in e &&
    typeof e.button === 'number' &&
    'buttons' in e &&
    typeof e.buttons === 'number'
  )
}

// OrbitControls types expect the entire DOM. The worker implements the event,
// sizing and capture methods the control uses on its input surface.
export function orbitSurface(surface: HTMLElement | Input): HTMLElement {
  return surface as HTMLElement
}

export class Input extends EventTarget {
  clientWidth = 0
  clientHeight = 0
  ownerDocument = Object.assign(new EventTarget(), { hidden: false })
  style = {}
  setPointerCapture() {}
  releasePointerCapture() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }
  }
  input({ type, ...props }: InputPayload) {
    const e = Object.assign(new Event(type, { cancelable: true }), props)
    const handler: unknown = Reflect.get(this, 'on' + type)
    if (typeof handler === 'function') handler.call(this, e)
    if (!['pointermove', 'pointerup', 'keydown', 'keyup'].includes(type)) this.dispatchEvent(e)
    else {
      this.ownerDocument.dispatchEvent(e)
      if (type === 'pointerup' || type === 'pointermove') this.dispatchEvent(e)
    }
  }
}
