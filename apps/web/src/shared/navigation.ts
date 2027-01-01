// Browse a row of controls without mounting hardware or changing the current
// view as a side effect of moving focus. Enter and Space still activate it.
export function browseButtons(event: React.KeyboardEvent<HTMLElement>) {
  const { key, target, currentTarget } = event
  if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return
  if (
    !(target instanceof HTMLButtonElement) ||
    target.parentElement !== currentTarget ||
    target.tagName !== 'BUTTON'
  )
    return
  const vertical = getComputedStyle(currentTarget).flexDirection === 'column'
  const prev = vertical ? 'ArrowUp' : 'ArrowLeft'
  const next = vertical ? 'ArrowDown' : 'ArrowRight'
  const list = Array.from(
    currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)'),
  ).filter((el) => el.getClientRects().length)
  const i = list.indexOf(target)
  if (i < 0) return
  const n =
    key === 'Home'
      ? 0
      : key === 'End'
        ? list.length - 1
        : key === prev
          ? (i - 1 + list.length) % list.length
          : key === next
            ? (i + 1) % list.length
            : -1
  const nextButton = list[n]
  if (!nextButton) return
  event.preventDefault()
  event.stopPropagation()
  nextButton.focus({ preventScroll: true })
  revealControl(currentTarget, nextButton)
}

// Only scroll the strip itself. scrollIntoView would also jump the stage and
// the surrounding page, particularly when changing a part on a small screen.
export function revealControl(strip: Element, target: Element | null) {
  if (!strip || !target) return
  const bounds = strip.getBoundingClientRect(),
    box = target.getBoundingClientRect()
  const delta = (a: number, b: number, c: number, d: number) =>
    a < c + 4 ? a - c - 4 : b > d - 4 ? b - d + 4 : 0
  if (strip.scrollWidth > strip.clientWidth) {
    const dx = delta(box.left, box.right, bounds.left, bounds.right)
    // Snap-to-start strips may round a short edge adjustment backwards.
    // Aim for the central snap point whenever the new target was clipped.
    if (dx)
      strip.scrollLeft +=
        getComputedStyle(strip).scrollSnapType === 'none'
          ? dx
          : (box.left + box.right - bounds.left - bounds.right) / 2
  }
  if (strip.scrollHeight > strip.clientHeight)
    strip.scrollTop += delta(box.top, box.bottom, bounds.top, bounds.bottom)
}
// The strip switches axes on small screens. A direct deep link may also
// precede font loading. Recheck on size changes only, so deliberate manual
// scrolling stays put. Keep keyboard focus in view when it differs from
// the selection.
export function followSelection(strip: Element | null) {
  if (!strip) return
  const reveal = () => {
    const focused = document.activeElement
    const target =
      strip.contains(focused) && focused?.matches('button:focus-visible')
        ? focused
        : strip.querySelector('button[aria-pressed="true"]')
    revealControl(strip, target)
  }
  reveal()
  const observer = new ResizeObserver(reveal)
  observer.observe(strip)
  for (const child of strip.children) observer.observe(child)
  return () => observer.disconnect()
}
