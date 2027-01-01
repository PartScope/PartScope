import { $t, msgText } from '@partscope/i18n'
import React, { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

// The only scrolling child is a native strip. Its paging controls sit
// outside the scrollport so the last item never hides under a button.
export default function PagedRow({
  name,
  className,
  current,
  children,
}: React.PropsWithChildren<{ name: string; className: string; current?: string | number }>) {
  const port = useRef<HTMLDivElement>(null),
    root = useRef<HTMLDivElement>(null)
  const [state, set] = useState(0)
  useLayoutEffect(() => {
    const el = port.current,
      box = root.current
    if (!el || !box) return
    let frame = 0
    const measure = () => {
      frame = 0
      if (!box.clientWidth) return
      const overflow = el.scrollWidth > box.clientWidth + 1
      const next = !overflow
        ? 0
        : 1 + (el.scrollLeft > 1 ? 2 : 0) + (el.scrollWidth - el.clientWidth - el.scrollLeft > 1 ? 4 : 0)
      set(next)
    }
    const size = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const ro = new ResizeObserver(size)
    ro.observe(box)
    ro.observe(el)
    for (const child of el.children) ro.observe(child)
    el.addEventListener('scroll', size, { passive: true })
    measure()
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      el.removeEventListener('scroll', size)
    }
  }, [React.Children.count(children)])
  const overflow = !!state
  useLayoutEffect(() => {
    const el = port.current
    if (!el) return
    const item = el.querySelector('[aria-current="step"],[aria-pressed="true"],.on')
    if (!item || !overflow) return
    const a = el.getBoundingClientRect(),
      b = item.getBoundingClientRect()
    if (b.left < a.left || b.right > a.right)
      el.scrollBy({ left: (b.left + b.right - a.left - a.right) / 2, behavior: 'instant' })
  }, [current, overflow])
  function page(dir: number) {
    const el = port.current
    if (!el) return
    const rect = el.getBoundingClientRect(),
      amount = el.clientWidth - 12
    if (amount <= 0) return
    const list = Array.from(el.children, (q) => q.getBoundingClientRect())
    const item =
      dir > 0
        ? list.find((b) => b.right > rect.right + 1)
        : list.reverse().find((b) => b.left < rect.left - 1)
    if (!item) return
    const change = dir > 0 ? item.left - rect.left - 8 : item.right - rect.right + 8
    el.scrollBy({
      left: dir * Math.min(amount, Math.max(35, dir * change)),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  return (
    <div
      className={'pagedRow paged-' + className}
      role="group"
      aria-label={$t(name)}
      data-scroll={overflow || undefined}
      ref={root}
    >
      {overflow && (
        <button
          type="button"
          className="rowArrow"
          title={msgText('workshop.previousGroupOf', name)}
          aria-label={msgText('workshop.previousGroupOf', name)}
          disabled={!(state & 2)}
          onClick={() => page(-1)}
        >
          <ChevronLeft size={17} />
        </button>
      )}
      <div className={className} ref={port}>
        {children}
      </div>
      {overflow && (
        <button
          type="button"
          className="rowArrow"
          title={msgText('workshop.nextGroupOf', name)}
          aria-label={msgText('workshop.nextGroupOf', name)}
          disabled={!(state & 4)}
          onClick={() => page(1)}
        >
          <ChevronRight size={17} />
        </button>
      )}
    </div>
  )
}
