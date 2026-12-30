// SPDX-License-Identifier: AGPL-3.0-only
import * as T from 'three'
const clip = (t, a, b) => Math.max(a, Math.min(t, b))
const add = (a, b, s) => a.map((x, k) => x + b[k] * s)
// Slit lips use the fitted FLUX PRO grommet section (workshop 43 / frame.mjs).
// Open only around swept insulation. No overlay on the visible side of a cable.
function leaf(panel, d, t, paint) {
  const isTall = panel.size[1] > 25,
    lower = panel.at[1] < 0
  const [xc, gcy, z] = panel.gate.at
  const yc = gcy + (isTall ? (lower ? 9.5 : -9.5) : 0)
  const W = panel.size[0] + 1.04,
    H = isTall ? 99 : 10.41
  const n = Math.ceil(W / 0.65),
    m = Math.ceil(H / 0.65)
  const gap = new Float32Array((n + 1) * (m + 1)).fill(6)
  for (const s of d.sol) {
    if (s.line.kind !== 'wire') continue
    for (const track of s.tracks || []) {
      const radius = track.r
      const step = radius + 6.45
      const deposit = (a, b, c) => {
        const u = ((a - xc + W / 2) * n) / W,
          v = ((b - yc + H / 2) * m) / H
        const distanceZ = Math.max(0, c < z ? z - c - 3.1 : c - z - 0.55)
        if (distanceZ > step) return
        const dx = (step * n) / W,
          dy = (step * m) / H
        for (let j = Math.max(0, Math.floor(v - dy)); j <= Math.min(m, Math.ceil(v + dy)); j++) {
          const h = (((j - v) * H) / m) ** 2 + distanceZ ** 2
          for (let i = Math.max(0, Math.floor(u - dx)); i <= Math.min(n, Math.ceil(u + dx)); i++) {
            const k = j * (n + 1) + i
            gap[k] = Math.min(gap[k], Math.sqrt((((i - u) * W) / n) ** 2 + h) - radius)
          }
        }
      }
      for (let k = 1; k < track.p.length; k++) {
        const q = track.p[k],
          p = track.p[k - 1]
        if (
          Math.abs(q[2] - z) > step + 7 ||
          Math.abs(q[0] - xc) > W * 0.5 + step + 5 ||
          Math.abs(q[1] - yc) > H * 0.5 + step + 5
        )
          continue
        for (let a = 0; a < 3; a++)
          deposit(
            q[0] + (a * (p[0] - q[0])) / 3,
            q[1] + (a * (p[1] - q[1])) / 3,
            q[2] + (a * (p[2] - q[2])) / 3,
          )
      }
    }
  }
  const vertices = [],
    faces = [],
    colors = []
  for (let j = 0; j <= m; j++)
    for (let i = 0; i <= n; i++) {
      const k = j * (n + 1) + i,
        x = (i / n - 0.5) * W,
        y = (j / m - 0.5) * H,
        r = gap[k]
      const f = clip(1 - (r - 0.65) / 5, 0, 1),
        curl = 2.43 * f * f
      const slope = y - x * 0.509
      const seam = isTall
        ? Math.min(...[-24, 0, 24].map((s) => Math.abs(slope - s)))
        : Math.min(...[-16, 16].map((v) => Math.abs(x + Math.sign(v) * 0.36 * y - v)))
      const a = clip((seam - 0.13) / 0.52, 0, 1)
      const shade = 0.32 + 0.68 * a
      const v = new T.Color(isTall ? 0x744135 : 0x703e33).multiplyScalar(shade * (1 - 0.48 * f))
      colors.push(v.r, v.g, v.b)
      vertices.push(xc + x, yc + y, z - curl - 0.3 * (1 - a))
      if (!i || !j) continue
      const xx = x - W / n / 2,
        yy = y - H / m / 2
      if (isTall) {
        if ((lower && yy > H / 2 - (W / 2 - xx) * 0.509) || (!lower && yy < -H / 2 + (W / 2 + xx) * 0.509))
          continue
      }
      const tri = (a, b, c) => {
        if (Math.min(gap[a], gap[b], gap[c]) > 0.87) faces.push(a, b, c)
      }
      tri(k - n - 2, k - n - 1, k)
      tri(k - n - 2, k, k - 1)
    }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setIndex(faces)
  geo.computeVertexNormals()
  const mesh = new T.Mesh(geo, paint)
  mesh.name = '开缝护口 · ' + panel.label
  mesh.userData.trim = 'flap'
  return mesh
}
export function trim(d) {
  const group = new T.Group()
  group.name = '柔性护口与分线器'
  const mat = new T.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.91,
  })
  for (const panel of d.world.tray.windows)
    if (panel.owner?.startsWith('boot-') && panel.id !== 'hub-slant' && panel.axis === 2)
      group.add(leaf(panel, d, null, mat))
  const shell = new T.MeshStandardMaterial({ color: 0x202228, roughness: 0.56 })
  const badge = new T.MeshStandardMaterial({ color: 0xe2a973, roughness: 0.5 })
  function box(p, size, mat) {
    const m = new T.Mesh(new T.BoxGeometry(...size), mat)
    m.position.fromArray(p)
    group.add(m)
    return m
  }
  for (let j of d.junctions || []) {
    const c = j.center
    box(c, [18.5, 7.65, 5.94], shell)
    box(add(c, [1, 0, 0], 0.4), [0.55, 8.1, 6.3], badge)
    box(add(c, [-1, 0, 0.55], 3.6), [6.25, 4, 2.15], shell)
  }
  for (let adapter of d.adapters || []) {
    const { volume, core, axis, from, side, ends } = adapter
    const sizes = volume.min.map((n, k) => volume.max[k] - n)
    const o = box(core, sizes, shell)
    o.name = '分线器 ' + adapter.id
    for (let v of [-1, 0, 1]) {
      const u = add(core, axis, v * 2.65)
      box([u[0], u[1], u[2] - 3.75], axis[0] ? [0.6, 17, 0.15] : [17, 0.6, 0.15], shell)
    }
    const dot = add(core, side, -9.4)
    box([dot[0], dot[1], dot[2] - 3.8], [2.8, 2.8, 0.3], badge)
  }
  return group
}
export function mount() {
  if (globalThis.proofTrim?.parent) proofTrim.parent.remove(proofTrim)
  const m = (globalThis.proofTrim = trim(globalThis.sceneFile))
  shot.world.add(m)
  shot.draw()
  return m.children.length
}
