// OrbitControls' pointer adapter. Pointer capture, focus and default browser
// actions always stay on the real canvas in the host.
export class Input extends EventTarget {
  ownerDocument = new EventTarget()
  style = {}
  setPointerCapture() {}
  releasePointerCapture() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }
  }
  input({ type, ...props }) {
    const e = Object.assign(new Event(type, { cancelable: true }), props)
    this['on' + type]?.(e)
    if (!['pointermove', 'pointerup', 'keydown', 'keyup'].includes(type)) this.dispatchEvent(e)
    else {
      this.ownerDocument.dispatchEvent(e)
      if (type === 'pointerup' || type === 'pointermove') this.dispatchEvent(e)
    }
  }
}
