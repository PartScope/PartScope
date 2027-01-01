import type { XY } from '../engine/project-types.ts'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { W, H, holes, list, palette, routes, pins, vias, padsFor } from './target.ts'

const dims = {
  mask: [0.09, 0.46],
  gold: [0.95, 0.24],
  tin: [0.84, 0.34],
  ceramic: [0.05, 0.52],
  plastic: [0.05, 0.49],
  resin: [0.05, 0.64],
  aluminium: [0.83, 0.31],
  ink: [0.18, 0.32],
  layer: [0.04, 0.78],
  label: [0, 0.5],
}
const mats = new Map<string, T.MeshStandardMaterial>()
for (const key of Object.keys(dims) as (keyof typeof dims)[]) {
  const [metalness, roughness] = dims[key]
  mats.set(
    key,
    new T.MeshStandardMaterial({ name: 'PS04_' + key, color: palette[key], metalness, roughness }),
  )
}
const rect = (w: number, h: number, r: number) => {
  const s = new T.Shape(),
    x = w / 2,
    y = h / 2
  s.moveTo(-x + r, -y)
  s.lineTo(x - r, -y)
  s.quadraticCurveTo(x, -y, x, -y + r)
  s.lineTo(x, y - r)
  s.quadraticCurveTo(x, y, x - r, y)
  s.lineTo(-x + r, y)
  s.quadraticCurveTo(-x, y, -x, y - r)
  s.lineTo(-x, -y + r)
  s.quadraticCurveTo(-x, -y, -x + r, -y)
  return s
}
function make(p: (typeof list)[number]) {
  const root = new T.Group()
  root.name = p.id
  root.userData.partscopeId = p.id
  root.position.set(p.x - W / 2, H / 2 - p.y, p.z)
  const groups = new Map<string, T.BufferGeometry[]>()
  function mesh(g: T.BufferGeometry, key: string, x = 0, y = 0, z = 0, angle = 0) {
    g.rotateZ(-angle)
    g.translate(x, -y, z)
    const batch = groups.get(key) ?? []
    groups.set(key, batch)
    if (g.index) g = g.toNonIndexed()
    batch.push(g)
  }
  const box = (w: number, h: number, d: number, key: string, x = 0, y = 0, z = 0, r = 0.01, angle = 0) =>
    mesh(
      r
        ? new RoundedBoxGeometry(w, h, d, 1, Math.min(r, Math.min(w, h, d) * 0.48))
        : new T.BoxGeometry(w, h, d),
      key,
      x,
      y,
      z,
      angle,
    )
  function disk(r: number, d: number, key: string, x: number, y: number, z: number) {
    mesh(new T.CylinderGeometry(r, r, d, 40).rotateX(Math.PI / 2), key, x, y, z)
  }
  function ring(r: number, h: number, key: string, x: number, y: number, z: number) {
    mesh(new T.RingGeometry(r, h, 64), key, x, y, z)
  }
  function line(a: XY, b: XY, w: number, key: string, z: number) {
    const x = b[0] - a[0],
      y = b[1] - a[1],
      l = Math.hypot(x, y)
    if (l > 0.001)
      box(
        l + w * 0.53,
        w,
        0.012,
        key,
        (a[0] + b[0]) * 0.5 - p.x,
        (a[1] + b[1]) * 0.5 - p.y,
        z,
        0,
        Math.atan2(y, x),
      )
  }
  if (p.id === 'PCB') {
    const shape = rect(W - 0.12, H - 0.12, 2.7)
    for (const [x, y] of holes) {
      const path = new T.Path()
      path.absarc(x - p.x, p.y - y, 1.55, 0, Math.PI * 2, true)
      shape.holes.push(path)
      const a = x - p.x,
        b = y - p.y
      ring(1.56, 2.69, 'gold', a, b, 0.812)
      mesh(new T.RingGeometry(1.56, 2.69, 64).rotateX(Math.PI), 'gold', a, b, -0.812)
      for (let i = 0; i < 10; i++) {
        const v = (i * Math.PI) / 5
        disk(0.158, 0.024, 'tin', a + Math.cos(v) * 2.22, b + Math.sin(v) * 2.22, 0.818)
      }
    }
    mesh(
      new T.ExtrudeGeometry(shape, {
        depth: 1.48,
        bevelEnabled: true,
        bevelSegments: 2,
        bevelSize: 0.06,
        bevelThickness: 0.06,
        curveSegments: 16,
      }),
      'mask',
      0,
      0,
      -0.74,
    )
    for (const { a, b, layer, width } of routes) line(a, b, width, 'ink', layer === 'F.Cu' ? 0.807 : -0.807)
    for (const v of vias) {
      for (const sign of [-1, 1]) {
        disk(0.39, 0.017, 'gold', v.x - p.x, v.y - p.y, 0.82 * sign)
        disk(0.184, 0.017, 'plastic', v.x - p.x, v.y - p.y, 0.83 * sign)
      }
    }
    for (const f of pins) {
      const sign = f.layer === 'F.Cu' ? 1 : -1
      for (const [, x, y, w, h] of f.group)
        box(w, h, 0.03, 'tin', f.x - p.x + x, f.y - p.y + y, sign * 0.82, 0)
    }
    for (const f of list.filter((q) => ['socket', 'ic', 'passive'].includes(q.kind))) {
      const w = f.w / 2 + 0.55,
        h = f.h / 2 + 0.55,
        sign = f.side === 'back' ? -1 : 1
      for (const i of [-1, 1])
        for (const j of [-1, 1]) {
          const a: XY = [f.x + i * w, f.y + j * h]
          line(a, [a[0] - i * Math.min(w * 0.6, 1.4), a[1]], 0.14, 'label', sign * 0.821)
          line(a, [a[0], a[1] - j * Math.min(h * 0.6, 1.4)], 0.14, 'label', sign * 0.821)
        }
    }
    for (let x = 0; x <= 32; x++) {
      const t = x % 4 === 0 ? 1.95 : 0.93
      box(0.155, t, 0.012, 'label', x - 16, 23 - t / 2, 0.814, 0)
    }
    const font: Record<string, string> = {
      P: '110101110100100',
      S: '111100111001111',
      '0': '111101101101111',
      '4': '101101111001001',
      '-': '000000111000000',
    }
    for (const [i, c] of [...'PS-04'].entries())
      for (let j = 0; j < 15; j++)
        if (font[c]?.[j] === '1')
          box(
            0.59,
            0.59,
            0.014,
            'label',
            -31 + i * 2.8 + (j % 3) * 0.7,
            -22 + Math.floor(j / 3) * 0.7,
            0.823,
            0,
          )
    for (let i = 0; i < 9; i++) box(1.18, 1.62, 0.014, 'gold', 19.4 + i * 1.51, -21, 0.823, 0)
  } else if (p.id === 'HS1') {
    box(21, 21, 1.6, 'aluminium', 0, 0, -2.2, 0.29)
    for (let i = -7; i <= 7; i++) box(0.7, 20.4, 4.5, 'aluminium', i * 1.365, 0, 0.75, 0.15)
  } else if (p.kind === 'ic') {
    const front = p.id === 'U1',
      scale = front ? 1 : -1
    box(p.w - 1.5, p.h - (front ? 1.5 : 0), p.d - 0.24, 'resin', 0, 0, 0.1 * scale, 0.28)
    disk(0.49, 0.04, 'tin', -p.w * 0.5 + 1.95, -p.h * 0.5 + 1.95, (p.d * 0.5 - 0.02) * scale)
    const legs = padsFor(p.id)
    for (const [, x, y] of legs) {
      const lateral = Math.abs(x) > p.w / 2 - 1.5
      box(
        lateral ? 1.07 : 0.41,
        lateral ? 0.41 : 1.07,
        0.24,
        'tin',
        lateral ? Math.sign(x) * (p.w / 2 - 0.535) : x,
        lateral ? y : Math.sign(y) * (p.h / 2 - 0.535),
        scale * (0.12 - p.d / 2),
        0.055,
      )
      box(
        lateral ? 0.43 : 0.41,
        lateral ? 0.41 : 0.43,
        0.55,
        'tin',
        lateral ? Math.sign(x) * (p.w / 2 - 0.78) : x,
        lateral ? y : Math.sign(y) * (p.h / 2 - 0.78),
        scale * (0.37 - p.d / 2),
        0.085,
      )
    }
    for (let i = 0; i < 3; i++)
      box(p.w * 0.27 - i * 0.32, 0.17, 0.012, 'tin', 0, -0.46 + i * 0.71, scale * (p.d * 0.5 - 0.012), 0)
  } else if (p.kind === 'socket') {
    const full = p.id === 'J1',
      base = full ? 1.65 : 1.1
    box(p.w, p.h, base, 'plastic', 0, 0, (base - p.d) / 2, 0.19)
    for (const i of [-1, 1]) {
      box(0.8, p.h - 0.08, p.d - 0.5, 'plastic', (i * (p.w - 0.8)) / 2, 0, 0.25, 0.12)
      box(p.w - 1.6, 0.8, p.d - 0.5, 'plastic', 0, (i * (p.h - 0.8)) / 2, 0.25, 0.12)
    }
    for (const [, x, y] of padsFor(p.id)) {
      box(0.72, 0.72, p.d - 0.92, 'gold', x, y, -0.18, 0.11)
      disk(0.643, 0.31, 'tin', x, y, base - p.d / 2 + 0.117)
    }
  } else {
    box(2.42, 1.34, 1.02, 'ceramic', 0, 0, 0, 0.12)
    for (const i of [-1, 1]) box(0.44, p.h, p.d, 'tin', i * 1.08, 0, 0, 0.085)
  }
  for (const [key, geos] of groups) {
    const mesh = new T.Mesh(mergeGeometries(geos), mats.get(key))
    mesh.name = p.id + '_' + key
    root.add(mesh)
  }
  return root
}
export async function fixtureGLB() {
  const group = new T.Group()
  group.name = 'PS04'
  group.scale.setScalar(0.001)
  for (const p of list) group.add(make(p))
  const shim = !globalThis.FileReader
  if (shim)
    Object.defineProperty(globalThis, 'FileReader', {
      configurable: true,
      writable: true,
      value: class FileReader {
        result?: ArrayBuffer
        onloadend?: () => void
        readAsArrayBuffer(blob: Blob) {
          blob.arrayBuffer().then((v) => {
            this.result = v
            this.onloadend?.()
          })
        }
      },
    })
  try {
    const out = await new GLTFExporter().parseAsync(group, { binary: true, onlyVisible: true })
    if (!(out instanceof ArrayBuffer)) throw Error('Expected binary GLB')
    return Buffer.from(out)
  } finally {
    if (shim) Reflect.deleteProperty(globalThis, 'FileReader')
    group.traverse((n) => {
      if (n instanceof T.Mesh) n.geometry.dispose()
    })
  }
}
