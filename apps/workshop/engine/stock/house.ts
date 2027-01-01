import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { BoxGeometry, CylinderGeometry } from 'three'
import { z } from 'zod'
import { StockMesh } from './shape.ts'
import { insertMesh, inserts } from './lga.ts'
import { need } from '../util.ts'

// Board-independent construction. No silkscreen, inferred value, location or board name
// belongs in these package generators. The seating plane is z=0 in millimetres.
const dim = z.number().min(0.15).max(120)
const lead = z.number().min(0.12).max(1.3)
const pitch = z.number().min(0.2).max(5.08)
const coating = z.enum(['dark', 'white', 'charcoal', 'polymer'])
const length = z.number().min(0).max(9).default(3)
export const forms = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('lga'), format: z.enum(Object.keys(inserts)) }).strict(),
  z
    .object({
      kind: z.literal('fan'),
      pins: z.union([z.literal(3), z.literal(4)]),
      color: coating.default('polymer'),
      length,
    })
    .strict(),
  z
    .object({
      kind: z.literal('header'),
      columns: z.number().int().min(1).max(40),
      rows: z.number().int().min(1).max(3),
      pitch,
      omit: z.array(z.number().int().positive()).max(64).default([]),
      pin: lead.default(0.62),
      height: dim.default(8.46),
      color: coating.default('polymer'),
      length,
    })
    .strict(),
  z
    .object({
      kind: z.literal('qfn'),
      width: dim,
      depth: dim,
      height: dim,
      pitch,
      pins: z.number().int().min(4).max(256).multipleOf(4),
      lead: lead.default(0.24),
      pad: z.number().min(0).max(50).default(0),
    })
    .strict(),
  z.object({ kind: z.literal('choke'), width: dim, depth: dim, height: dim }).strict(),
  z
    .object({
      kind: z.literal('passive'),
      family: z.enum(['capacitor', 'resistor']),
      width: dim,
      depth: dim,
      height: dim,
    })
    .strict(),
])
const seq = (n: number) => Array.from({ length: n }, (_, i) => i)
const both = [-1, 1]
export function kitDefinition(input: unknown) {
  const p = forms.parse(input)
  const k = p.kind
  if (k === 'lga') {
    const spec = inserts[p.format]
    need(spec, 'Unknown socket format')
    return {
      group: 'connector',
      title: spec.title,
      mount: 'smd',
      pitch: spec.pitch,
      pins: spec.count,
      footprint: p.format + '_INSERT',
      params: p,
    }
  }
  if (k === 'fan')
    return {
      group: 'fan',
      title: p.pins + ' 针风扇插座 · ' + (p.color === 'white' ? '浅色' : '深色'),
      mount: 'tht',
      pitch: 2.54,
      pins: p.pins,
      footprint: 'FAN_1x0' + p.pins + '_P2.54_Latched',
      params: p,
    }
  if (k === 'header') {
    const n = p.columns * p.rows
    need(
      new Set(p.omit).size === p.omit.length && p.omit.every((v) => v <= n) && p.omit.length < n,
      '缺针编号超出范围或重复',
    )
    need(p.pitch > p.pin * 1.67 && p.height > 3, '针距相对针宽过小，或插针高度不足')
    const key = p.rows + 'x' + String(p.columns).padStart(2, '0') + '_P' + p.pitch
    return {
      group: 'pinHeader',
      title:
        p.rows + ' × ' + p.columns + ' 排针' + (p.omit.length ? ' · 缺 ' + p.omit.join('/') + ' 脚' : ''),
      mount: 'tht',
      pitch: p.pitch,
      pins: n - p.omit.length,
      footprint: 'HEADER_' + key + (p.omit.length ? '_NC' + p.omit.join('_') : ''),
      params: p,
    }
  }
  const size = p.width + 'x' + p.depth + 'x' + p.height
  if (k === 'qfn') {
    need(
      p.lead < p.pitch - 0.025 &&
        (p.pins / 4 - 1) * p.pitch + p.lead + 1.05 < Math.min(p.width, p.depth) &&
        p.pad + 1.22 < Math.min(p.width, p.depth) &&
        p.height >= 0.33,
      'QFN 的焊盘、引脚和封装尺寸不匹配',
    )
    return {
      group: 'semiconductor',
      title: 'QFN-' + p.pins + ' · ' + size,
      mount: 'smd',
      pitch: p.pitch,
      pins: p.pins,
      footprint: 'QFN-' + p.pins + '_' + size + '_P' + p.pitch + '_EP' + p.pad,
      params: p,
    }
  }
  if (k === 'choke') need(Math.min(p.width, p.depth, p.height) > 1.54, '该模压电感模板不适用于微型件')
  return {
    group: k === 'choke' ? 'inductor' : p.family,
    title:
      (k === 'choke' ? '一体成型电感' : p.family === 'resistor' ? '贴片电阻' : '贴片陶瓷电容') + ' · ' + size,
    mount: 'smd',
    pitch: null,
    pins: 2,
    footprint: (k === 'choke' ? 'L_Molded_' : p.family === 'resistor' ? 'R_' : 'C_') + size,
    params: p,
  }
}
export async function author(input: unknown) {
  const def = kitDefinition(input),
    p = def.params
  const m = new StockMesh()
  const solid = (key: string, g: import('three').BufferGeometry, x: number, y: number, z: number) => {
    g.translate(x, y, z)
    m.add(
      key,
      g.getAttribute('position').array,
      g.getAttribute('normal').array,
      g.index?.array || seq(g.getAttribute('position').count),
    )
    g.dispose()
  }
  const block = (key: string, x: number, y: number, z: number, w: number, h: number, t: number, r = 0) => {
    need(Math.min(w, h, t) > 0.001, '生成时出现无效的机械尺寸')
    const g = r
      ? new RoundedBoxGeometry(w, h, t, 1, Math.min(r, Math.min(w, h, t) * 0.44))
      : new BoxGeometry(w, h, t)
    solid(key, g, x, y, z + t / 2)
  }
  const circle = (key: string, x: number, y: number, z: number, r: number, t: number) =>
    solid(key, new CylinderGeometry(r, r, t, 28).rotateX(Math.PI / 2), x, y, z + t / 2)
  function post(x: number, y: number, z: number, w: number, h: number, key = 'pin') {
    const b = new CylinderGeometry(
      (w * 0.65) / Math.SQRT2,
      w / Math.SQRT2,
      Math.min(w * 0.52, h * 0.15),
      4,
      1,
      false,
      Math.PI / 4,
    )
    const curb = w * 0.5
    solid(key, b.rotateX(Math.PI / 2), x, y, h - curb * 0.48)
    block(key, x, y, z, w, w, h - z - curb + 0.015, 0.022)
  }
  if (p.kind === 'lga') insertMesh(p.format, m, solid)
  else if (p.kind === 'fan') {
    const w = 2.54 * p.pins + 0.53,
      bias = p.pins === 4 ? -1.118 : 0
    block(p.color, 0, 0, 0.154, w, 5.79, 2.11, 0.17)
    block(p.color, 0, 2.25, 2.19, w, 1.21, 5.73, 0.147)
    block(p.color, bias, 1.78, 6.64, 6.72, 0.824, 1.22, 0.155)
    for (const s of both) {
      block(p.color, bias + 3.378 * s, 1.58, 1.82, 0.51, 1.83, 5.65, 0.095)
      block(p.color, (w * 0.5 - 0.667) * s, -1.18, 0, 0.847, 1.81, 0.334, 0.07)
    }
    for (let j = 0; j < p.pins; j++) {
      const x = (j - (p.pins - 1) * 0.5) * 2.54
      post(x, 0, -p.length, 0.632, 9.83)
      circle('nickel', x, 0, 2.24, 0.604, 0.119)
    }
  } else if (p.kind === 'header') {
    const { rows, columns, color, height, pitch } = p
    const h = Math.min(pitch, 2.38)
    for (const i of seq(columns))
      for (const j of seq(rows)) {
        const x = (i - (columns - 1) / 2) * pitch,
          y = (j - (rows - 1) / 2) * pitch
        const num = i * rows + 1 + j
        const d = pitch * 0.977
        block(color, x, y, 0.095, d, d, h, Math.min(0.24, pitch * 0.138))
        if (p.omit.includes(num)) circle('dark', x, y, h + 0.085, p.pin * 0.61, 0.013)
        else post(x, y, -p.length, p.pin, height)
      }
  } else {
    const { width: w, depth: d, height: h } = p
    if (p.kind === 'qfn') {
      block('polymer', 0, 0, 0.063, w - 0.02, d - 0.02, h - 0.063, 0.113)
      circle('mark', -w * 0.335, d * 0.335, h - 0.005, Math.min(w * 0.048, 0.204), 0.011)
      if (p.pad) block('nickel', 0, 0, 0, p.pad, p.pad, 0.112, 0.043)
      for (const s of both)
        for (let i = 0; i < p.pins / 4; i++) {
          const t = (i - (p.pins / 4 - 1) / 2) * p.pitch
          block('nickel', t, s * (d / 2 - 0.228), 0, p.lead, 0.456, 0.19, 0.027)
          block('nickel', s * (w / 2 - 0.228), t, 0, 0.456, p.lead, 0.19, 0.027)
        }
    } else if (p.kind === 'choke') {
      block('ferrite', 0, 0, 0.021, w - 0.183, d - 0.112, h - 0.24, 0.285)
      block('charcoal', 0, 0, 0.31, w, d, h - 0.31, 0.307)
      for (const s of both)
        block('nickel', s * w * 0.408, 0, 0, w * 0.184, d * 0.831, Math.min(h * 0.39, 0.99), 0.087)
    } else {
      const r = Math.min(h, d) * 0.107,
        band = w * 0.215
      block(
        p.family === 'capacitor' ? 'ceramic' : 'white',
        0,
        0,
        h * 0.078,
        w * 0.731,
        d * 0.957,
        h * 0.829,
        r,
      )
      if (p.family === 'resistor') block('dark', 0, 0, h * 0.64, w * 0.7, d * 0.967, h * 0.36, r)
      for (const s of both) block('nickel', (s * (w - band)) / 2, 0, 0, band, d, h, r)
    }
  }
  return { ...(await m.write()), definition: def }
}
export const starterKits = [
  ['fan-4', { kind: 'fan', pins: 4 }],
  ['fan-4-gray', { kind: 'fan', pins: 4, color: 'charcoal' }],
  ['flow-3', { kind: 'fan', pins: 3, color: 'white' }],
  ['argb-3', { kind: 'header', pitch: 2.54, columns: 4, rows: 1, omit: [3], color: 'white' }],
  ['usb2-9', { kind: 'header', pitch: 2.54, columns: 5, rows: 2, omit: [9] }],
  ['front-9', { kind: 'header', pitch: 2.54, columns: 5, rows: 2, omit: [10] }],
  ['audio-9', { kind: 'header', pitch: 2.54, columns: 5, rows: 2, omit: [8] }],
  ['tpm-11', { kind: 'header', pitch: 2, columns: 6, rows: 2, omit: [10], pin: 0.46 }],
  ['dash-13', { kind: 'header', pitch: 2, columns: 7, rows: 2, omit: [1], pin: 0.46 }],
  ['qfn32-5', { kind: 'qfn', width: 5, depth: 5, height: 1, pitch: 0.5, pins: 32, pad: 3.45 }],
  ['qfn48-7', { kind: 'qfn', width: 7, depth: 7, height: 1, pitch: 0.5, pins: 48, pad: 5.21 }],
  ['choke-6x7', { kind: 'choke', width: 6.8, depth: 7.8, height: 6.22 }],
].map(([id, params]) => ({ id: 'ps.' + id, version: '1.0.0', params }))
