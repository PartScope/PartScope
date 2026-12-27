// Both packaged boards and procedural parts project into CSS pixels.
// Keep each 3D anchor fixed. Only the clickable target and its caption
// are laid out on the overlay. Neither can intercept another target.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const overlaps = (a, b, gap = 2) => a.l < b.r + gap && a.r > b.l - gap && a.t < b.b + gap && a.b > b.t - gap
function square(x, y, r) {
  return { l: x - r, t: y - r, r: x + r, b: y + r }
}
function obstacles(root) {
  if (!root?.getBoundingClientRect) return []
  const stage = root.getBoundingClientRect(),
    out = []
  for (const el of root.querySelectorAll(
    '.stageTop>div,.viewerNav .cam,.axisButton,.stageFinish,.coolingDock,.sampleSwitch',
  )) {
    const b = el.getBoundingClientRect()
    if (b.width && b.height)
      out.push({
        l: b.left - stage.left,
        r: b.right - stage.left,
        t: b.top - stage.top,
        b: b.bottom - stage.top,
      })
  }
  return out
}

// Move to the closest free edge or corner. Seats are processed in stable
// source order so orbiting past coincident anchors does not reorder the DOM.
export function placeTargets(points, w, h, reserved = [], size = 34) {
  const r = size / 2,
    margin = r + 3,
    placed = [],
    taken = reserved.slice()
  for (const p of points) {
    if (!p.visible || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    const x = clamp(p.x, margin, w - margin),
      y = clamp(p.y, margin, h - margin)
    let result = { x, y },
      best = Infinity
    if (taken.some((b) => overlaps(square(x, y, r), b))) {
      const xs = [x],
        ys = [y]
      for (const b of taken) {
        xs.push(b.l - margin, b.r + margin)
        ys.push(b.t - margin, b.b + margin)
      }
      for (const u of xs)
        for (const v of ys) {
          if (u < margin || u > w - margin || v < margin || v > h - margin) continue
          const cost = (u - x) ** 2 + (v - y) ** 2
          if (cost >= best || taken.some((q) => overlaps(square(u, v, r), q))) continue
          best = cost
          result = { x: u, y: v }
        }
    }
    const box = square(result.x, result.y, r)
    placed.push({ ...p, px: result.x, py: result.y, box })
    taken.push(box)
  }
  return placed
}

function captions(placed, reserved, w, h, selected, targetZoom) {
  const used = [...reserved, ...placed.map((p) => p.box)]
  for (const dir of [-1, 1]) {
    const left = dir < 0
    const order = placed
      .filter((p) => (p.side || (p.px < w / 2 ? -1 : 1)) === dir)
      .sort((a, b) => a.py + (a.dy || 0) * h - b.py - (b.dy || 0) * h || a.i - b.i)
    let last = 0
    for (const [j, p] of order.entries()) {
      const { px: x, py: y, lw } = p,
        half = (p.lh || 33) / 2
      const top = h < 340 ? half + 5 : Math.min(h / 3, half + 62)
      const bottom = h - half - (h > 330 ? 43 : 5)
      const desired = y + (p.dy || 0) * h
      const aim = clamp(desired, top, Math.max(top, bottom - (order.length - j - 1) * (2 * half + 6)))
      const edge = w < 610 ? 14 : Math.max(36, w * (left ? 0.063 : 0.084))
      const ideal = left ? Math.min(x - 34 - lw, edge) : Math.max(x + 34, w - edge - lw)
      const tx = clamp(ideal, 9, w - lw - 9)
      const ty = clamp(aim, top, bottom)
      const compact = (w < 580 || h < 270 || targetZoom > 1.5 || lw > w * 0.4) && selected !== p.i
      // The fallback is a keyboard/hover caption on the quieter side.
      p.lx = clamp(x + (x < w / 2 ? 23 : -lw - 23), 6, w - lw - 6)
      p.ly = clamp(y, half + 6, h - half - 6)
      p.compact = true
      if (compact) continue
      let best = Infinity
      for (const u of [tx, left ? 9 : w - lw - 9]) {
        if ((left ? x - u - lw : u - x) < 21) continue
        const options = [ty, Math.max(top, last + half + 5)]
        for (const q of used) {
          if (q.r < u - 4 || q.l > u + lw + 4) continue
          options.push(q.t - half - 5, q.b + half + 5)
        }
        for (const v of options) {
          if (v < top || v > bottom || v - half < last + 4) continue
          const cost = Math.abs(v - aim) + Math.abs(u - tx) * 0.45
          if (cost >= best || used.some((a) => overlaps({ l: u, t: v - half, r: u + lw, b: v + half }, a, 4)))
            continue
          best = cost
          p.lx = u
          p.ly = v
          p.compact = false
        }
      }
      if (!p.compact) {
        last = p.ly + half
        used.push({ l: p.lx, t: p.ly - half, r: p.lx + lw, b: last })
      }
    }
  }
  return placed
}

export function layoutLabels(points, lines, w, h, state, targetZoom, root) {
  const active = points.filter((p) => p.visible)
  if (!active.length) return
  // Read all geometry before writing transforms. Repeated layouts per
  // individual pin were especially expensive on the larger motherboards.
  const reserved = obstacles(root)
  for (const p of active) {
    p.lw = p.label.offsetWidth
    p.lh = p.label.offsetHeight
  }
  const placed = placeTargets(active, w, h, reserved, active[0].tag.offsetWidth || 34)
  for (const p of captions(placed, reserved, w, h, state.selected, targetZoom)) {
    const { i, tag, label, x, y, px, py, compact, lx, ly, lw } = p
    const shifted = Math.abs(x - px) + Math.abs(y - py) > 2
    tag.style.transform = 'translate(' + px + 'px,' + py + 'px)'
    tag.toggleAttribute('data-dot', compact)
    tag.toggleAttribute('data-shifted', shifted)
    if (shifted) {
      tag.style.setProperty('--pin-x', x - px + 'px')
      tag.style.setProperty('--pin-y', y - py + 'px')
    }
    label.style.left = lx - px + 'px'
    label.style.top = ly - py + 'px'
    const coords = shifted ? [x + ',' + y, px + ',' + py] : [px + ',' + py]
    if (!compact) {
      const ledge = lx + (lx < px ? lw + 1 : -1)
      const bend = px + Math.sign(ledge - px) * Math.min(Math.abs(ly - py), Math.abs(ledge - px) * 0.76)
      coords.push(bend + ',' + ly, ledge + ',' + ly)
    }
    lines[i].setAttribute('points', coords.join(' '))
    lines[i].style.display = compact && !shifted ? 'none' : ''
  }
}
