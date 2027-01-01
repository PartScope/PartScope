import type { ClassicState, ClassicFrame, ClassicView } from '../classic-types.ts'
import { layoutLabels } from '../label-view.ts'

// Cameras, picking and projection live alongside WebGL. DOM text metrics and
// accessibility stay on the page in both the isolated and compatibility paths.
export function classicLabels(root: HTMLElement, state: ClassicState) {
  const tags = [...root.querySelectorAll<HTMLElement>('.pin')],
    lines = [...root.querySelectorAll<SVGPolylineElement>('.connector')],
    axes = [...root.querySelectorAll<SVGGElement>('.axis g')]
  const labels = tags.map((tag) => tag.querySelector('span'))
  return ({ points, directions, w, h, targetZoom, transform, hdr }: ClassicFrame) => {
    const marked: Parameters<typeof layoutLabels>[0] = []
    for (const point of points) {
      const { i, visible } = point
      const tag = tags[i],
        link = lines[i]
      if (!tag || !link) continue
      tag.hidden = !visible
      link.style.display = visible ? '' : 'none'
      const label = labels[i]
      if (visible && label) marked.push({ ...point, tag, label })
    }
    layoutLabels(marked, lines, w, h, state, targetZoom, root)
    for (const [i, [x, y]] of directions.entries()) {
      if (!axes[i]) continue
      const [ln, txt] = axes[i].children
      if (!ln || !txt) continue
      ln.setAttribute('x2', String(x * 24))
      ln.setAttribute('y2', String(-y * 24))
      txt.setAttribute('x', String(x * 33))
      txt.setAttribute('y', String(-y * 33 + 3))
    }
    state.transform = transform
    state.hdr = hdr
  }
}
export function navigationKey(action: ClassicView['action']) {
  return (event: KeyboardEvent) => {
    const bindings: Record<string, string> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowRight: 'right',
      ArrowLeft: 'left',
      '+': 'in',
      '=': 'in',
      '-': 'out',
      Home: 'reset',
      0: 'reset',
    }
    const code = bindings[event.key]
    if (code) {
      action(code)
      event.preventDefault()
    }
  }
}
