import { useLayoutEffect, useRef, useState } from 'react'

// Never remap vertical wheel events. All scrollable groups also work with
// a conventional wheel mouse through the adjacent, labelled controls.
export function usePager(refresh: string, table = false) {
  const ref = useRef<HTMLDivElement>(null)
  const [flags, set] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) {
      set(0)
      return
    }
    let frame = 0
    const measure = () => {
      frame = 0
      const more = el.scrollWidth - el.clientWidth
      set(el.clientWidth && more > 1 ? (el.scrollLeft > 1 ? 1 : 0) | (more - el.scrollLeft > 1 ? 2 : 0) : 0)
    }
    function resize() {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const align = () => {
      const card = !table && el.querySelector<HTMLElement>('.product.chosen')
      if (!card || !el.clientWidth) return
      if (el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).flexDirection === 'column') {
        if (card.offsetTop < el.scrollTop) el.scrollTop = card.offsetTop
        else if (card.offsetTop + card.offsetHeight > el.scrollTop + el.clientHeight)
          el.scrollTop = card.offsetTop + card.offsetHeight - el.clientHeight
        return
      }
      const x = card.offsetLeft
      if (x < el.scrollLeft - 1 || x + card.offsetWidth > el.scrollLeft + el.clientWidth + 1)
        el.scrollTo({ left: x, behavior: 'instant' })
    }
    const watch = new ResizeObserver(() => {
      align()
      resize()
    })
    watch.observe(el)
    for (const n of [el.firstElementChild, el.lastElementChild]) if (n) watch.observe(n)
    el.addEventListener('scroll', resize, { passive: true })
    align()
    measure()
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      el.removeEventListener('scroll', resize)
    }
  }, [refresh])
  function page(dir: number) {
    const el = ref.current
    if (!el) return
    const cols = el.querySelectorAll<HTMLElement>(table ? 'thead th' : ':scope > *')
    const first = cols[table ? 1 : 0]
    if (!first) return
    const offset = table ? (cols[0]?.offsetWidth ?? 0) : 0
    const block = (cols[table ? 2 : 1]?.offsetLeft || first.offsetLeft + first.offsetWidth) - first.offsetLeft
    const count = Math.max(1, Math.floor((el.clientWidth - offset - 2) / Math.max(block, 1)))
    el.scrollBy({
      left: dir * count * block,
      behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
    })
  }
  return { ref, page, prev: !!(flags & 1), next: !!(flags & 2), overflow: !!flags }
}
