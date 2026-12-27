import { layoutLabels } from '../label-view.js'

// Cameras, picking and projection live alongside WebGL. DOM text metrics and
// accessibility stay on the page in both the isolated and compatibility paths.
export function classicLabels(root, state) {
  const tags = [...root.querySelectorAll('.pin')],
    lines = [...root.querySelectorAll('.connector')],
    axes = [...root.querySelectorAll('.axis g')]
  const labels = tags.map((tag) => tag.querySelector('span'))
  return ({ points, directions, w, h, targetZoom, transform, hdr }) => {
    for (const point of points) {
      const { i, visible } = point
      const tag = tags[i],
        link = lines[i]
      if (!tag || !link) {
        point.visible = false
        continue
      }
      tag.hidden = link.hidden = !visible
      link.style.display = visible ? '' : 'none'
      if (visible) {
        point.tag = tag
        point.label = labels[i]
      }
    }
    layoutLabels(points, lines, w, h, state, targetZoom, root)
    for (const [i, [x, y]] of directions.entries()) {
      if (!axes[i]) continue
      const [ln, txt] = axes[i].children
      ln.setAttribute('x2', x * 24)
      ln.setAttribute('y2', -y * 24)
      txt.setAttribute('x', x * 33)
      txt.setAttribute('y', -y * 33 + 3)
    }
    state.transform = transform
    state.hdr = hdr
  }
}
export function navigationKey(action) {
  return (event) => {
    const code = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowRight: 'right',
      ArrowLeft: 'left',
      '+': 'in',
      '=': 'in',
      '-': 'out',
      Home: 'reset',
      0: 'reset',
    }[event.key]
    if (code) {
      action(code)
      event.preventDefault()
    }
  }
}
